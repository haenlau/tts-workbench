import { ApiError, apiBlob, apiJson, request } from '../api/client';
import { base64ToBytes } from '../audio/base64';
import { toAudioFile, type AudioFile } from '../audio/download';
import { readBytes, toBlob } from '../lib/bytes';
import { safeFileName } from '../lib/format';
import type { LocalVoice } from '../storage/db';
import { getVoice, getVoiceAudio, patchVoice } from '../storage/voices';
import { DEFAULT_FISH_MODEL, FISH_REFERENCE_TEXT_MAX, FISH_STYLE_TAGS } from './presets';
import {
  ProviderError,
  type ProviderAdapter,
  type SynthParams,
  type SynthResult,
  type VoiceRef,
} from './types';

const PAGE_SIZE = 20;
/** 小于这个字节数说明引擎没有生成任何语音（例如文本里没有可朗读的内容）。 */
const MIN_AUDIO_BYTES = 200;

export interface FishModel {
  _id: string;
  title: string;
  description: string;
  state: 'created' | 'training' | 'trained' | 'failed';
  visibility: 'public' | 'unlist' | 'private';
  // 以下字段接口文档标为必有，但公开音色库里偶有缺失，按可选处理
  languages?: string[];
  tags?: string[];
  created_at: string;
  task_count?: number;
  like_count?: number;
  author?: { _id: string; nickname: string };
  samples?: Array<{ title: string; text: string; audio: string }>;
}

export interface FishModelPage {
  items: FishModel[];
  hasMore: boolean;
  /** Fish 对公开音色库只开放前 1000 条，再往后翻不了。 */
  windowLimited: boolean;
}

interface RawFishModelPage {
  total?: number;
  items?: FishModel[];
  has_more?: boolean | null;
  window_limited?: boolean;
  accessible_upper_bound?: number | null;
}

async function fetchModels(filters: Record<string, string>, page: number): Promise<FishModelPage> {
  const query = new URLSearchParams({ ...filters, page_size: String(PAGE_SIZE), page_number: String(page) });
  const raw = await apiJson<RawFishModelPage>(`/fish/model?${query.toString()}`);
  const items = raw.items ?? [];
  // “我的模型”直接给 has_more；公开音色库不给，只能按“本页满了且还没到可翻页上限”推断
  const accessible = raw.accessible_upper_bound ?? raw.total ?? 0;
  const hasMore = raw.has_more ?? (items.length === PAGE_SIZE && page * PAGE_SIZE < accessible);
  return { items, hasMore, windowLimited: Boolean(raw.window_limited) };
}

/** 我创建（或保存到自己账号下）的 Fish 模型。 */
export const listMyFishModels = (page: number): Promise<FishModelPage> =>
  fetchModels({ self: 'true', sort_by: 'created_at' }, page);

/**
 * 公开音色库。title 会匹配名称、描述和标签；language 按语言筛选（一次只能传一种）。
 *
 * 注意不带条件时接口默认按热度排，前 100 个里中文音色只有个位数（2026-12-05 实测：英语 44、西语 24、俄语 10、
 * 阿拉伯语 10、日语 5、中文 3），所以在已加载的结果里排一下序没有意义。要“中文优先”必须按语言分别去取，
 * 见下面的 PUBLIC_LANGUAGE_GROUPS。
 */
export const searchPublicFishModels = (title: string, page: number, language?: string): Promise<FishModelPage> =>
  fetchModels(
    {
      ...(title.trim() ? { title: title.trim() } : {}),
      ...(language ? { language } : {}),
    },
    page,
  );

export type PublicLanguageGroupId = 'zh' | 'ja' | 'en' | 'other';

export interface PublicLanguageGroup {
  id: PublicLanguageGroupId;
  /** 传给接口的 language 参数；“其他语言”没有对应的筛选值，只能不带条件去取。 */
  language: string | null;
  label: string;
}

/**
 * 公开音色库的分组和展示顺序：中文优先，其次日语、英语，最后是其余语言。
 * 每种语言各有独立的 1000 条窗口，互不挤占。
 */
export const PUBLIC_LANGUAGE_GROUPS: readonly PublicLanguageGroup[] = [
  { id: 'zh', language: 'zh', label: '中文' },
  { id: 'ja', language: 'ja', label: '日语' },
  { id: 'en', language: 'en', label: '英语' },
  { id: 'other', language: null, label: '其他语言' },
];

/**
 * 一个音色属于哪一组：按 中文 → 日语 → 英语 的优先级认它会的语言，
 * 所以会多种语言的音色只出现在最靠前的那一组，不会重复；三种都不会的归入“其他语言”。
 * “其他语言”那组的接口查询不带语言条件，返回里混着前三组的音色，调用方要用这个函数再筛一遍。
 */
export function publicGroupOf(model: FishModel): PublicLanguageGroupId {
  const codes = (model.languages ?? []).map((code) => code.toLowerCase());
  if (codes.some((code) => code.startsWith('zh'))) return 'zh';
  if (codes.some((code) => code.startsWith('ja'))) return 'ja';
  if (codes.some((code) => code.startsWith('en'))) return 'en';
  return 'other';
}

const LANGUAGE_LABELS: Record<string, string> = {
  zh: '中文',
  ja: '日语',
  en: '英语',
  ko: '韩语',
  es: '西班牙语',
  fr: '法语',
  de: '德语',
  ru: '俄语',
  pt: '葡萄牙语',
  it: '意大利语',
  ar: '阿拉伯语',
  th: '泰语',
  vi: '越南语',
  id: '印尼语',
  hi: '印地语',
  tr: '土耳其语',
  nl: '荷兰语',
  pl: '波兰语',
};

/** 音色卡上显示的语言名。接口给的是语言代码，表里没有的原样显示。 */
export const languageLabel = (code: string): string => LANGUAGE_LABELS[code.toLowerCase()] ?? code;

export async function deleteFishModel(id: string): Promise<void> {
  await request(`/fish/model/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function fishCredit(): Promise<string> {
  const result = await apiJson<{ credit?: string }>('/fish/wallet/self/api-credit');
  return result.credit ?? '-';
}

/** 用一段样本音频在 Fish 上创建持久模型（官方推荐做法：比每次内联样本音质更好、延迟更低）。 */
export async function createModelFromVoice(voice: LocalVoice): Promise<FishModel> {
  const blob = await getVoiceAudio(voice.id);
  if (!blob) throw new ProviderError('找不到这个音色的样本音频，无法创建 Fish 模型。', 'SAMPLE_MISSING');

  const form = new FormData();
  form.set('type', 'tts');
  form.set('title', voice.name);
  form.set('description', voice.description);
  form.set('visibility', 'private');
  form.set('train_mode', 'fast');
  form.set('enhance_audio_quality', 'true');
  if (voice.transcript.trim()) form.set('texts', voice.transcript.trim());
  form.append(
    'voices',
    new File([blob], `${safeFileName(voice.name)}.${voice.audioFormat}`, {
      type: voice.audioFormat === 'mp3' ? 'audio/mpeg' : 'audio/wav',
    }),
  );

  const model = await apiJson<FishModel>('/fish/model', { method: 'POST', body: form });
  if (model.state === 'failed') {
    throw new ProviderError(
      `Fish 建模失败（模型 ${model._id}）。请确认样本是清晰的单人语音，然后重新创建。`,
      'MODEL_TRAINING_FAILED',
    );
  }
  if (!model._id) throw new ProviderError('Fish 没有返回模型 ID。', 'EMPTY_RESULT');
  return model;
}

/** 把音色解析成 Fish 的 reference_id。 */
async function resolveReferenceId(voice: VoiceRef): Promise<string> {
  if (voice.kind === 'fish-model') return voice.id;
  if (voice.kind === 'preset') {
    throw new ProviderError('MiMo 的预置音色不能在 Fish 上使用，请选择“我的音色”或 Fish 模型。', 'VOICE_UNSUPPORTED');
  }
  const local = await getVoice(voice.id);
  if (!local) throw new ProviderError('这个音色已被删除，请重新选择。', 'VOICE_NOT_FOUND');
  if (local.fishModelId) return local.fishModelId;

  // 首次在 Fish 上使用：用样本建一个持久模型并记住 ID
  const created = await createModelFromVoice(local);
  await patchVoice(local.id, { fishModelId: created._id });
  return created._id;
}

async function synthesize(voice: VoiceRef, text: string, params: SynthParams): Promise<SynthResult> {
  const startedAt = performance.now();
  const model = params.fishModel?.trim() || DEFAULT_FISH_MODEL;

  const send = async (referenceId: string): Promise<AudioFile> => {
    // Fish 没有独立的指令字段：整体风格以 [提示] 的形式放在文本开头，和行内标签语法一致
    const style = params.style?.trim().replace(/[[\]]/g, '');
    const body: Record<string, unknown> = {
      text: style ? `[${style}] ${text}` : text,
      reference_id: referenceId,
      format: params.format,
    };
    if (params.sampleRate) body.sample_rate = params.sampleRate;
    if (params.format === 'mp3' && params.mp3Bitrate) body.mp3_bitrate = params.mp3Bitrate;
    if (params.speed && params.speed !== 1) body.prosody = { speed: params.speed };

    const { blob, contentType } = await apiBlob('/fish/v1/tts', {
      method: 'POST',
      headers: { model },
      body,
      signal: params.signal,
      onProgress: params.onProgress,
    });
    // 正常情况下引擎直接返回音频字节；返回 JSON 说明出了问题
    if (contentType.includes('application/json')) {
      const body = await blob.text();
      let message = 'Fish 返回了 JSON 而不是音频。';
      try {
        message = (JSON.parse(body) as { message?: string }).message || message;
      } catch {
        // 不是合法 JSON，沿用默认文案
      }
      throw new ProviderError(message, 'UNEXPECTED_RESPONSE');
    }
    const bytes = await readBytes(blob);
    if (bytes.length < MIN_AUDIO_BYTES) {
      throw new ProviderError('Fish 没有生成任何语音。请检查文本里是否包含可朗读的内容。', 'EMPTY_AUDIO');
    }
    return toAudioFile(bytes, params.format);
  };

  let referenceId = await resolveReferenceId(voice);
  let file: AudioFile;
  let note: string | undefined;
  try {
    file = await send(referenceId);
  } catch (error) {
    // 记住的 Fish 模型可能已经在别处被删除：清掉映射、重建一次；其它错误原样抛出
    const recoverable = error instanceof ApiError && error.status === 404 && voice.kind !== 'fish-model';
    if (!recoverable) throw error;
    await patchVoice(voice.id, { fishModelId: undefined });
    referenceId = await resolveReferenceId(voice);
    file = await send(referenceId);
    note = '原先关联的 Fish 模型已不存在，已用样本自动重新创建。';
  }

  return {
    audio: file.blob,
    format: file.format,
    mime: file.mime,
    model,
    elapsedMs: Math.round(performance.now() - startedAt),
    note,
  };
}

export const fishAdapter: ProviderAdapter = {
  id: 'fish',
  label: 'Fish Audio',
  formats: ['mp3', 'wav', 'opus', 'pcm'],
  styleTags: FISH_STYLE_TAGS,
  synthesize,
  async testConnection() {
    return `连接正常，API Credit：${await fishCredit()}`;
  },
};

export interface FishDesignRequest {
  instruction: string;
  referenceText: string;
  /** 候选数量，1–4。 */
  n: number;
  /** BCP-47 语言提示，空字符串表示自动。 */
  language: string;
  signal?: AbortSignal;
}

export interface FishDesignCandidate {
  id: string;
  index: number;
  /** 候选试听音频，WAV。 */
  audio: Blob;
  sampleRate: number;
  durationMs: number;
  /** 候选里实际朗读的文字。 */
  text: string;
}

/** 音色设计：返回若干候选，每个附带一段朗读 reference_text 的 WAV。按请求计费，与候选数量无关。 */
export async function fishDesign(req: FishDesignRequest): Promise<FishDesignCandidate[]> {
  const instruction = req.instruction.trim();
  if (!instruction) throw new ProviderError('请先填写音色描述。', 'VALIDATION');
  if (instruction.length > 2000) throw new ProviderError('音色描述不能超过 2000 个字符。', 'VALIDATION');
  const referenceText = req.referenceText.trim().slice(0, FISH_REFERENCE_TEXT_MAX);
  if (!referenceText) throw new ProviderError('请填写试听文本（最多 150 个字符）。', 'VALIDATION');

  // 该接口会拒绝任何未定义的字段，所以只发送文档列出的这几项
  const body: Record<string, unknown> = {
    instruction,
    n: Math.min(4, Math.max(1, Math.round(req.n))),
    reference_text: referenceText,
  };
  if (req.language) body.language = req.language;

  const result = await apiJson<{
    candidates?: Array<{
      id?: string;
      index?: number;
      audio_base64?: string;
      sample_rate?: number;
      duration_ms?: number;
      text?: string | null;
    }>;
  }>('/fish/v1/voice-design', { method: 'POST', headers: { model: 'voice-design-1' }, body, signal: req.signal });

  const candidates = (result.candidates ?? []).flatMap((candidate, position) =>
    candidate.audio_base64
      ? [
          {
            id: candidate.id ?? `candidate-${position}`,
            index: candidate.index ?? position,
            audio: toBlob([base64ToBytes(candidate.audio_base64)], 'audio/wav'),
            sampleRate: candidate.sample_rate ?? 0,
            durationMs: candidate.duration_ms ?? 0,
            text: candidate.text ?? referenceText,
          },
        ]
      : [],
  );
  if (!candidates.length) throw new ProviderError('Fish 没有返回任何音色候选，请调整描述后重试。', 'EMPTY_RESULT');
  return candidates;
}
