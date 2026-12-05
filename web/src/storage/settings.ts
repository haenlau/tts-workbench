import { useSyncExternalStore } from 'react';
import { DEFAULT_FISH_MODEL } from '../providers/presets';
import type { AudioFormat, Mp3Bitrate, ProviderId, VoiceKind } from '../providers/types';

/** 某个引擎上次用的音色。只存能序列化的三个字段，Fish 模型 ID 到时候再按音色去查。 */
export interface VoiceSnapshot {
  kind: VoiceKind;
  id: string;
  name: string;
}

export interface Settings {
  /** 访问码。只存在这台浏览器的 localStorage 里，每次请求通过请求头带给 Worker 校验。 */
  accessCode: string;
  /** 新打开创作台时用的引擎。 */
  defaultProvider: ProviderId;
  defaultFormat: AudioFormat;
  mp3Bitrate: Mp3Bitrate;
  /** Fish 默认模型（model 头）。 */
  fishModel: string;
  autoSaveHistory: boolean;
  /** 每个引擎各自记住上次用的音色，打开创作台时恢复。 */
  lastVoices: Record<ProviderId, VoiceSnapshot | null>;
}

export const DEFAULT_SETTINGS: Settings = {
  accessCode: '',
  // Fish 优先：默认引擎是它，界面里凡是引擎并排出现的地方也都把它放在前面
  defaultProvider: 'fish',
  defaultFormat: 'mp3',
  mp3Bitrate: 128,
  fishModel: DEFAULT_FISH_MODEL,
  autoSaveHistory: true,
  lastVoices: { mimo: null, fish: null },
};

/**
 * 设置的版本号，和设置一起存进 localStorage。
 * 2：默认引擎从 MiMo 改成 Fish，并开始记住各引擎上次用的音色。
 */
const SCHEMA_VERSION = 2;

const KEY = 'tsw.settings';

const VOICE_KINDS: VoiceKind[] = ['preset', 'sample', 'design', 'fish-model'];

function snapshotOf(value: unknown): VoiceSnapshot | null {
  if (!value || typeof value !== 'object') return null;
  const source = value as Record<string, unknown>;
  if (!VOICE_KINDS.includes(source.kind as VoiceKind)) return null;
  if (typeof source.id !== 'string' || !source.id || typeof source.name !== 'string') return null;
  return { kind: source.kind as VoiceKind, id: source.id, name: source.name };
}

function lastVoicesOf(value: unknown): Settings['lastVoices'] {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return { mimo: snapshotOf(source.mimo), fish: snapshotOf(source.fish) };
}

/** 读取时逐字段校验类型与取值范围，坏掉或过期的配置不会进入运行时。 */
function sanitize(raw: unknown): Settings {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const formats: AudioFormat[] = ['mp3', 'wav', 'opus', 'pcm'];
  const bitrates: Mp3Bitrate[] = [64, 128, 192];
  // 第 1 版的设置只要改过任何一项，就会把当时的默认引擎 MiMo 一并存下来，分不出是不是用户自己选的。
  // 所以从旧版升上来时一律回到新的默认引擎；确实想用 MiMo 的，到设置页重新选一次。
  const upgraded = typeof source.v === 'number' && source.v >= SCHEMA_VERSION;
  return {
    accessCode: typeof source.accessCode === 'string' ? source.accessCode : DEFAULT_SETTINGS.accessCode,
    defaultProvider: upgraded && source.defaultProvider === 'mimo' ? 'mimo' : DEFAULT_SETTINGS.defaultProvider,
    defaultFormat: formats.includes(source.defaultFormat as AudioFormat)
      ? (source.defaultFormat as AudioFormat)
      : DEFAULT_SETTINGS.defaultFormat,
    mp3Bitrate: bitrates.includes(source.mp3Bitrate as Mp3Bitrate)
      ? (source.mp3Bitrate as Mp3Bitrate)
      : DEFAULT_SETTINGS.mp3Bitrate,
    fishModel: typeof source.fishModel === 'string' && source.fishModel ? source.fishModel : DEFAULT_SETTINGS.fishModel,
    autoSaveHistory: typeof source.autoSaveHistory === 'boolean' ? source.autoSaveHistory : DEFAULT_SETTINGS.autoSaveHistory,
    lastVoices: lastVoicesOf(source.lastVoices),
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
    localStorage.setItem(KEY, JSON.stringify({ ...state, v: SCHEMA_VERSION }));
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
  state = sanitize({ ...state, ...changes, v: SCHEMA_VERSION });
  persist();
  emit();
}
