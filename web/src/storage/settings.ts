import { useSyncExternalStore } from 'react';
import { DEFAULT_FISH_MODEL } from '../providers/presets';
import type { AudioFormat, Mp3Bitrate, ProviderId } from '../providers/types';

export interface Settings {
  /** 访问码。只存在这台浏览器的 localStorage 里，每次请求通过请求头带给 Worker 校验。 */
  accessCode: string;
  defaultProvider: ProviderId;
  defaultFormat: AudioFormat;
  mp3Bitrate: Mp3Bitrate;
  /** Fish 默认模型（model 头）。 */
  fishModel: string;
  autoSaveHistory: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  accessCode: '',
  defaultProvider: 'mimo',
  defaultFormat: 'mp3',
  mp3Bitrate: 128,
  fishModel: DEFAULT_FISH_MODEL,
  autoSaveHistory: true,
};

const KEY = 'tsw.settings';

/** 读取时逐字段校验类型与取值范围，坏掉或过期的配置不会进入运行时。 */
function sanitize(raw: unknown): Settings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const formats: AudioFormat[] = ['mp3', 'wav', 'opus', 'pcm'];
  const bitrates: Mp3Bitrate[] = [64, 128, 192];
  return {
    accessCode: typeof source.accessCode === 'string' ? source.accessCode : DEFAULT_SETTINGS.accessCode,
    defaultProvider: source.defaultProvider === 'fish' ? 'fish' : 'mimo',
    defaultFormat: formats.includes(source.defaultFormat as AudioFormat)
      ? (source.defaultFormat as AudioFormat)
      : DEFAULT_SETTINGS.defaultFormat,
    mp3Bitrate: bitrates.includes(source.mp3Bitrate as Mp3Bitrate)
      ? (source.mp3Bitrate as Mp3Bitrate)
      : DEFAULT_SETTINGS.mp3Bitrate,
    fishModel: typeof source.fishModel === 'string' && source.fishModel ? source.fishModel : DEFAULT_SETTINGS.fishModel,
    autoSaveHistory: typeof source.autoSaveHistory === 'boolean' ? source.autoSaveHistory : DEFAULT_SETTINGS.autoSaveHistory,
  };
}

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitize(JSON.parse(raw)) : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

let state: Settings = load();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 隐私模式等场景下写不进去：本次会话内仍然生效
  }
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY) return;
    state = load();
    emit();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener('storage', onStorage);
  };
}

function getSnapshot(): Settings {
  return state;
}

export function getSettings(): Settings {
  return state;
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function updateSettings(patch: Partial<Settings> | ((previous: Settings) => Partial<Settings>)): void {
  const changes = typeof patch === 'function' ? patch(state) : patch;
  state = sanitize({ ...state, ...changes });
  persist();
  emit();
}
