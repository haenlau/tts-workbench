import { readBytes } from '../lib/bytes';
import { encodeWavMono, parseWav } from './wav';

let context: AudioContext | null = null;

function getContext(): AudioContext {
  if (!context) context = new AudioContext();
  return context;
}

export async function decodeAudio(blob: Blob): Promise<AudioBuffer> {
  // decodeAudioData 会接管传入的 ArrayBuffer，所以每次都从 Blob 重新读一份
  const data = await blob.arrayBuffer();
  const ctx = getContext();
  return new Promise<AudioBuffer>((resolve, reject) => {
    // 用回调形式而不是 await ctx.decodeAudioData(data)：Safari 的旧实现只支持回调
    ctx.decodeAudioData(data, resolve, reject);
  });
}

export interface AudioProbe {
  durationMs: number;
  sampleRate: number;
  channels: number;
}

/** 取时长、采样率、声道数。浏览器解不了的编码退回到读 WAV 头；两者都不行才报错。 */
export async function probeAudio(blob: Blob): Promise<AudioProbe> {
  let decodeError: unknown;
  try {
    const buffer = await decodeAudio(blob);
    return {
      durationMs: Math.round(buffer.duration * 1000),
      sampleRate: buffer.sampleRate,
      channels: buffer.numberOfChannels,
    };
  } catch (error) {
    decodeError = error;
  }
  const wav = parseWav(await readBytes(blob));
  if (wav) return { durationMs: wav.durationMs, sampleRate: wav.sampleRate, channels: wav.channels };
  throw new Error(`浏览器无法识别这段音频（${decodeError instanceof Error ? decodeError.message : String(decodeError)}）`);
}

export interface RenderWavOptions {
  /** 输出采样率。缺省取各片段里的最高采样率，并限制在 16k–44.1k。 */
  sampleRate?: number;
  /** 片段之间插入的静音时长，毫秒。 */
  gapMs?: number;
}

/** 把若干音频首尾相接渲染成一条单声道 16 位 WAV；采样率不同的片段会被自动重采样。 */
export async function renderWav(blobs: Blob[], options: RenderWavOptions = {}): Promise<Blob> {
  if (!blobs.length) throw new Error('没有可处理的音频。');
  const buffers = await Promise.all(blobs.map(decodeAudio));
  const highest = Math.max(...buffers.map((buffer) => buffer.sampleRate));
  const sampleRate = options.sampleRate ?? Math.min(44100, Math.max(16000, highest));
  const gapFrames = Math.round(((options.gapMs ?? 300) / 1000) * sampleRate);
  const frames = buffers.map((buffer) => Math.ceil(buffer.duration * sampleRate));
  const totalFrames = frames.reduce((sum, count) => sum + count, 0) + gapFrames * (buffers.length - 1);

  const offline = new OfflineAudioContext(1, Math.max(totalFrames, 1), sampleRate);
  let cursor = 0;
  buffers.forEach((buffer, index) => {
    const source = offline.createBufferSource();
    source.buffer = buffer;
    source.connect(offline.destination);
    source.start(cursor / sampleRate);
    cursor += frames[index] + gapFrames;
  });

  const rendered = await offline.startRendering();
  return new Blob([encodeWavMono(rendered.getChannelData(0), sampleRate)], { type: 'audio/wav' });
}

/** 波形峰值，归一化到 0–1，供播放器画波形。 */
export function extractPeaks(buffer: AudioBuffer, buckets: number): number[] {
  const data = buffer.getChannelData(0);
  const bucketSize = Math.max(1, Math.floor(data.length / buckets));
  // 每个桶最多抽这么多采样点，长音频也不会卡顿
  const step = Math.max(1, Math.floor(bucketSize / 50));
  const peaks: number[] = [];
  for (let start = 0; start < data.length; start += bucketSize) {
    let peak = 0;
    const end = Math.min(start + bucketSize, data.length);
    for (let i = start; i < end; i += step) {
      const value = Math.abs(data[i]);
      if (value > peak) peak = value;
    }
    peaks.push(peak);
  }
  const max = Math.max(...peaks, 0.01);
  return peaks.map((peak) => peak / max);
}
