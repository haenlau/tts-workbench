import type { AudioFormat } from '../providers/types';

export type AudioFamily = 'wav' | 'mp3' | 'ogg' | 'flac' | 'mp4' | 'adts' | 'webm' | 'unknown';

export interface WavInfo {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataBytes: number;
  durationMs: number;
}

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let result = '';
  for (let i = start; i < end && i < bytes.length; i++) result += String.fromCharCode(bytes[i]);
  return result;
}

/** 解析 WAV 头。不是 WAV（或没有 data 块）时返回 null。 */
export function parseWav(bytes: Uint8Array): WavInfo | null {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 12) !== 'WAVE') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  let format: { sampleRate: number; channels: number; bitsPerSample: number } | null = null;
  let dataOffset = 0;
  let dataBytes = 0;
  let offset = 12;
  // RIFF 由一个个“4 字节 ID + 4 字节长度 + 内容”的块组成，内容长度为奇数时补一个字节
  while (offset + 8 <= bytes.length) {
    const id = ascii(bytes, offset, offset + 4);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ' && body + 16 <= bytes.length) {
      format = {
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        bitsPerSample: view.getUint16(body + 14, true),
      };
    } else if (id === 'data') {
      dataOffset = body;
      // 流式生成的 WAV 头里长度可能是占位值，以实际字节数为准
      dataBytes = Math.min(size, bytes.length - body);
    }
    offset = body + size + (size % 2);
  }
  if (!format || dataBytes <= 0) return null;

  const bytesPerSecond = format.sampleRate * format.channels * (format.bitsPerSample / 8);
  return {
    ...format,
    dataOffset,
    dataBytes,
    durationMs: bytesPerSecond > 0 ? Math.round((dataBytes / bytesPerSecond) * 1000) : 0,
  };
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/** 单声道 16 位小端 PCM 的 WAV。 */
export function encodeWavMono(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // 单声道
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);
  for (let i = 0, offset = 44; i < samples.length; i++, offset += 2) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }
  return buffer;
}

/** 按文件头判断音频属于哪一类容器，不依赖文件名和 Content-Type。 */
export function sniffAudio(bytes: Uint8Array): AudioFamily {
  if (bytes.length >= 12) {
    const head = ascii(bytes, 0, 4);
    if (head === 'RIFF' || head === 'RF64') return 'wav';
    if (head === 'OggS') return 'ogg';
    if (head === 'fLaC') return 'flac';
    if (ascii(bytes, 4, 8) === 'ftyp') return 'mp4';
  }
  if (ascii(bytes, 0, 3) === 'ID3') return 'mp3';
  if (bytes.length >= 4) {
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'webm';
    // MPEG 音频帧同步字：前 11 位全 1。第 2 字节的 bit2–1 是层号，01 = Layer III
    if (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
      if (((bytes[1] >> 1) & 0x03) === 1) return 'mp3';
      return 'adts';
    }
  }
  return 'unknown';
}

/** 根据请求的格式和实际字节推断 MIME。opus 不带容器信息，只能看文件头。 */
export function mimeFor(format: AudioFormat, bytes?: Uint8Array): string {
  if (format === 'mp3') return 'audio/mpeg';
  if (format === 'wav') return 'audio/wav';
  if (format === 'pcm') return 'application/octet-stream';
  const family = bytes ? sniffAudio(bytes) : 'unknown';
  if (family === 'ogg') return 'audio/ogg; codecs=opus';
  if (family === 'webm' || family === 'mp4') return 'audio/webm; codecs=opus';
  return 'audio/opus';
}

export function extensionFor(format: AudioFormat, mime: string): string {
  if (format !== 'opus') return format;
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('webm')) return 'webm';
  return 'opus';
}
