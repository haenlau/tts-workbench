const pad2 = (value: number): string => String(value).padStart(2, '0');

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const total = Math.round(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(seconds)}` : `${minutes}:${pad2(seconds)}`;
}

export function formatElapsed(ms: number): string {
  return `${(ms / 1000).toFixed(1)} 秒`;
}

/** 播放器用的等宽时间：00:04。 */
export function formatClock(ms: number): string {
  const total = Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0 ? `${hours}:${pad2(minutes)}:${pad2(seconds)}` : `${pad2(minutes)}:${pad2(seconds)}`;
}

/*
 * 朗读时长的粗略估算，只用于“约 12 秒”这样的提示：CJK 字符按每字 250ms，
 * 其它文字按每个字符 65ms（约 150 词/分钟）。引擎的实际输出会随语速和停顿变化。
 */
export function estimateSpeechMs(text: string): number {
  let cjk = 0;
  let other = 0;
  for (const char of text) {
    if (/\s/.test(char)) continue;
    if (/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/.test(char)) cjk += 1;
    else other += 1;
  }
  return cjk * 250 + other * 65;
}

export function formatEstimate(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000));
  if (total < 60) return `约 ${total} 秒`;
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return seconds ? `约 ${minutes} 分 ${pad2(seconds)} 秒` : `约 ${minutes} 分钟`;
}

export function formatDateTime(ts: number): string {
  const date = new Date(ts);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** 服务端的时间字符串（小数秒可能超过 3 位，部分浏览器解析不了）转时间戳；解析不了返回 null。 */
export function parseServerTime(value: string | null | undefined): number | null {
  if (!value) return null;
  const ts = Date.parse(value.replace(/(\.\d{3})\d+/, '$1'));
  return Number.isNaN(ts) ? null : ts;
}

/** 文件名用的时间戳：yyyyMMdd-HHmmss */
export function fileStamp(ts: number = Date.now()): string {
  const date = new Date(ts);
  return `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
}

export function truncate(text: string, max: number): string {
  const value = text.trim();
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 去掉文件名里不允许的字符；结果为空时用兜底名。 */
export function safeFileName(name: string, fallback = 'audio'): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '-';
  if (value >= 1e8) return `${(value / 1e8).toFixed(1)} 亿`;
  if (value >= 1e4) return `${(value / 1e4).toFixed(1)} 万`;
  return String(value);
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}
