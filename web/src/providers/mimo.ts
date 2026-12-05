import { apiJson } from '../api/client';
import { base64ToBytes, bytesToBase64 } from '../audio/base64';
import { toBlob, readBytes } from '../lib/bytes';
import { getVoice, getVoiceAudio } from '../storage/voices';
import { MIMO_STYLE_TAGS } from './presets';
import {
  ProviderError,
  type ProviderAdapter,
  type SynthParams,
  type SynthResult,
} from './types';

const MODELS = {
  preset: 'mimo-v2.5-tts',
  design: 'mimo-v2.5-tts-voicedesign',
  sample: 'mimo-v2.5-tts-voiceclone',
} as const;

type MimoFormat = 'mp3' | 'wav';

/** 文档：克隆样本转成 base64 后不能超过 10 MB。 */
const SAMPLE_BASE64_LIMIT = 10 * 1024 * 1024;

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface ChatCompletion {
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      content?: string | null;
      audio?: { data?: string | null } | null;
      final_text_preview?: string | null;
    } | null;
  }>;
}

function assertFormat(format: SynthParams['format']): MimoFormat {
  if (format !== 'mp3' && format !== 'wav') {
    throw new ProviderError(`MiMo 只支持 mp3 / wav 输出，当前选择的是 ${format}。`, 'UNSUPPORTED_FORMAT');
  }
  return format;
}

function mimeOf(format: MimoFormat): string {
  return format === 'mp3' ? 'audio/mpeg' : 'audio/wav';
}

/** MiMo 没有语速参数，只能用文字描述。 */
function speedInstruction(speed?: number): string {
  if (!speed || Math.abs(speed - 1) < 0.05) return '';
  return speed < 1 ? '语速放慢一些，吐字从容' : '语速稍快一些，节奏明快';
}

function buildInstruction(params: SynthParams): string {
  return [params.style?.trim(), speedInstruction(params.speed)].filter(Boolean).join('\n');
}

/** 克隆样本以 data URL 的形式随每次请求内联发送。 */
async function sampleDataUrl(voiceId: string): Promise<string> {
  const voice = await getVoice(voiceId);
  const audio = await getVoiceAudio(voiceId);
  if (!voice || !audio) throw new ProviderError('找不到这个音色的样本音频，请重新创建。', 'SAMPLE_MISSING');

  const bytes = await readBytes(audio);
  const family = voice.audioFormat === 'mp3' ? 'audio/mpeg' : 'audio/wav';
  if (bytes.length > (SAMPLE_BASE64_LIMIT * 3) / 4) {
    const size = Math.ceil((bytes.length * 4) / 3 / 1024 / 1024);
    throw new ProviderError(
      `克隆样本过大：MiMo 要求 base64 编码后不超过 10 MB（当前约 ${size} MB）。请改用更短的样本。`,
      'SAMPLE_TOO_LARGE',
    );
  }
  return `data:${family};base64,${bytesToBase64(bytes)}`;
}

function toResult(completion: ChatCompletion, format: MimoFormat, model: string, startedAt: number): SynthResult {
  const choice = completion.choices?.[0];
  if (!choice?.message) throw new ProviderError('MiMo 没有返回任何结果，请稍后重试。', 'EMPTY_RESULT');

  const reason = choice.finish_reason ?? 'stop';
  if (reason === 'length') {
    throw new ProviderError('文本过长，输出达到了单次合成的长度上限并被截断。请缩短文本后重试。', 'TRUNCATED');
  }
  if (reason === 'content_filter') {
    throw new ProviderError('内容被 MiMo 的安全策略过滤，请调整文本。', 'CONTENT_FILTERED');
  }

  const data = choice.message.audio?.data;
  if (!data) {
    const content = choice.message.content?.trim();
    throw new ProviderError(
      content ? `MiMo 没有返回音频，而是回复了文本：「${content}」` : 'MiMo 返回的结果里没有音频数据。',
      'NO_AUDIO',
    );
  }

  const mime = mimeOf(format);
  return {
    audio: toBlob([base64ToBytes(data)], mime),
    format,
    mime,
    model,
    elapsedMs: Math.round(performance.now() - startedAt),
    finalText: choice.message.final_text_preview ?? undefined,
  };
}

export const mimoAdapter: ProviderAdapter = {
  id: 'mimo',
  label: '小米 MiMo',
  formats: ['mp3', 'wav'],
  styleTags: MIMO_STYLE_TAGS,

  async synthesize(voice, text, params) {
    const format = assertFormat(params.format);
    const startedAt = performance.now();

    const messages: ChatMessage[] = [];
    const audio: Record<string, unknown> = { format };
    let model: string;

    switch (voice.kind) {
      case 'preset': {
        model = MODELS.preset;
        audio.voice = voice.id;
        const instruction = buildInstruction(params);
        if (instruction) messages.push({ role: 'user', content: instruction });
        break;
      }
      case 'design': {
        // voicedesign 模型里，user 消息就是音色描述，必填
        model = MODELS.design;
        const local = await getVoice(voice.id);
        if (!local) throw new ProviderError('这个音色已被删除，请重新选择。', 'VOICE_NOT_FOUND');
        const description = local.description.trim();
        if (!description) throw new ProviderError('这个设计音色没有保存音色描述，无法在 MiMo 上使用。', 'VOICE_NOT_FOUND');
        const style = params.style?.trim();
        messages.push({
          role: 'user',
          content: style ? `${description}\n\n表达要求：${style}` : description,
        });
        break;
      }
      case 'sample': {
        model = MODELS.sample;
        audio.voice = await sampleDataUrl(voice.id);
        const instruction = buildInstruction(params);
        if (instruction) messages.push({ role: 'user', content: instruction });
        break;
      }
      default:
        throw new ProviderError('这是 Fish 的音色，不能在 MiMo 上使用。', 'VOICE_UNSUPPORTED');
    }

    // 接口约定：要合成的文本放在 assistant 消息里，user 消息只放指令
    messages.push({ role: 'assistant', content: text });

    const completion = await apiJson<ChatCompletion>('/mimo/chat/completions', {
      method: 'POST',
      body: { model, messages, audio },
      signal: params.signal,
    });
    return toResult(completion, format, model, startedAt);
  },

  async testConnection() {
    const result = await apiJson<{ data?: Array<{ id: string }> }>('/mimo/models');
    const ids = (result.data ?? []).map((item) => item.id);
    const tts = ids.filter((id) => id.includes('tts'));
    if (!tts.length) {
      throw new ProviderError(`连接正常，但账号下没有看到 TTS 模型（可见模型：${ids.join(', ') || '无'}）。`, 'NO_TTS_MODEL');
    }
    return `连接正常，账号可用 ${tts.length} 个 TTS 模型：${tts.join('、')}`;
  },
};

export interface MimoDesignRequest {
  description: string;
  text: string;
  /** 开启后由模型润色试听文本；文本为空时自动生成一段。 */
  polishText: boolean;
  format: MimoFormat;
  signal?: AbortSignal;
}

/** 音色设计的试听：voicedesign 模型 + 音色描述，直接得到一段音频。 */
export async function mimoDesignPreview(req: MimoDesignRequest): Promise<SynthResult> {
  const startedAt = performance.now();
  const description = req.description.trim();
  if (!description) throw new ProviderError('请先填写音色描述。', 'VALIDATION');
  const text = req.text.trim();
  if (!text && !req.polishText) {
    throw new ProviderError('请填写试听文本，或开启“自动生成试听文本”。', 'VALIDATION');
  }

  const messages: ChatMessage[] = [{ role: 'user', content: description }];
  if (text) messages.push({ role: 'assistant', content: text });

  const audio: Record<string, unknown> = { format: req.format };
  if (req.polishText) audio.optimize_text_preview = true;

  const completion = await apiJson<ChatCompletion>('/mimo/chat/completions', {
    method: 'POST',
    body: { model: MODELS.design, messages, audio },
    signal: req.signal,
  });
  return toResult(completion, req.format, MODELS.design, startedAt);
}
