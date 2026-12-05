import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

/** active 为 true 期间每 tick 毫秒更新一次已流逝时间，用于“已等待 N 秒”这类提示。 */
export function useElapsed(active: boolean, tick = 200): number {
  const [elapsed, setElapsed] = useState(0);
  const startedAt = useRef(0);

  useEffect(() => {
    if (!active) return;
    startedAt.current = performance.now();
    setElapsed(0);
    const timer = window.setInterval(() => {
      setElapsed(performance.now() - startedAt.current);
    }, tick);
    return () => window.clearInterval(timer);
  }, [active]);

  return active ? elapsed : 0;
}

/** 为 Blob 创建临时 URL，Blob 变化或组件卸载时自动释放。 */
export function useObjectUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);

  return url;
}

export interface AsyncTaskState<T> {
  status: 'idle' | 'running' | 'done' | 'error';
  data: T | null;
  error: unknown;
}

/** 一次性异步任务的通用状态壳：加载列表、提交表单等。 */
export function useAsyncTask<T>(): AsyncTaskState<T> & {
  run: (task: () => Promise<T>) => Promise<T | null>;
  reset: () => void;
} {
  const [state, setState] = useState<AsyncTaskState<T>>({ status: 'idle', data: null, error: null });

  const run = useCallback(async (task: () => Promise<T>): Promise<T | null> => {
    setState({ status: 'running', data: null, error: null });
    try {
      const data = await task();
      setState({ status: 'done', data, error: null });
      return data;
    } catch (error) {
      setState({ status: 'error', data: null, error });
      return null;
    }
  }, []);

  const reset = useCallback(() => {
    setState({ status: 'idle', data: null, error: null });
  }, []);

  return { ...state, run, reset };
}

/** 延迟跟随：输入框连续输入时，避免每敲一个字就发一次请求。 */
export function useDebouncedValue<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (callback) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', callback);
      return () => list.removeEventListener('change', callback);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** 主题只取 light / dark 两种；未手动选择时跟随系统。 */
export type Theme = 'light' | 'dark';

const THEME_KEY = 'tsw.theme';

function readStoredTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

export function useTheme(): Theme {
  const stored = useSyncExternalStore(
    (callback) => {
      window.addEventListener('storage', callback);
      return () => window.removeEventListener('storage', callback);
    },
    readStoredTheme,
    () => null,
  );
  const prefersDark = useMediaQuery('(prefers-color-scheme: dark)');
  if (stored === 'dark') return 'dark';
  if (stored === 'light') return 'light';
  return prefersDark ? 'dark' : 'light';
}

export function setTheme(theme: Theme): void {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // 隐私模式下写不进去，此时仅本次会话生效
  }
  document.documentElement.classList.toggle('dark', theme === 'dark');
  window.dispatchEvent(new Event('storage'));
}
