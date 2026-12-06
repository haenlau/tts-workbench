import { useEffect, useSyncExternalStore } from 'react';
import { getEngineConfig } from '../api/config';
import { analyzeBlob, probeAudio } from '../audio/decode';
import { audioFilename } from '../audio/download';
import { playTrack, type Playable } from '../audio/player';
import { isAbortError, truncate, uid } from '../lib/format';
import { getProvider, voiceCompatibility } from '../providers';
import {
  AUDIO_FORMATS,
  FISH_MODELS,
  FISH_STYLE_PRESETS,
  FORMAT_LABELS,
  MIMO_DEFAULT_VOICE_ID,
  MIMO_PRESETS,
  MIMO_STYLE_PRESETS,
  PROVIDER_NAMES,
  sampleRatesFor,
  type StylePreset,
} from '../providers/presets';
import {
  ProviderError,
  type AudioFormat,
  type Mp3Bitrate,
  type ProviderId,
  type VoiceKind,
  type VoiceRef,
} from '../providers/types';
import { addHistory, patchHistory, type HistoryEntry } from '../storage/history';
import { getSettings, updateSettings, type Settings } from '../storage/settings';
import { getVoice } from '../storage/voices';

/**
 * 创作台的状态：文案、参数、本次生成的 Takes、进行中的合成。
 *
 * 放在模块级而不是页面组件里，所以离开创作台再回来、甚至合成到一半去别的页面，这些都在
 * （和全局播放器是同一个思路）。文案和参数另外往 localStorage 存一份草稿，刷新页面也不丢；
 * Takes 带着音频，只在本次会话里保留。
 */

/** 创作台里的一次生成。除了音频本身，还记着它是用什么参数做出来的。 */
export interface Take extends Playable {
  seq: number;
  voice: VoiceRef;
  /** 实际送去合成的文本。 */
  text: string;
  model: string;
  elapsedMs: number;
  /** 开启了自动保存时，对应音频库里的那一条；星标会同步过去。 */
  historyId?: string;
  starred: boolean;
  note?: string;
  finalText?: string;
  /** 用了什么参数，一句话，显示在列表里好分辨。 */
  summary: string;
}

/** 一次合成的全部输入。 */
interface StudioRequest {
  provider: ProviderId;
  voice: VoiceRef;
  text: string;
  format: AudioFormat;
  sampleRate?: number;
  mp3Bitrate?: Mp3Bitrate;
  /** 连续语速。Fish 直接用；MiMo 由它换算成三档。 */
  speed: number;
  style?: string;
  fishModel?: string;
}

export interface StudioFailure {
  error: unknown;
}

export interface Director {
  role: string;
  scene: string;
  guidance: string;
}

export interface StudioState {
  provider: ProviderId;
  voice: VoiceRef | null;
  text: string;
  style: string;
  /** 点风格预设之前自己写的那句；取消预设时还回去。 */
  styleBeforePreset: string;
  directorOn: boolean;
  director: Director;
  /** 每个引擎各自记住的输出格式。切引擎不会把另一家的选择冲掉（例如 Fish 的 Opus）。 */
  formats: Record<ProviderId, AudioFormat>;
  mp3Bitrate: Mp3Bitrate;
  sampleRate: number;
  /** 连续语速 0.5–2。Fish 直接用；MiMo 由它换算成慢 / 正常 / 快，所以两家说的是同一件事。 */
  speed: number;
  fishModel: string;
  takes: Take[];
  busyProviders: ProviderId[];
  /** 这一轮合成开始的时刻（performance.now()），用来显示“已等待多久”；没有合成时为 null。 */
  busySince: number | null;
  received: Partial<Record<ProviderId, number>>;
  failures: Partial<Record<ProviderId, StudioFailure>>;
  /** 需要留在面板里的一句话（音色被换掉了、默认引擎没有密钥）。用户换音色或切引擎后清除。 */
  notice: string | null;
  /** 等待弹出的提示（例如“Fish 模型已自动重建”），由创作台页面取出后显示。 */
  notes: string[];
}

// ------------------------------------------------------------------ 常量与小工具

export type MimoSpeed = 'slow' | 'normal' | 'fast';

/** MiMo 没有语速参数：三档各对应一句文字指令（由适配器拼进风格里）。这里的数值是每一档折算成的连续语速。 */
export const MIMO_SPEED_VALUE: Record<MimoSpeed, number> = { slow: 0.8, normal: 1, fast: 1.25 };
const MIMO_SPEED_LABEL: Record<MimoSpeed, string> = { slow: '慢', normal: '正常', fast: '快' };

const EMPTY_DIRECTOR: Director = { role: '', scene: '', guidance: '' };

const DRAFT_KEY = 'tsw.studio.draft';
const DRAFT_VERSION = 1;
/** Takes 带着音频，太多了占内存，只留最近这么多轨。 */
const MAX_TAKES = 100;

/** 连续语速落在 MiMo 的哪一档。 */
export const mimoSpeedOf = (speed: number): MimoSpeed => (speed < 1 ? 'slow' : speed > 1 ? 'fast' : 'normal');

export const formatKHz = (rate: number): string => `${(rate / 1000).toFixed(1).replace(/\.0$/, '')} kHz`;

const isLocalVoice = (kind: VoiceKind): boolean => kind === 'sample' || kind === 'design';

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' ? (value as Record<string, unknown>) : {});

const stringOf = (value: unknown, fallback: string): string => (typeof value === 'string' ? value : fallback);

const numberIn = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fallback;

const isBitrate = (value: unknown): value is Mp3Bitrate => value === 64 || value === 128 || value === 192;

function formatFor(provider: ProviderId, value: unknown, fallback: unknown): AudioFormat {
  const allowed = AUDIO_FORMATS[provider];
  if (allowed.includes(value as AudioFormat)) return value as AudioFormat;
  if (allowed.includes(fallback as AudioFormat)) return fallback as AudioFormat;
  return 'mp3';
}

/** 换了一种格式以后，原来的采样率可能不在可选范围内（例如 MP3 只有 44.1k / 32k）。 */
function fitSampleRate(format: AudioFormat, sampleRate: number): number {
  const allowed = sampleRatesFor(format);
  return allowed.length && !allowed.includes(sampleRate) ? allowed[0] : sampleRate;
}

function directorOf(value: unknown): Director {
  const source = record(value);
  return { role: stringOf(source.role, ''), scene: stringOf(source.scene, ''), guidance: stringOf(source.guidance, '') };
}

function loadDraft(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return record(parsed);
  } catch {
    return {};
  }
}

function defaultMimoVoice(): VoiceRef {
  const preset = MIMO_PRESETS.find((item) => item.id === MIMO_DEFAULT_VOICE_ID) ?? MIMO_PRESETS[0];
  return { kind: 'preset', id: preset.id, name: preset.name };
}

/**
 * 这个引擎上次用的音色；没有、或者在它上面已经用不了，就退到各引擎的默认：
 * MiMo 有内置的默认音色，Fish 没有，只能先空着等用户挑。
 */
function restoreVoice(engine: ProviderId, lastVoices: Settings['lastVoices']): VoiceRef | null {
  const remembered = lastVoices[engine];
  if (remembered && voiceCompatibility(remembered, engine).ok) return remembered;
  return engine === 'mimo' ? defaultMimoVoice() : null;
}

/** 导演模式：按 角色 / 场景 / 指导 三段组织的一段指令。 */
function formatDirector(director: Director): string {
  const parts: Array<[string, string]> = [
    ['角色', director.role],
    ['场景', director.scene],
    ['指导', director.guidance],
  ];
  return parts
    .filter(([, value]) => value.trim())
    .map(([label, value]) => `${label}：${value.trim()}`)
    .join('\n\n');
}

function styleInstructionOf(source: { style: string; directorOn: boolean; director: Director }): string {
  return source.directorOn ? formatDirector(source.director) : source.style.trim();
}

/** 风格在列表里怎么写：命中预设就写预设名，导演模式写“导演”，其它取开头几个字。 */
function describeStyle(provider: ProviderId, style: string | undefined): string {
  if (!style) return '';
  const presets = provider === 'fish' ? FISH_STYLE_PRESETS : MIMO_STYLE_PRESETS;
  const preset = presets.find((item) => item.text === style.trim());
  if (preset) return preset.label;
  const firstLine = style.split('\n')[0];
  return style.includes('\n') ? `导演：${truncate(firstLine, 16)}` : truncate(style, 24);
}

/** 列表里分辨这一轨用的一句话：语速、模型、格式、风格。 */
function describeTake(request: StudioRequest, model: string): string {
  const fishModel = FISH_MODELS.find((item) => item.id === request.fishModel)?.label;
  let format = FORMAT_LABELS[request.format];
  if (request.format === 'mp3' && request.mp3Bitrate) format += ` ${request.mp3Bitrate} kbps`;
  if (request.sampleRate) format += ` ${formatKHz(request.sampleRate)}`;
  const parts = [
    request.provider === 'fish' ? `语速 ${request.speed.toFixed(2)}×` : `语速${MIMO_SPEED_LABEL[mimoSpeedOf(request.speed)]}`,
    request.provider === 'fish' && fishModel ? fishModel : model,
    format,
  ];
  if (request.format === 'pcm') parts.push('需下载后使用');
  const style = describeStyle(request.provider, request.style);
  if (style) parts.push(style);
  return parts.join(' · ');
}

// ------------------------------------------------------------------ 状态

function initialState(): StudioState {
  const settings = getSettings();
  const draft = loadDraft();
  const draftFormats = record(draft.formats);
  const provider = settings.defaultProvider;
  const formats: Record<ProviderId, AudioFormat> = {
    mimo: formatFor('mimo', draftFormats.mimo, settings.defaultFormat),
    fish: formatFor('fish', draftFormats.fish, settings.defaultFormat),
  };
  return {
    provider,
    voice: restoreVoice(provider, settings.lastVoices),
    text: stringOf(draft.text, ''),
    style: stringOf(draft.style, ''),
    styleBeforePreset: '',
    directorOn: draft.directorOn === true,
    director: directorOf(draft.director),
    formats,
    mp3Bitrate: isBitrate(draft.mp3Bitrate) ? draft.mp3Bitrate : settings.mp3Bitrate,
    sampleRate: fitSampleRate(formats[provider], numberIn(draft.sampleRate, 8000, 48000, 44100)),
    speed: numberIn(draft.speed, 0.5, 2, 1),
    fishModel: typeof draft.fishModel === 'string' && draft.fishModel ? draft.fishModel : settings.fishModel,
    takes: [],
    busyProviders: [],
    busySince: null,
    received: {},
    failures: {},
    notice: null,
    notes: [],
  };
}

let state: StudioState = initialState();
const listeners = new Set<() => void>();
/** 进行中的那一轮合成；取消或被新一轮取代时断开。 */
let controller: AbortController | null = null;
let seq = 0;
/** 创作台页面此刻是否显示着：只有显示着，刚生成的音频才自动播放。 */
let mounted = false;
/** 引擎配置读回来以后只做一次“默认引擎能不能用”的调整。 */
let engineChecked = false;
let persistTimer = 0;

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

/** 不通过 Hook 读取当前状态（给事件处理之外的场合用，例如插入标签时要拿最新的文案）。 */
export const getStudio = (): StudioState => state;

export function useStudio(): StudioState {
  return useSyncExternalStore(subscribe, getStudio, getStudio);
}

/** 创作台页面挂载时调用：页面在的时候，刚生成的音频才自动播放。 */
export function useStudioMounted(): void {
  useEffect(() => {
    mounted = true;
    return () => {
      mounted = false;
    };
  }, []);
}

function set(patch: Partial<StudioState>): void {
  state = { ...state, ...patch };
  emit();
}

/** 每个引擎各自记住上次用的音色：下次打开创作台、或者切回这个引擎时直接恢复。 */
function rememberVoice(provider: ProviderId, voice: VoiceRef | null): void {
  if (!voice || !voiceCompatibility(voice, provider).ok) return;
  const remembered = getSettings().lastVoices[provider];
  if (remembered && remembered.kind === voice.kind && remembered.id === voice.id) return;
  updateSettings({
    lastVoices: { ...getSettings().lastVoices, [provider]: { kind: voice.kind, id: voice.id, name: voice.name } },
  });
}

/**
 * 改动“当前选了什么”（引擎、音色、文案、参数）：顺带把这个引擎上次用的音色记下来。
 * persist 为 true 时往 localStorage 存一份草稿。
 */
function commit(patch: Partial<StudioState>, persist = false): void {
  set(patch);
  rememberVoice(state.provider, state.voice);
  if (persist) schedulePersist();
}

function persistDraft(): void {
  try {
    const { text, style, directorOn, director, formats, mp3Bitrate, sampleRate, speed, fishModel } = state;
    localStorage.setItem(
      DRAFT_KEY,
      JSON.stringify({ v: DRAFT_VERSION, text, style, directorOn, director, formats, mp3Bitrate, sampleRate, speed, fishModel }),
    );
  } catch {
    // 隐私模式等场景下写不进去：本次会话内仍然生效
  }
}

function schedulePersist(): void {
  window.clearTimeout(persistTimer);
  persistTimer = window.setTimeout(persistDraft, 400);
}

function pushNote(note: string): void {
  set({ notes: [...state.notes, note] });
}

function adoptVoice(engine: ProviderId, voice: VoiceRef): void {
  commit({
    provider: engine,
    voice,
    notice: null,
    sampleRate: fitSampleRate(state.formats[engine], state.sampleRate),
  });
}

// 关页面前把没来得及写的草稿落盘
window.addEventListener('pagehide', persistDraft);

// 恢复出来的如果是本地音色，它可能已经被删了：确认一下，不在了就退回默认
const initialVoice = state.voice;
if (initialVoice && isLocalVoice(initialVoice.kind)) {
  void getVoice(initialVoice.id).then(
    (local) => {
      // 期间用户已经换了别的音色，就不再动
      if (local || state.voice?.id !== initialVoice.id) return;
      const replacement = restoreVoice(state.provider, { mimo: null, fish: null });
      commit({
        voice: replacement,
        notice: replacement
          ? `上次用的音色「${initialVoice.name}」已经被删除，已换成「${replacement.name}」。`
          : `上次用的音色「${initialVoice.name}」已经被删除，请重新挑一个。`,
      });
    },
    // 读不到音色库时先保留：真有问题，合成的时候会把原因报出来
    () => undefined,
  );
}

// ------------------------------------------------------------------ 引擎与音色

function replacedNotice(previous: ProviderId, voice: VoiceRef | null, engine: ProviderId, replacement: VoiceRef | null): string | null {
  if (!voice) return null;
  const reason = `「${voice.name}」只能在 ${PROVIDER_NAMES[previous]} 上使用`;
  return replacement ? `${reason}，已换成「${replacement.name}」。` : `${reason}，请挑一个 ${PROVIDER_NAMES[engine]} 能用的音色。`;
}

/** 用户在面板里切引擎。当前音色在新引擎上用不了就换掉，并把原因写在面板里。 */
export function switchEngine(next: ProviderId): void {
  const previous = state.provider;
  if (next === previous) return;
  const { voice, formats } = state;
  const usable = voice !== null && voiceCompatibility(voice, next).ok;
  const replacement = usable ? voice : restoreVoice(next, getSettings().lastVoices);
  commit({
    provider: next,
    voice: replacement,
    sampleRate: fitSampleRate(formats[next], state.sampleRate),
    notice: usable ? null : replacedNotice(previous, voice, next, replacement),
  });
}

/** 从音色选择器里选了一个音色。engine 是它应该搭配的引擎；null 表示两家都能用，沿用当前引擎。 */
export function chooseVoice(next: VoiceRef, engine: ProviderId | null): void {
  adoptVoice(engine ?? state.provider, next);
}

/**
 * 其它页面通过地址参数（#/studio?provider=…&kind=…&id=…）把音色带进来。
 * 本地音色的名称以音色库为准，地址里的可能已经过期；音色已经删了就退回这个引擎上次用的。
 */
export function applyRouteVoice(provider: ProviderId | null, kind: VoiceKind | null, id: string | null, name: string | null): void {
  if (!kind || !id) {
    if (provider) switchEngine(provider);
    return;
  }
  const engine = provider ?? state.provider;
  if (kind === 'preset' || kind === 'fish-model') {
    adoptVoice(engine, { kind, id, name: name ?? id });
    return;
  }
  void getVoice(id).then(
    (local) => {
      if (local) {
        adoptVoice(engine, { kind, id, name: local.name });
        return;
      }
      const replacement = restoreVoice(engine, getSettings().lastVoices);
      commit({
        provider: engine,
        voice: replacement,
        notice: null,
        sampleRate: fitSampleRate(state.formats[engine], state.sampleRate),
      });
      pushNote('找不到这个音色，它可能已经被删除。');
    },
    () => pushNote('没能读取音色库，带不回这个音色。'),
  );
}

/** 从音频库“复用参数”过来时还原整份配置。 */
export function applyReuse(entry: HistoryEntry): void {
  const engine = entry.provider;
  const formats = { ...state.formats, [engine]: formatFor(engine, entry.format, entry.format) };
  const patch: Partial<StudioState> = {
    provider: engine,
    text: entry.text,
    style: entry.style,
    directorOn: false,
    director: EMPTY_DIRECTOR,
    formats,
    mp3Bitrate: entry.mp3Bitrate ?? state.mp3Bitrate,
    sampleRate: fitSampleRate(formats[engine], entry.sampleRate ?? state.sampleRate),
    speed: numberIn(entry.speed, 0.5, 2, 1),
    fishModel: entry.fishModel ?? getSettings().fishModel,
    notice: null,
  };
  if (entry.voiceKind === 'preset' || entry.voiceKind === 'fish-model') {
    commit({ ...patch, voice: { kind: entry.voiceKind, id: entry.voiceId, name: entry.voiceName } });
  } else {
    // 本地音色要先查一下还在不在，这一步是异步的；面板里先放一个这个引擎能用的
    commit({ ...patch, voice: restoreVoice(engine, getSettings().lastVoices) });
  }
  schedulePersist();
  if (entry.voiceKind !== 'preset' && entry.voiceKind !== 'fish-model') {
    void getVoice(entry.voiceId).then(
      (local) => {
        if (local) adoptVoice(engine, { kind: entry.voiceKind, id: entry.voiceId, name: local.name });
        else pushNote(`音色「${entry.voiceName}」已经被删除，面板里是${PROVIDER_NAMES[engine]}上次用的音色。`);
      },
      () => pushNote('没能读取音色库，音色没有带回来。'),
    );
  }
}

/**
 * 引擎配置读回来以后调用一次：默认引擎没有密钥而另一家有时，切到能用的那一家，并在面板里说明。
 * 只调整这一次会话，不改设置里的默认引擎。
 */
export function ensureEngineUsable(): void {
  const config = getEngineConfig().config;
  if (!config || engineChecked) return;
  engineChecked = true;
  const { provider, voice, formats } = state;
  if (config.providers?.[provider]?.configured) return;
  const other: ProviderId = provider === 'fish' ? 'mimo' : 'fish';
  if (!config.providers?.[other]?.configured) return;
  const usable = voice !== null && voiceCompatibility(voice, other).ok;
  const replacement = usable ? voice : restoreVoice(other, getSettings().lastVoices);
  const voiceNote = usable
    ? ''
    : replacement
      ? ` 音色已换成「${replacement.name}」。`
      : ` 请先挑一个 ${PROVIDER_NAMES[other]} 能用的音色。`;
  set({
    provider: other,
    voice: replacement,
    sampleRate: fitSampleRate(formats[other], state.sampleRate),
    notice: `默认引擎 ${PROVIDER_NAMES[provider]} 还没有配置密钥，已切到 ${PROVIDER_NAMES[other]}。要改默认引擎请到设置页。${voiceNote}`,
  });
  rememberVoice(other, replacement);
}

export function dismissNotice(): void {
  if (state.notice !== null) set({ notice: null });
}

// ------------------------------------------------------------------ 文案与参数

export function setText(text: string): void {
  commit({ text }, true);
}

export function clearText(): void {
  commit({ text: '' }, true);
}

export function setStyle(style: string): void {
  commit({ style }, true);
}

const isPresetText = (value: string): boolean =>
  [...MIMO_STYLE_PRESETS, ...FISH_STYLE_PRESETS].some((item) => item.text === value.trim());

/** 点了一个风格预设。已经选中它的时候再点一次是取消：还给自己上次写的那句。 */
export function applyStylePreset(preset: StylePreset): void {
  if (state.style.trim() === preset.text) {
    commit({ style: state.styleBeforePreset, styleBeforePreset: '' }, true);
    return;
  }
  commit(
    {
      style: preset.text,
      // 自己手写的那句才值得留底；从另一个预设切过来时，原来留底的不动
      styleBeforePreset: isPresetText(state.style) ? state.styleBeforePreset : state.style,
      directorOn: false,
    },
    true,
  );
}

export function setDirectorOn(on: boolean): void {
  commit({ directorOn: on }, true);
}

export function setDirector(director: Director): void {
  commit({ director }, true);
}

/** 每个引擎各记各的：在 Fish 上选了 Opus，切到 MiMo 不会把它冲掉，切回来还在。 */
export function setFormat(format: AudioFormat): void {
  const { provider } = state;
  if (!AUDIO_FORMATS[provider].includes(format)) return;
  commit({ formats: { ...state.formats, [provider]: format }, sampleRate: fitSampleRate(format, state.sampleRate) }, true);
}

export function setMp3Bitrate(mp3Bitrate: Mp3Bitrate): void {
  commit({ mp3Bitrate }, true);
}

export function setSampleRate(sampleRate: number): void {
  commit({ sampleRate }, true);
}

export function setSpeed(speed: number): void {
  commit({ speed: numberIn(speed, 0.5, 2, state.speed) }, true);
}

export function setFishModel(fishModel: string): void {
  commit({ fishModel }, true);
}

// ------------------------------------------------------------------ 生成

function requestFor(target: ProviderId, content: string, compare: boolean): StudioRequest {
  const { voice, formats, mp3Bitrate, sampleRate, speed, fishModel } = state;
  if (!voice) throw new ProviderError('请先选择一个音色。', 'VOICE_REQUIRED');
  // 单引擎时各用各的格式。双引擎对比时两家用同一种，不然比的不只是引擎：
  // 优先沿用 Fish 的选择（MiMo 也支持的只有 MP3 / WAV），MiMo 不支持（Opus / PCM）就改用 MiMo 那边的
  let format = compare && AUDIO_FORMATS.mimo.includes(formats.fish) ? formats.fish : compare ? formats.mimo : formats[target];
  if (!AUDIO_FORMATS[target].includes(format)) format = 'mp3';
  return {
    provider: target,
    voice,
    text: content,
    format,
    sampleRate: target === 'fish' && sampleRatesFor(format).length > 0 ? sampleRate : undefined,
    mp3Bitrate: format === 'mp3' ? mp3Bitrate : undefined,
    speed,
    style: styleInstructionOf(state) || undefined,
    fishModel,
  };
}

/** 按一份输入合成一次，成功后整理成一条 Take。 */
async function synthesize(request: StudioRequest, signal: AbortSignal, takeSeq: number): Promise<Take> {
  const compatibility = voiceCompatibility(request.voice, request.provider);
  if (!compatibility.ok) throw new ProviderError(compatibility.reason, 'VOICE_UNSUPPORTED');
  if (!getEngineConfig().config?.providers?.[request.provider]?.configured) {
    throw new ProviderError(`${PROVIDER_NAMES[request.provider]} 还没有配置密钥，暂时无法合成。`, 'NOT_CONFIGURED');
  }

  const outcome = await getProvider(request.provider).synthesize(request.voice, request.text, {
    format: request.format,
    sampleRate: request.sampleRate,
    mp3Bitrate: request.mp3Bitrate,
    speed: request.provider === 'fish' ? request.speed : MIMO_SPEED_VALUE[mimoSpeedOf(request.speed)],
    style: request.style,
    fishModel: request.fishModel,
    signal,
    onProgress: (bytes) => {
      // 被取消或被新一轮取代以后，旧请求晚到的进度不再上屏
      if (controller?.signal === signal) set({ received: { ...state.received, [request.provider]: bytes } });
    },
  });
  // 取消可能发生在音频已经返回、但还没保存的瞬间，这里统一拦下
  signal.throwIfAborted();

  // 时长和波形来自同一次解码；PCM 这类浏览器解不了的格式退回读 WAV 头，再不行记 0
  const analysis = await analyzeBlob(outcome.audio);
  const durationMs = analysis?.durationMs ?? (await probeAudio(outcome.audio).catch(() => null))?.durationMs ?? 0;

  let historyId: string | undefined;
  if (getSettings().autoSaveHistory) {
    historyId = uid();
    const entry: HistoryEntry = {
      id: historyId,
      createdAt: Date.now(),
      provider: request.provider,
      model: outcome.model,
      voiceKind: request.voice.kind,
      voiceId: request.voice.id,
      voiceName: request.voice.name,
      text: request.text,
      style: request.style ?? '',
      fishModel: request.provider === 'fish' ? request.fishModel : undefined,
      format: outcome.format,
      sampleRate: request.sampleRate,
      mp3Bitrate: outcome.format === 'mp3' ? request.mp3Bitrate : undefined,
      speed: request.speed,
      durationMs,
      elapsedMs: outcome.elapsedMs,
      sizeBytes: outcome.audio.size,
      mime: outcome.mime,
    };
    await addHistory(entry, outcome.audio);
  }

  return {
    id: `take:${takeSeq}`,
    seq: takeSeq,
    title: truncate(request.text, 40),
    subtitle: `${PROVIDER_NAMES[request.provider]} · ${request.voice.name}`,
    provider: request.provider,
    voice: request.voice,
    text: request.text,
    blob: outcome.audio,
    format: outcome.format,
    filename: audioFilename(request.voice.name, outcome.format, outcome.mime),
    model: outcome.model,
    elapsedMs: outcome.elapsedMs,
    durationMs,
    peaks: analysis?.peaks,
    historyId,
    starred: false,
    note: outcome.note,
    finalText: outcome.finalText,
    summary: describeTake(request, outcome.model),
  };
}

/**
 * 用给定的引擎各合成一次。哪家先返回，哪家的 Take 就先上屏，不用等另一家。
 * 合成中不能再发起：按钮在这种情况下是禁用的，快捷键和其它入口走的是同一条规则，
 * 否则会把正在进行的那一次悄悄取消掉。
 */
export function run(targets: ProviderId[]): void {
  const { voice, busyProviders } = state;
  const content = state.text.trim();
  if (!voice || !content || targets.length === 0 || busyProviders.length > 0) return;

  controller?.abort();
  const current = new AbortController();
  controller = current;
  set({ busyProviders: targets, failures: {}, received: {}, busySince: performance.now() });

  // Take 的编号按发起顺序分配，而不是按返回的先后：A/B 时 Fish 那一轨排在上面，不会因为谁先返回而调换
  const numbers = new Map<ProviderId, number>();
  targets.forEach((target, index) => {
    numbers.set(target, seq + targets.length - index);
  });
  seq += targets.length;
  let featured = false;

  const settle = async (target: ProviderId): Promise<void> => {
    try {
      const take = await synthesize(requestFor(target, content, targets.length > 1), current.signal, numbers.get(target) ?? 0);
      // 期间被取消或被新一轮取代：这一轮的收尾已经交给对方，这里直接退出
      if (controller !== current) return;
      let takes = [...state.takes, take].sort((left, right) => right.seq - left.seq);
      if (takes.length > MAX_TAKES) {
        takes = takes.slice(0, MAX_TAKES);
        pushNote(`本次生成只保留最近 ${MAX_TAKES} 轨，更早的请到音频库里找。`);
      }
      set({ takes });
      if (take.note) pushNote(take.note);
      // 做完直接听这一批里最先返回的一轨。PCM 放不了，不自动播；用户已经离开创作台的话也不出声
      if (!featured) {
        featured = true;
        if (mounted && take.format !== 'pcm') playTrack(take, takes);
      }
    } catch (error) {
      if (controller === current && !isAbortError(error)) set({ failures: { ...state.failures, [target]: { error } } });
    } finally {
      if (controller === current) set({ busyProviders: state.busyProviders.filter((item) => item !== target) });
    }
  };

  void Promise.allSettled(targets.map(settle)).then(() => {
    if (controller !== current) return;
    controller = null;
    set({ busyProviders: [], busySince: null });
  });
}

export function cancel(): void {
  controller?.abort();
  controller = null;
  set({ busyProviders: [], busySince: null, received: {} });
}

/** 失败以后再来一次：用的是此刻面板上的内容（用户很可能已经照着提示改过文案），所以界面上叫“重新生成”。 */
export function retry(target: ProviderId): void {
  run([target]);
}

export function toggleStar(take: Take): void {
  const starred = !take.starred;
  set({ takes: state.takes.map((item) => (item.id === take.id ? { ...item, starred } : item)) });
  if (!take.historyId) return;
  void patchHistory(take.historyId, { favorite: starred }).catch(() => pushNote('已在这里标上星标，但没能同步到音频库。'));
}

export function clearTakes(): void {
  set({ takes: [] });
}

/** 取走等待显示的提示。 */
export function drainNotes(): string[] {
  if (state.notes.length === 0) return [];
  const notes = state.notes;
  set({ notes: [] });
  return notes;
}
