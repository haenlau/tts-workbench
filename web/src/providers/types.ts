export type ProviderId = 'mimo' | 'fish';
export type AudioFormat = 'mp3' | 'wav' | 'opus' | 'pcm';
export type VoiceKind = 'preset' | 'sample' | 'design' | 'fish-model';
export type Mp3Bitrate = 64 | 128 | 192;

/**
 * 工作台对“用哪个音色”的统一描述。
 * - preset      MiMo 预置音色（仅 MiMo 可用）
 * - sample      本地克隆样本（MiMo 内联 base64；Fish 自动建持久模型）
 * - design      设计出的音色（MiMo 用文字描述；Fish 用设计产出的样本）
 * - fish-model  Fish 模型，含我自己创建的和公开音色库里的（仅 Fish 可用）
 */
export interface VoiceRef {
  kind: VoiceKind;
  id: string;
  name: string;
  /** 本地音色（sample / design）已关联的 Fish 模型 ID；有了它就不必再自动建模。 */
  fishModelId?: string;
}

/** 风格标签快捷插入项。prefix = 放在文本开头的整体风格；inline = 插入到光标处。 */
export interface StyleTag {
  group: string;
  label: string;
  text: string;
  placement: 'prefix' | 'inline';
}

export interface SynthParams {
  format: AudioFormat;
  sampleRate?: number;
  mp3Bitrate?: number;
  /** 0.5–2.0。MiMo 没有语速参数，会转换成文字指令。 */
  speed?: number;
  /** 自然语言风格指令。 */
  style?: string;
  /** Fish 的 model 头。 */
  fishModel?: string;
  signal?: AbortSignal;
  onProgress?: (receivedBytes: number, totalBytes: number | null) => void;
}

export interface SynthResult {
  audio: Blob;
  format: AudioFormat;
  mime: string;
  model: string;
  elapsedMs: number;
  /** MiMo voicedesign 开启文本润色时返回的最终播报文本。 */
  finalText?: string;
  /** 需要告知用户的非错误信息，例如“Fish 模型已自动重建”。 */
  note?: string;
}

export interface ProviderAdapter {
  id: ProviderId;
  label: string;
  formats: AudioFormat[];
  styleTags: StyleTag[];
  synthesize(voice: VoiceRef, text: string, params: SynthParams): Promise<SynthResult>;
  /** 成功时返回一句给人看的状态说明；失败时抛错。 */
  testConnection(): Promise<string>;
}

/** 引擎返回了响应，但内容不是可用的结果（被截断、被过滤、没有音频……）。 */
export class ProviderError extends Error {
  readonly code: string;

  constructor(message: string, code = 'PROVIDER_ERROR') {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
  }
}
