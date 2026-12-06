import { useSyncExternalStore } from 'react';
import { ACCESS_CODE_HEADER, type ApiConfig } from '../../../shared/api/contract';

export type { ApiConfig };

export interface EngineConfigState {
  config: ApiConfig | null;
  error: string | null;
  loading: boolean;
}

let state: EngineConfigState = { config: null, error: null, loading: false };
const listeners = new Set<() => void>();
let inflight: Promise<ApiConfig> | null = null;

function set(patch: Partial<EngineConfigState>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

/** 拉取 /api/config：哪些引擎配好了密钥、是否需要访问码。该端点本身不需要访问码。 */
export function loadEngineConfig(): Promise<ApiConfig> {
  if (inflight) return inflight;
  set({ loading: true, error: null });
  inflight = (async () => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch('/api/config', { signal: controller.signal, cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
      const config = (await response.json()) as ApiConfig;
      set({ config, loading: false });
      return config;
    } catch (error) {
      const message = error instanceof DOMException && error.name === 'AbortError' ? '请求超时' : String(error);
      set({ loading: false, error: message });
      throw error;
    } finally {
      window.clearTimeout(timer);
      inflight = null;
    }
  })();
  return inflight;
}

/** 校验访问码。401 / 403 是“不通过”的正常结果，返回 false；其它失败（网络、5xx）才抛错。 */
export async function verifyAccess(code: string): Promise<boolean> {
  const response = await fetch('/api/access', {
    headers: { [ACCESS_CODE_HEADER]: code },
    cache: 'no-store',
  });
  if (response.ok) return true;
  if (response.status === 401 || response.status === 403) return false;
  throw new Error(`HTTP ${response.status} ${response.statusText}`.trim());
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function getSnapshot(): EngineConfigState {
  return state;
}

/** 不通过 Hook 读取当前的引擎配置（给模块级的创作台状态用）。 */
export function getEngineConfig(): EngineConfigState {
  return state;
}

export function useEngineConfig(): EngineConfigState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
