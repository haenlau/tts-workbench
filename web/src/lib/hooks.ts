import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Moon, Sun, type LucideIcon } from 'lucide-react';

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
  // 每次 run 递增；期间又发起了新的一次时，旧结果不再写回（例如搜索词连续变化，先发的请求后到）
  const seqRef = useRef(0);

  const run = useCallback(async (task: () => Promise<T>): Promise<T | null> => {
    seqRef.current += 1;
    const seq = seqRef.current;
    setState({ status: 'running', data: null, error: null });
    try {
      const data = await task();
      if (seq !== seqRef.current) return null;
      setState({ status: 'done', data, error: null });
      return data;
    } catch (error) {
      if (seq !== seqRef.current) return null;
      setState({ status: 'error', data: null, error });
      return null;
    }
  }, []);

  const reset = useCallback(() => {
    seqRef.current += 1;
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

/** 打开的浮层：点到外面或按 Esc 时收起。onDismiss 需要是稳定引用。 */
export function useDismiss(open: boolean, ref: RefObject<HTMLElement | null>, onDismiss: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && ref.current?.contains(event.target)) return;
      onDismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, ref, onDismiss]);
}

/** 主题只取 light / dark 两种，界面上分别叫「纸张」和「墨水」。没有手动选择时默认墨水。 */
export type Theme = 'light' | 'dark';

/** 两种外观的名字和一句话说明。侧边栏的按钮（悬停提示）和设置页共用，名字只写在这一处。 */
export const THEME_META: Record<Theme, { label: string; hint: string }> = {
  light: { label: '纸张', hint: '米白纸面配墨色文字' },
  dark: { label: '墨水', hint: '墨黑底配纸色文字' },
};

/** 外观按钮的排列顺序：默认的那个排在前面。 */
export const THEME_ORDER: Array<Theme> = ['dark', 'light'];

/** 外观的图标：月亮是墨水，太阳是纸张。图标有单独出现的时候（侧边栏的开关只有一个图标），所以用一眼能认的月亮 / 太阳，不按字面画成墨滴和纸页。 */
export const THEME_ICONS: Record<Theme, LucideIcon> = { light: Sun, dark: Moon };

const THEME_KEY = 'tsw.theme';

function readStoredTheme(): string | null {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function subscribeTheme(callback: () => void): () => void {
  window.addEventListener('storage', callback);
  return () => window.removeEventListener('storage', callback);
}

export function useTheme(): Theme {
  const stored = useSyncExternalStore(subscribeTheme, readStoredTheme, () => null);
  // 只有明确选过「纸张」才用纸张，其它情况（未选择、读不到）一律墨水
  return stored === 'light' ? 'light' : 'dark';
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
