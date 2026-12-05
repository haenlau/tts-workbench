import { toBlob } from '../lib/bytes';
import { fileStamp, safeFileName } from '../lib/format';
import type { AudioFormat } from '../providers/types';
import { extensionFor, mimeFor } from './wav';

export interface AudioFile {
  blob: Blob;
  format: AudioFormat;
  mime: string;
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // 立刻回收会让部分浏览器拿不到文件，延迟释放
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** 形如 `冰糖_20261205-143012.mp3`。 */
export function audioFilename(voiceName: string, format: AudioFormat, mime: string, ts: number = Date.now()): string {
  return `${safeFileName(voiceName)}_${fileStamp(ts)}.${extensionFor(format, mime)}`;
}

/** 历史记录里的音频重新下载时使用的文件名，按当时的音色和生成时间命名。 */
export function historyAudioFilename(entry: {
  voiceName: string;
  createdAt: number;
  format: AudioFormat;
  mime: string;
}): string {
  return audioFilename(entry.voiceName, entry.format, entry.mime, entry.createdAt);
}

/** 把引擎返回的原始字节整理成带正确 MIME 的音频文件。 */
export function toAudioFile(bytes: Uint8Array, format: AudioFormat): AudioFile {
  const mime = mimeFor(format, bytes);
  return { blob: toBlob([bytes], mime), format, mime };
}
