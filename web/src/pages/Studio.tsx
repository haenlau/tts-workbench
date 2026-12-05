import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AudioLines, ArrowLeftRight, Download, Mic, Pause, Play, Plus, Square, Star, X } from 'lucide-react';
import { useEngineConfig } from '../api/config';
import { analyzeBlob, probeAudio } from '../audio/decode';
import { audioFilename, downloadBlob } from '../audio/download';
import { playTrack, togglePlay, usePlayer, type Playable } from '../audio/player';
import { historyTrackId, playHistoryEntry } from '../audio/tracks';
import { ErrorBar } from '../components/ErrorBar';
import { ProviderDot } from '../components/ProviderBadge';
import { useToast } from '../components/Toast';
import { previewTrackId, useVoicePreview } from '../components/voicePreview';
import { VoiceOrb } from '../components/VoiceOrb';
import { Waveform } from '../components/Waveform';
import { Alert, Button, Field, IconButton, Segmented, Select, Slider, Spinner, Textarea } from '../components/ui';
import { cn } from '../lib/cn';
import {
  estimateSpeechMs,
  formatBytes,
  formatDuration,
  formatElapsed,
  formatEstimate,
  isAbortError,
  truncate,
  uid,
} from '../lib/format';
import { useDismiss, useElapsed } from '../lib/hooks';
import { navigate, takeStashed, useRoute } from '../lib/router';
import { insertStyleTag } from '../lib/tags';
import type { LocalVoice } from '../storage/db';
import { getProvider, voiceCompatibility } from '../providers';
import {
  AUDIO_FORMATS,
  FISH_MODELS,
  FISH_MP3_BITRATES,
  FISH_STYLE_PRESETS,
  FISH_STYLE_TAGS,
  FORMAT_LABELS,
  MIMO_DEFAULT_VOICE_ID,
  MIMO_PRESETS,
  MIMO_STYLE_PRESETS,
  MIMO_STYLE_TAGS,
  PROVIDER_NAMES,
  sampleRatesFor,
  type StylePreset,
} from '../providers/presets';
import {
  ProviderError,
  type AudioFormat,
  type Mp3Bitrate,
  type ProviderId,
  type StyleTag,
  type VoiceKind,
  type VoiceRef,
} from '../providers/types';
import { getSettings, updateSettings, useSettings, type Settings } from '../storage/settings';
import { addHistory, patchHistory, type HistoryEntry, useHistory } from '../storage/history';
import { getVoice, useVoices } from '../storage/voices';
import { VoicePickerDialog } from './VoicePicker';

/** 创作台里的一次生成。除了音频本身，还记着它是用什么参数做出来的。 */
interface Take extends Playable {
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
}

interface Director {
  role: string;
  scene: string;
  guidance: string;
}

type MimoSpeed = 'slow' | 'normal' | 'fast';
type PanelTab = 'config' | 'recent';

const EMPTY_DIRECTOR: Director = { role: '', scene: '', guidance: '' };

/** MiMo 没有语速参数：三档各对应一句文字指令（由适配器拼进风格里）。 */
const MIMO_SPEED_VALUE: Record<MimoSpeed, number | undefined> = { slow: 0.8, normal: undefined, fast: 1.25 };

const PANEL_TABS: Array<{ id: PanelTab; label: string }> = [
  { id: 'config', label: '声音配置' },
  { id: 'recent', label: '最近记录' },
];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
const modKey = isMac ? '⌘' : 'Ctrl';
const shortcutLabel = isMac ? '⌘↵' : 'Ctrl ↵';

/** 操作栏上的三个快捷标签：给每种引擎挑三个最常用的，写法用的是各自文档里的语法。 */
function quickTags(tags: StyleTag[], wanted: Array<[label: string, source: string]>): StyleTag[] {
  return wanted.flatMap(([label, source]) => {
    const tag = tags.find((item) => item.label === source);
    return tag ? [{ ...tag, label }] : [];
  });
}

const QUICK_TAGS: Record<ProviderId, StyleTag[]> = {
  mimo: quickTags(MIMO_STYLE_TAGS, [
    ['停顿', '沉默片刻'],
    ['气口', '吸气'],
    ['轻笑', '轻笑'],
  ]),
  fish: quickTags(FISH_STYLE_TAGS, [
    ['停顿', '短停顿'],
    ['轻笑', '轻笑'],
    ['叹气', '叹气'],
  ]),
};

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

function speedToMimoSpeed(speed: number | undefined): MimoSpeed {
  if (speed === undefined || speed === 1) return 'normal';
  return speed < 1 ? 'slow' : 'fast';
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

/** 当前音色卡片下面那行小字：只写我们确实知道的信息。 */
const present = (value: string | undefined): value is string => Boolean(value);

function voiceTags(voice: VoiceRef, localVoices: LocalVoice[]): string[] {
  if (voice.kind === 'preset') {
    const preset = MIMO_PRESETS.find((item) => item.id === voice.id);
    return [preset?.gender, preset?.lang === 'zh' ? '中文' : preset?.lang === 'en' ? '英文' : '', '预置音色'].filter(present);
  }
  if (voice.kind === 'fish-model') return ['Fish 模型', '仅 Fish Audio'];
  const local = localVoices.find((item) => item.id === voice.id);
  if (!local) return ['两家引擎通用'];
  return [
    local.kind === 'sample' ? '克隆音色' : '设计音色',
    local.durationMs > 0 ? formatDuration(local.durationMs) : '',
    '两家引擎通用',
  ].filter(present);
}

const formatKHz = (rate: number): string => `${(rate / 1000).toFixed(1).replace(/\.0$/, '')} kHz`;

export function StudioPage() {
  const route = useRoute();
  const settings = useSettings();
  const voiceStore = useVoices();
  const history = useHistory();
  const config = useEngineConfig().config;
  const toast = useToast();
  const player = usePlayer();
  const preview = useVoicePreview();

  const [provider, setProvider] = useState<ProviderId>(settings.defaultProvider);
  // 打开时先恢复上次在这个引擎上用的音色
  const [voice, setVoice] = useState<VoiceRef | null>(() => restoreVoice(settings.defaultProvider, settings.lastVoices));
  const [text, setText] = useState('');
  const [style, setStyle] = useState('');
  const [directorOn, setDirectorOn] = useState(false);
  const [director, setDirector] = useState<Director>(EMPTY_DIRECTOR);
  const [format, setFormat] = useState<AudioFormat>(settings.defaultFormat);
  const [mp3Bitrate, setMp3Bitrate] = useState<Mp3Bitrate>(settings.mp3Bitrate);
  const [sampleRate, setSampleRate] = useState(44100);
  const [speed, setSpeed] = useState(1);
  const [mimoSpeed, setMimoSpeed] = useState<MimoSpeed>('normal');
  const [fishModel, setFishModel] = useState(settings.fishModel);

  const [takes, setTakes] = useState<Take[]>([]);
  const [busyProviders, setBusyProviders] = useState<ProviderId[]>([]);
  const [received, setReceived] = useState<Partial<Record<ProviderId, number>>>({});
  const [errors, setErrors] = useState<Partial<Record<ProviderId, unknown>>>({});
  const [panelTab, setPanelTab] = useState<PanelTab>('config');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const actionBarRef = useRef<HTMLDivElement | null>(null);
  const voiceListRef = useRef<VoiceRef[]>([]);
  const takesRef = useRef<Take[]>([]);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    voiceListRef.current = voiceStore.voices.map((item) => ({ kind: item.kind, id: item.id, name: item.name }));
  }, [voiceStore.voices]);

  useEffect(() => {
    takesRef.current = takes;
  }, [takes]);

  const closeTags = useCallback(() => setTagsOpen(false), []);
  const closePicker = useCallback(() => setPickerOpen(false), []);
  useDismiss(tagsOpen, actionBarRef, closeTags);

  const adapter = getProvider(provider);
  const configured = Boolean(config?.providers?.[provider]?.configured);
  const mimoReady = Boolean(config?.providers?.mimo?.configured);
  const fishReady = Boolean(config?.providers?.fish?.configured);
  const wantsSampleRate = provider === 'fish' && sampleRatesFor(format).length > 0;
  const busy = busyProviders.length > 0;
  const elapsed = useElapsed(busy);
  const styleInstruction = directorOn ? formatDirector(director) : style.trim();
  const charCount = text.replace(/\s/g, '').length;
  const hasText = text.trim().length > 0;

  // 双引擎对比的前提：同一个音色两家都能用（只有克隆和设计音色），并且两家都有密钥
  const abReason = !voice
    ? '先选择一个音色'
    : !voiceCompatibility(voice, 'mimo').ok || !voiceCompatibility(voice, 'fish').ok
      ? 'A/B 对比要用克隆或设计出来的音色：预置音色只有 MiMo 能用，Fish 模型只有 Fish 能用'
      : !mimoReady || !fishReady
        ? 'A/B 对比需要两家引擎都配置密钥'
        : null;

  const generateReason = busy
    ? '正在合成…'
    : !voice
      ? '请先选择音色'
      : !hasText
        ? '请先输入文案'
        : !configured
          ? `${PROVIDER_NAMES[provider]} 还没有配置密钥`
          : null;

  const formatBadge =
    provider === 'fish' && format === 'mp3'
      ? `MP3 · ${mp3Bitrate} kbps`
      : wantsSampleRate
        ? `${FORMAT_LABELS[format]} · ${formatKHz(sampleRate)}`
        : FORMAT_LABELS[format];

  /** 从音频库“复用参数”过来时还原整份配置。 */
  const applyReuse = useCallback(
    (entry: HistoryEntry) => {
      setProvider(entry.provider);
      setText(entry.text);
      setStyle(entry.style);
      setDirectorOn(false);
      setDirector(EMPTY_DIRECTOR);
      setFormat(entry.format);
      setMp3Bitrate(entry.mp3Bitrate ?? 128);
      setSampleRate(entry.sampleRate ?? 44100);
      setFishModel(entry.fishModel ?? settings.fishModel);
      setSpeed(entry.speed ?? 1);
      setMimoSpeed(speedToMimoSpeed(entry.speed));

      if (entry.voiceKind === 'preset' || entry.voiceKind === 'fish-model') {
        setVoice({ kind: entry.voiceKind, id: entry.voiceId, name: entry.voiceName });
        return;
      }
      const local = voiceListRef.current.find((item) => item.id === entry.voiceId);
      if (local) {
        setVoice({ kind: entry.voiceKind, id: entry.voiceId, name: local.name });
      } else {
        setVoice(restoreVoice(entry.provider, getSettings().lastVoices));
        toast.error(`音色「${entry.voiceName}」已被删除，已换回这个引擎上次用的音色。`);
      }
    },
    [settings.fishModel, toast],
  );

  // 其它页面通过地址参数（#/studio?provider=…&kind=…&id=…）把音色带进来
  useEffect(() => {
    if (route.page !== 'studio') return;

    const routeProvider = route.params.get('provider');
    if (routeProvider === 'mimo' || routeProvider === 'fish') setProvider(routeProvider);

    const kind = route.params.get('kind') as VoiceKind | null;
    const id = route.params.get('id');
    if (kind && id) {
      if (kind === 'preset' || kind === 'fish-model') {
        setVoice({ kind, id, name: route.params.get('name') ?? id });
      } else {
        // 本地音色的名称以音色库为准，地址里的可能已经过期
        void getVoice(id).then((local) => {
          if (local) setVoice({ kind, id, name: local.name });
          else toast.error('找不到这个音色，它可能已经被删除。');
        });
      }
    }

    const reuse = takeStashed<HistoryEntry>();
    if (reuse) applyReuse(reuse);
  }, [route, toast, applyReuse]);

  // 切换引擎后：当前音色在新引擎上也能用就保持不动；用不了先换回这个引擎上次用的，再不行才换默认音色。
  // 格式不支持就回到 MP3。首次渲染不算“切换”，所以拿上一轮的引擎比对一下
  const previousProviderRef = useRef(provider);
  useEffect(() => {
    if (previousProviderRef.current === provider) return;
    previousProviderRef.current = provider;
    if (!AUDIO_FORMATS[provider].includes(format)) setFormat('mp3');
    if (voice && voiceCompatibility(voice, provider).ok) return;
    setVoice(restoreVoice(provider, getSettings().lastVoices));
  }, [provider, voice, format]);

  // 记住每个引擎各自上次用的音色：下次打开创作台、或者切回这个引擎时直接恢复
  useEffect(() => {
    if (!voice || !voiceCompatibility(voice, provider).ok) return;
    const remembered = getSettings().lastVoices[provider];
    if (remembered && remembered.kind === voice.kind && remembered.id === voice.id) return;
    updateSettings({
      lastVoices: { ...getSettings().lastVoices, [provider]: { kind: voice.kind, id: voice.id, name: voice.name } },
    });
  }, [voice, provider]);

  // 恢复出来的如果是本地音色，它可能已经被删了：打开时确认一下，不在了就退回默认
  useEffect(() => {
    const initial = voice;
    if (!initial || (initial.kind !== 'sample' && initial.kind !== 'design')) return;
    if (getSettings().lastVoices[provider]?.id !== initial.id) return;
    let cancelled = false;
    void getVoice(initial.id).then(
      (local) => {
        // 期间用户已经换了别的音色，就不再动
        if (cancelled || local) return;
        setVoice((current) => (current?.id === initial.id ? restoreVoice(provider, { mimo: null, fish: null }) : current));
      },
      // 读不到音色库时先保留：真有问题，合成的时候会把原因报出来
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // 换格式后采样率可能不在可选范围内（例如 MP3 只有 44.1k / 32k）
  useEffect(() => {
    const allowed = sampleRatesFor(format);
    if (allowed.length && !allowed.includes(sampleRate)) setSampleRate(allowed[0]);
  }, [format]);

  /** 用指定的引擎合成一次，成功后整理成一条 Take。seq 是这次生成的编号，由 run 按发起顺序分配。 */
  const synthesizeFor = useCallback(
    async (target: ProviderId, content: string, signal: AbortSignal, seq: number): Promise<Take> => {
      const source = voice;
      if (!source) throw new ProviderError('请先选择一个音色。', 'VOICE_REQUIRED');

      const compatibility = voiceCompatibility(source, target);
      if (!compatibility.ok) throw new ProviderError(compatibility.reason, 'VOICE_UNSUPPORTED');
      if (!config?.providers?.[target]?.configured) {
        throw new ProviderError(`${PROVIDER_NAMES[target]} 还没有配置密钥，暂时无法合成。`, 'NOT_CONFIGURED');
      }

      // 双引擎对比时格式取两家都支持的；单引擎时沿用用户的选择
      const targetFormat = AUDIO_FORMATS[target].includes(format) ? format : 'mp3';
      const useSampleRate = target === 'fish' && sampleRatesFor(targetFormat).length > 0;
      const speedValue = target === 'fish' ? speed : MIMO_SPEED_VALUE[mimoSpeed];

      const outcome = await getProvider(target).synthesize(source, content, {
        format: targetFormat,
        sampleRate: useSampleRate ? sampleRate : undefined,
        mp3Bitrate: targetFormat === 'mp3' ? mp3Bitrate : undefined,
        speed: speedValue,
        style: styleInstruction || undefined,
        fishModel,
        signal,
        onProgress: (bytes) => setReceived((previous) => ({ ...previous, [target]: bytes })),
      });
      // 取消可能发生在音频已经返回、但还没保存的瞬间，这里统一拦下
      signal.throwIfAborted();

      // 时长和波形来自同一次解码；PCM 这类浏览器解不了的格式退回读 WAV 头，再不行记 0
      const analysis = await analyzeBlob(outcome.audio);
      const durationMs = analysis?.durationMs ?? (await probeAudio(outcome.audio).catch(() => null))?.durationMs ?? 0;

      let historyId: string | undefined;
      if (settings.autoSaveHistory) {
        historyId = uid();
        await addHistory(
          {
            id: historyId,
            createdAt: Date.now(),
            provider: target,
            model: outcome.model,
            voiceKind: source.kind,
            voiceId: source.id,
            voiceName: source.name,
            text: content,
            style: styleInstruction,
            fishModel: target === 'fish' ? fishModel : undefined,
            format: outcome.format,
            sampleRate: useSampleRate ? sampleRate : undefined,
            mp3Bitrate: outcome.format === 'mp3' ? mp3Bitrate : undefined,
            speed: speedValue,
            durationMs,
            elapsedMs: outcome.elapsedMs,
            sizeBytes: outcome.audio.size,
            mime: outcome.mime,
          },
          outcome.audio,
        );
      }

      return {
        id: `take:${seq}`,
        seq,
        title: truncate(content, 40),
        subtitle: `${PROVIDER_NAMES[target]} · ${source.name}`,
        provider: target,
        voice: source,
        text: content,
        blob: outcome.audio,
        format: outcome.format,
        filename: audioFilename(source.name, outcome.format, outcome.mime),
        model: outcome.model,
        elapsedMs: outcome.elapsedMs,
        durationMs,
        peaks: analysis?.peaks,
        historyId,
        starred: false,
        note: outcome.note,
        finalText: outcome.finalText,
      };
    },
    [voice, config, format, sampleRate, mp3Bitrate, speed, mimoSpeed, styleInstruction, fishModel, settings.autoSaveHistory],
  );

  /** 用给定的引擎各合成一次。一次成功一条 Take；哪个引擎失败就单独记下哪个的错误。 */
  const run = useCallback(
    async (targets: ProviderId[]) => {
      const content = text.trim();
      if (!voice || !content || targets.length === 0) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyProviders(targets);
    setErrors({});
    setReceived({});

    // Take 的编号按发起顺序分配，而不是按返回的先后：A/B 时 Fish 那一轨排在上面、也是自动播放的那一轨，
    // 不会因为哪家先返回而调换。失败的请求会空出一个编号，无伤大雅
    const numbers = new Map<ProviderId, number>();
    targets.forEach((target, index) => {
      numbers.set(target, seqRef.current + targets.length - index);
    });
    seqRef.current += targets.length;

    const settled = await Promise.allSettled(targets.map((target) => synthesizeFor(target, content, controller.signal, numbers.get(target) ?? 0)));
      // 期间被取消或被新一次请求取代：收尾工作已经交给对方，这里直接退出
      if (abortRef.current !== controller) return;
      abortRef.current = null;
      setBusyProviders([]);

      const fresh: Take[] = [];
      const failures: Partial<Record<ProviderId, unknown>> = {};
      settled.forEach((result, index) => {
        if (result.status === 'fulfilled') fresh.push(result.value);
        else if (!isAbortError(result.reason)) failures[targets[index]] = result.reason;
      });
      fresh.sort((left, right) => right.seq - left.seq);

      if (fresh.length > 0) {
        const next = [...fresh, ...takesRef.current];
        takesRef.current = next;
        setTakes(next);
        const note = fresh.find((take) => take.note)?.note;
        if (note) toast.info(note);
        // 做完直接听最新的一轨。用户已经离开创作台的话就不出声了
        if (mountedRef.current) playTrack(fresh[0], next);
      }
      setErrors(failures);
    },
    [text, voice, synthesizeFor, toast],
  );

  const cancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusyProviders([]);
    setReceived({});
  };

  const applyTag = useCallback(
    (tag: StyleTag) => {
      const insertion = insertStyleTag(textRef.current, text, tag);
      setText(insertion.value);
      setTagsOpen(false);
      requestAnimationFrame(() => {
        textRef.current?.focus();
        textRef.current?.setSelectionRange(insertion.caret, insertion.caret);
      });
    },
    [text],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) return;
    event.preventDefault();
    void run([provider]);
  };

  const pickVoice = (next: VoiceRef, engine: ProviderId | null) => {
    setVoice(next);
    if (engine) setProvider(engine);
    setPickerOpen(false);
  };

  const playTake = (take: Take) => {
    if (player.currentId === take.id) togglePlay();
    else playTrack(take, takesRef.current);
  };

  const toggleStar = (take: Take) => {
    const starred = !take.starred;
    setTakes((previous) => previous.map((item) => (item.id === take.id ? { ...item, starred } : item)));
    if (!take.historyId) return;
    void patchHistory(take.historyId, { favorite: starred }).catch(() => toast.error('已在这里标上星标，但没能同步到音频库。'));
  };

  const downloadTake = (take: Take) => {
    if (take.blob && take.filename) downloadBlob(take.blob, take.filename);
  };

  const playRecent = async (entry: HistoryEntry) => {
    // 已经是当前曲目：只在播放 / 暂停之间切换，不从头重放
    if (player.currentId === historyTrackId(entry.id)) {
      togglePlay();
      return;
    }
    const played = await playHistoryEntry(entry, history.entries);
    if (!played) toast.error('这条记录的音频文件已经找不到了。');
  };

  const auditionVoice = () => {
    if (voice) void preview.toggle(voice);
  };

  return (
    <div className="flex min-h-full flex-col xl:h-full xl:flex-row xl:overflow-hidden">
      {/* 中央写作区 */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col xl:overflow-y-auto">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line px-5 sm:px-7">
          <h2 className="text-sm font-medium text-ink">创作台</h2>
          <div className="flex items-center gap-4 text-xs tabular-nums text-muted">
            <span>
              {charCount} 字 · {formatEstimate(estimateSpeechMs(text))}
            </span>
            <button
              type="button"
              onClick={() => {
                setText('');
                textRef.current?.focus();
              }}
              disabled={!text}
              className="inline-flex items-center gap-1 text-faint transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-40"
            >
              清空
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        </header>

        <div className="flex min-h-[330px] flex-1 flex-col px-5 pt-4 sm:px-7 sm:pt-5">
          <textarea
            ref={textRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`输入要转换成语音的文案，按 ${modKey} + Enter 生成…`}
            aria-label="合成文本"
            spellCheck={false}
            className="min-h-[220px] w-full flex-1 resize-none bg-transparent text-[17px] leading-[1.85] text-ink outline-none placeholder:text-faint"
          />

          {provider === 'mimo' && text.length > 1000 && (
            <p className="mt-2 text-xs text-faint">文本较长：MiMo 在整段音频生成完毕后才一次性返回；如果提示被截断，请分段合成。</p>
          )}

          {busy && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              {busyProviders.map((target) => (
                <span key={target} className="inline-flex items-center gap-1.5">
                  <ProviderDot provider={target} />
                  {PROVIDER_NAMES[target]} 合成中
                  {received[target] !== undefined && <span className="tabular-nums text-faint">· 已接收 {formatBytes(received[target])}</span>}
                </span>
              ))}
              <span className="tabular-nums text-faint">已等待 {formatElapsed(elapsed)}</span>
              {busyProviders.length === 1 && provider === 'mimo' && <span className="text-faint">文本越长等待越久</span>}
            </div>
          )}

          {/* 操作栏：紧跟在写作区下面，Takes 再多也不会把它挤出视野 */}
          <div ref={actionBarRef} className="relative mt-3 shrink-0">
            {tagsOpen && (
              <div className="absolute bottom-full left-0 z-20 mb-2 max-h-80 w-[min(34rem,100%)] overflow-y-auto rounded-xl border border-line bg-surface p-3 shadow-2xl">
                <StyleTagPicker tags={adapter.styleTags} onPick={applyTag} />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface p-2.5 shadow-[0_8px_30px_rgba(0,0,0,0.18)]">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  aria-label="更换音色"
                  className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 py-1.5 pr-3 pl-1.5 transition-colors hover:bg-surface-3 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                >
                  {voice ? (
                    <VoiceOrb seed={`${voice.kind}:${voice.id}`} size={20} />
                  ) : (
                    <span className="flex size-5 items-center justify-center rounded-full border border-dashed border-line-strong" />
                  )}
                  <span className="text-xs font-medium text-ink">{voice?.name ?? '选择音色'}</span>
                  <span
                    className={cn(
                      'rounded-md px-1.5 py-0.5 text-[10px] font-medium',
                      provider === 'mimo' ? 'bg-mimo-soft text-mimo' : 'bg-fish-soft text-fish',
                    )}
                  >
                    {provider === 'mimo' ? 'MiMo' : 'Fish'}
                  </span>
                </button>
                <span className="mx-0.5 h-4 w-px bg-line" aria-hidden />
                {QUICK_TAGS[provider].map((tag) => (
                  <button
                    key={tag.text}
                    type="button"
                    onClick={() => applyTag(tag)}
                    className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs text-muted transition-colors hover:bg-surface-3 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                  >
                    + {tag.label}
                  </button>
                ))}
                <button
                  type="button"
                  aria-expanded={tagsOpen}
                  aria-label="更多风格标签"
                  onClick={() => setTagsOpen((value) => !value)}
                  className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-xs text-faint transition-colors hover:bg-surface-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                >
                  <Plus className="size-3.5" aria-hidden />
                  更多
                </button>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  icon={<ArrowLeftRight className="size-3.5" aria-hidden />}
                  disabled={busy || abReason !== null}
                  title={abReason ?? undefined}
                  // Fish 排在前面请求：它是优先引擎，那一轨在上面、也先自动播放
                  onClick={() => void run(['fish', 'mimo'])}
                >
                  双引擎 A/B 对比
                </Button>
                {busy && (
                  <Button size="sm" variant="ghost" icon={<Square className="size-3.5 fill-current" aria-hidden />} onClick={cancel}>
                    取消
                  </Button>
                )}
                <Button
                  variant="primary"
                  loading={busy}
                  icon={<AudioLines className="size-4" aria-hidden />}
                  disabled={generateReason !== null}
                  title={generateReason ?? undefined}
                  onClick={() => void run([provider])}
                >
                  {busy ? (
                    '合成中…'
                  ) : (
                    <>
                      生成语音
                      <span className="font-sans text-[11px] opacity-60">{shortcutLabel}</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>

          {Object.entries(errors).map(([target, cause]) => (
            <ErrorBar
              key={target}
              error={cause}
              className="mt-3"
              onRetry={() => void run([target as ProviderId])}
            />
          ))}
        </div>

        <TakesList
          takes={takes}
          currentId={player.currentId}
          onPlay={playTake}
          onStar={toggleStar}
          onDownload={downloadTake}
          onClear={() => setTakes([])}
        />
      </section>

      {/* 右侧声音配置 */}
      <aside className="flex shrink-0 flex-col border-t border-line bg-surface xl:h-full xl:w-[340px] xl:border-t-0 xl:border-l">
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-5">
          <div role="tablist" className="flex items-center gap-5 text-sm font-medium">
            {PANEL_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={panelTab === tab.id}
                onClick={() => setPanelTab(tab.id)}
                className={cn(
                  '-mb-px border-b-2 px-0.5 pb-1 transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
                  panelTab === tab.id ? 'border-ink text-ink' : 'border-transparent text-faint hover:text-ink',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] tabular-nums text-muted">{formatBadge}</span>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {panelTab === 'config' ? (
            <div className="space-y-5">
              <div>
                <PanelLabel label="合成引擎" aside="选音色时自动切换" />
                <Segmented
                  fill
                  value={provider}
                  onChange={setProvider}
                  options={[
                    { value: 'fish', label: <EngineOption provider="fish" /> },
                    { value: 'mimo', label: <EngineOption provider="mimo" /> },
                  ]}
                />
              </div>

              {!configured && (
                <Alert tone="warning" title="尚未配置密钥">
                  {PROVIDER_NAMES[provider]} 的 API Key 还没有配置，暂时无法用这个引擎合成。
                </Alert>
              )}

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-medium text-muted">当前音色</span>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="text-xs font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                  >
                    更换音色 →
                  </button>
                </div>
                <VoiceCard
                  voice={voice}
                  tags={voice ? voiceTags(voice, voiceStore.voices) : []}
                  loading={voice !== null && preview.loadingId === previewTrackId(voice)}
                  playing={voice !== null && preview.playingId === previewTrackId(voice)}
                  onAudition={auditionVoice}
                  onChange={() => setPickerOpen(true)}
                />
                {voice !== null && preview.loadingId === previewTrackId(voice) && (
                  <p className="mt-2 text-xs text-faint">正在合成试听，请稍候…</p>
                )}
                {voice !== null && preview.loadingId === null && preview.error !== null && preview.errorId === previewTrackId(voice) && (
                  <ErrorBar error={preview.error} className="mt-2" />
                )}
              </div>

              <StyleSection
                provider={provider}
                style={style}
                onStyle={setStyle}
                directorOn={directorOn}
                onDirectorOn={setDirectorOn}
                director={director}
                onDirector={setDirector}
                mimoSpeed={mimoSpeed}
                onMimoSpeed={setMimoSpeed}
                speed={speed}
                onSpeed={setSpeed}
                fishModel={fishModel}
                onFishModel={setFishModel}
              />

              <OutputSection
                provider={provider}
                format={format}
                onFormat={setFormat}
                mp3Bitrate={mp3Bitrate}
                onMp3Bitrate={setMp3Bitrate}
                sampleRate={sampleRate}
                onSampleRate={setSampleRate}
              />
            </div>
          ) : (
            <RecentPanel entries={history.entries} loaded={history.loaded} playingId={player.playing ? player.currentId : null} onPlay={(entry) => void playRecent(entry)} />
          )}
        </div>
      </aside>

      <VoicePickerDialog open={pickerOpen} onClose={closePicker} current={voice} onPick={pickVoice} />
    </div>
  );
}

function PanelLabel({ label, aside }: { label: string; aside?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-muted">{label}</span>
      {aside && <span className="text-[11px] text-faint">{aside}</span>}
    </div>
  );
}

function EngineOption({ provider }: { provider: ProviderId }) {
  return (
    <span className="inline-flex items-center gap-2">
      <ProviderDot provider={provider} />
      {PROVIDER_NAMES[provider]}
    </span>
  );
}

/** 右侧面板里的“当前音色”卡片。 */
function VoiceCard({
  voice,
  tags,
  loading,
  playing,
  onAudition,
  onChange,
}: {
  voice: VoiceRef | null;
  tags: string[];
  loading: boolean;
  playing: boolean;
  onAudition: () => void;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3.5">
      {voice ? (
        <>
          <div className="flex min-w-0 items-center gap-3">
            <VoiceOrb seed={`${voice.kind}:${voice.id}`} size={44} glow />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink" title={voice.name}>
                {voice.name}
              </p>
              <p className="mt-0.5 truncate text-xs text-faint">{tags.join(' · ')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onAudition}
            disabled={loading}
            aria-label={playing ? '暂停试听' : '试听这个音色'}
            title={
              voice.kind === 'sample' || voice.kind === 'design'
                ? '播放保存的样本音频'
                : '用一句示例文本实时合成（消耗合成额度）'
            }
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-ink transition-transform hover:bg-surface-3 active:scale-95 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-50"
          >
            {loading ? (
              <Spinner />
            ) : playing ? (
              <Pause className="size-3.5 fill-current" aria-hidden />
            ) : (
              <Play className="ml-0.5 size-3.5 fill-current" aria-hidden />
            )}
          </button>
        </>
      ) : (
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-faint">
            <Mic className="size-4" aria-hidden />
          </span>
          <p className="text-xs leading-relaxed text-faint">
            还没有选择音色，
            <br />
            点右侧「更换」挑一个
          </p>
        </div>
      )}
      <Button size="sm" onClick={onChange}>
        更换
      </Button>
    </div>
  );
}

/**
 * 引擎各自的参数。两家引擎能调的东西不一样，所以按引擎切换整块内容：
 * MiMo 是自然语言的导演指令 + 三档语速；Fish 是风格提示 + 模型 + 连续语速。
 */
function StyleSection({
  provider,
  style,
  onStyle,
  directorOn,
  onDirectorOn,
  director,
  onDirector,
  mimoSpeed,
  onMimoSpeed,
  speed,
  onSpeed,
  fishModel,
  onFishModel,
}: {
  provider: ProviderId;
  style: string;
  onStyle: (style: string) => void;
  directorOn: boolean;
  onDirectorOn: (on: boolean) => void;
  director: Director;
  onDirector: (director: Director) => void;
  mimoSpeed: MimoSpeed;
  onMimoSpeed: (speed: MimoSpeed) => void;
  speed: number;
  onSpeed: (speed: number) => void;
  fishModel: string;
  onFishModel: (model: string) => void;
}) {
  const presets: StylePreset[] = provider === 'mimo' ? MIMO_STYLE_PRESETS : FISH_STYLE_PRESETS;
  const modelOption = FISH_MODELS.find((item) => item.id === fishModel);

  return (
    <div className="space-y-3">
      <PanelLabel label={provider === 'mimo' ? '导演风格控制' : '风格提示'} aside={provider === 'mimo' ? '自然语言指令' : 'Fish 专属'} />

      <div className="flex flex-wrap gap-1.5">
        {presets.map((preset) => (
          <Chip
            key={preset.label}
            active={style.trim() === preset.text}
            onClick={() => {
              onStyle(preset.text);
              if (directorOn) onDirectorOn(false);
            }}
          >
            {preset.label}
          </Chip>
        ))}
      </div>

      {directorOn ? (
        <div className="space-y-2.5">
          <Field label="角色" hint="人物的身份、性格底色、说话习惯">
            <Textarea rows={2} value={director.role} onChange={(event) => onDirector({ ...director, role: event.target.value })} />
          </Field>
          <Field label="场景" hint="此刻发生了什么、和谁说话、情绪处在什么位置">
            <Textarea rows={2} value={director.scene} onChange={(event) => onDirector({ ...director, scene: event.target.value })} />
          </Field>
          <Field label="指导" hint="语速、气息、停顿、重音、情绪起伏">
            <Textarea rows={3} value={director.guidance} onChange={(event) => onDirector({ ...director, guidance: event.target.value })} />
          </Field>
        </div>
      ) : (
        <Textarea
          rows={3}
          value={style}
          onChange={(event) => onStyle(event.target.value)}
          placeholder={provider === 'mimo' ? '风格指令（可选）' : '整体风格提示（可选）'}
          aria-label="风格指令"
          className="min-h-0 resize-none"
        />
      )}

      {provider === 'mimo' && (
        <button
          type="button"
          onClick={() => onDirectorOn(!directorOn)}
          className="text-[11px] text-faint transition-colors hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
        >
          {directorOn ? '收起三段式，改写成一句话' : '按 角色 / 场景 / 指导 三段来写'}
        </button>
      )}

      {provider === 'fish' ? (
        <>
          <div>
            <PanelLabel label="模型" />
            <Select value={fishModel} onChange={(event) => onFishModel(event.target.value)} aria-label="Fish 模型">
              {FISH_MODELS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
              {!modelOption && <option value={fishModel}>{fishModel}（自定义）</option>}
            </Select>
            {modelOption && <p className="mt-1.5 text-xs leading-relaxed text-faint">{modelOption.note}</p>}
          </div>
          <Slider
            label="语速"
            value={speed}
            min={0.5}
            max={2}
            step={0.05}
            onChange={onSpeed}
            format={(value) => `${value.toFixed(2)}×`}
          />
        </>
      ) : (
        <div>
          <PanelLabel label="语速" />
          <Segmented
            fill
            value={mimoSpeed}
            onChange={onMimoSpeed}
            options={[
              { value: 'slow', label: '慢' },
              { value: 'normal', label: '正常' },
              { value: 'fast', label: '快' },
            ]}
          />
          <p className="mt-1.5 text-xs leading-relaxed text-faint">MiMo 没有语速参数，这一档会转换成一句文字指令附加到风格里。</p>
        </div>
      )}
    </div>
  );
}

function Chip({
  active = false,
  onClick,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
        active ? 'border-transparent bg-cta text-on-cta' : 'border-line bg-surface-2 text-muted hover:bg-surface-3 hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

function OutputSection({
  provider,
  format,
  onFormat,
  mp3Bitrate,
  onMp3Bitrate,
  sampleRate,
  onSampleRate,
}: {
  provider: ProviderId;
  format: AudioFormat;
  onFormat: (format: AudioFormat) => void;
  mp3Bitrate: Mp3Bitrate;
  onMp3Bitrate: (bitrate: Mp3Bitrate) => void;
  sampleRate: number;
  onSampleRate: (rate: number) => void;
}) {
  const sampleRates = sampleRatesFor(format);
  const hint =
    format === 'pcm'
      ? 'PCM 是不带容器的裸采样数据，只能下载，无法在线试听。'
      : format === 'opus'
        ? 'Opus 体积小，适合语音通话与流媒体。'
        : undefined;

  return (
    <div className="space-y-3 border-t border-line pt-4">
      <PanelLabel label="输出格式" />
      <Segmented
        fill
        value={format}
        onChange={onFormat}
        options={AUDIO_FORMATS[provider].map((id) => ({ value: id, label: FORMAT_LABELS[id] }))}
      />
      {hint && <p className="text-xs leading-relaxed text-faint">{hint}</p>}

      {provider === 'fish' && format === 'mp3' && (
        <div>
          <PanelLabel label="MP3 码率" />
          <Select
            value={String(mp3Bitrate)}
            onChange={(event) => onMp3Bitrate(Number(event.target.value) as Mp3Bitrate)}
            aria-label="MP3 码率"
          >
            {FISH_MP3_BITRATES.map((rate) => (
              <option key={rate} value={String(rate)}>
                {rate} kbps
              </option>
            ))}
          </Select>
        </div>
      )}

      {provider === 'fish' && sampleRates.length > 0 && (
        <div>
          <PanelLabel label="采样率" />
          <Select value={String(sampleRate)} onChange={(event) => onSampleRate(Number(event.target.value))} aria-label="采样率">
            {sampleRates.map((rate) => (
              <option key={rate} value={String(rate)}>
                {formatKHz(rate)}
              </option>
            ))}
          </Select>
        </div>
      )}
    </div>
  );
}

/** 右侧面板“最近记录”分页：点一条就在底部播放器里播。 */
function RecentPanel({
  entries,
  loaded,
  playingId,
  onPlay,
}: {
  entries: HistoryEntry[];
  loaded: boolean;
  playingId: string | null;
  onPlay: (entry: HistoryEntry) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">最近生成</span>
        <button
          type="button"
          onClick={() => navigate('history')}
          className="text-xs text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
        >
          音频库 →
        </button>
      </div>
      {!loaded && <Spinner />}
      {loaded && entries.length === 0 && <p className="text-xs text-faint">还没有生成记录。</p>}
      <ul className="space-y-0.5">
        {entries.slice(0, 40).map((entry) => {
          const active = playingId === historyTrackId(entry.id);
          return (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => onPlay(entry)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
                  active && 'bg-surface-2',
                )}
              >
                <VoiceOrb seed={`voice:${entry.voiceKind}:${entry.voiceId}`} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">{truncate(entry.text, 26)}</span>
                  <span className="flex items-center gap-1.5 text-xs text-faint">
                    <ProviderDot provider={entry.provider} />
                    <span className="truncate">
                      {entry.voiceName} · {entry.durationMs > 0 ? formatDuration(entry.durationMs) : FORMAT_LABELS[entry.format]}
                    </span>
                  </span>
                </span>
                {entry.favorite && <Star className="size-3.5 shrink-0 fill-current text-accent" aria-label="已星标" />}
                {active && <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 写作区下面的版本轨列表。点一行就在底部播放器里播这一轨。 */
function TakesList({
  takes,
  currentId,
  onPlay,
  onStar,
  onDownload,
  onClear,
}: {
  takes: Take[];
  currentId: string | null;
  onPlay: (take: Take) => void;
  onStar: (take: Take) => void;
  onDownload: (take: Take) => void;
  onClear: () => void;
}) {
  return (
    <section className="max-h-[42%] shrink-0 overflow-y-auto border-t border-line px-5 py-4 sm:px-7" aria-label="本次生成">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold tracking-wide text-muted">本次生成 (Takes)</span>
          <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] tabular-nums text-faint">{takes.length}</span>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-faint">
          <span className="hidden sm:inline">
            {takes.length > 0 ? '同一文案可以反复调参对比，点任意一轨试听' : '每一轨都会留在这里，方便反复对比'}
          </span>
          {takes.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="transition-colors hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
            >
              清空
            </button>
          )}
        </div>
      </div>

      {takes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs leading-relaxed text-faint">
          生成结果会出现在这里。写好文案后点「生成语音」，或按 {modKey} + Enter。
        </p>
      ) : (
        <ul className="space-y-2">
          {takes.map((take) => (
            <TakeRow
              key={take.id}
              take={take}
              active={currentId === take.id}
              onPlay={() => onPlay(take)}
              onStar={() => onStar(take)}
              onDownload={() => onDownload(take)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function TakeRow({
  take,
  active,
  onPlay,
  onStar,
  onDownload,
}: {
  take: Take;
  active: boolean;
  onPlay: () => void;
  onStar: () => void;
  onDownload: () => void;
}) {
  const details = [
    take.model,
    take.format ? FORMAT_LABELS[take.format] : '',
    take.blob ? formatBytes(take.blob.size) : '',
    `耗时 ${formatElapsed(take.elapsedMs)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        aria-label={`播放 Take #${take.seq}`}
        title={details}
        onClick={onPlay}
        onKeyDown={(event) => {
          // 焦点在里面的星标 / 下载按钮上时，按键是给按钮的，不触发行本身的播放
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onPlay();
          }
        }}
        className={cn(
          'flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
          active ? 'border-accent/60 bg-surface' : 'border-line bg-surface hover:bg-surface-2',
        )}
      >
        <span
          className={cn(
            'shrink-0 rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums',
            active ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted',
          )}
        >
          Take #{take.seq}
        </span>
        {take.provider && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs">
            <ProviderDot provider={take.provider} />
            <span className="truncate text-ink">{PROVIDER_NAMES[take.provider]}</span>
            <span className="text-faint">·</span>
            <span className="truncate text-muted">{take.voice.name}</span>
          </span>
        )}
        <div className="hidden min-w-[96px] max-w-[34%] flex-1 sm:block">
          <Waveform track={take} bars={56} height="h-7" />
        </div>
        <span className="ml-auto shrink-0 text-xs tabular-nums text-muted">
          {(take.durationMs ?? 0) > 0 ? formatDuration(take.durationMs ?? 0) : take.format ? FORMAT_LABELS[take.format] : ''}
        </span>
        {/* 这两个按钮在可点的整行里面，拦住冒泡，免得点星标触发了播放 */}
        <span className="flex shrink-0 items-center" onClick={(event) => event.stopPropagation()}>
          <IconButton
            label={take.starred ? '取消星标' : '星标'}
            aria-pressed={take.starred}
            onClick={onStar}
            className={take.starred ? 'text-accent hover:text-accent' : undefined}
          >
            <Star className={cn('size-4', take.starred && 'fill-current')} aria-hidden />
          </IconButton>
          <IconButton label="下载" onClick={onDownload}>
            <Download className="size-4" aria-hidden />
          </IconButton>
        </span>
      </div>
    </li>
  );
}

/** 按分组排列的全部风格标签，点一下插入到合成文本里。 */
function StyleTagPicker({ tags, onPick }: { tags: StyleTag[]; onPick: (tag: StyleTag) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, StyleTag[]>();
    for (const tag of tags) {
      const list = map.get(tag.group);
      if (list) list.push(tag);
      else map.set(tag.group, [tag]);
    }
    return [...map.entries()];
  }, [tags]);

  return (
    <div className="space-y-2">
      {groups.map(([group, items]) => (
        <div key={group} className="flex gap-2">
          <span className="w-16 shrink-0 pt-1 text-xs leading-5 text-faint">{group}</span>
          <div className="flex flex-wrap gap-1.5">
            {items.map((tag) => (
              <button
                key={tag.text}
                type="button"
                onClick={() => onPick(tag)}
                title={`插入 ${tag.text.trim()}`}
                className="rounded-md border border-line bg-surface-2 px-2 py-0.5 text-xs text-muted transition-colors hover:border-accent hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
              >
                {tag.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
