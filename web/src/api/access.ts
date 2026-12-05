import { useSyncExternalStore } from 'react';

/** unknown = 尚未校验；ok = 已通过；invalid = 缺少访问码或访问码错误。 */
export type AccessState = 'unknown' | 'ok' | 'invalid';

export interface AccessStatus {
  state: AccessState;
  /** 校验过程本身出错时的原因（网络错误等），与“访问码不正确”区分开。 */
  error: string | null;
}

let status: AccessStatus = { state: 'unknown', error: null };
const listeners = new Set<() => void>();

export function getAccessStatus(): AccessStatus {
  return status;
}

export function setAccessState(state: AccessState, error: string | null = null): void {
  if (status.state === state && status.error === error) return;
  status = { state, error };
  for (const listener of listeners) listener();
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function useAccessStatus(): AccessStatus {
  return useSyncExternalStore(subscribe, getAccessStatus, getAccessStatus);
}
