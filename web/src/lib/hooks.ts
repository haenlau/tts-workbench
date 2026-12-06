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

/** 主题只取 light / dark 两种，界面上分别叫「晴光」和「夜幕」。默认以亮色「晴光」作为液态玻璃主方向。 */
export type Theme = 'light' | 'dark';

/** 两种外观的名字和一句话说明。侧边栏的按钮（悬停提示）和设置页共用，名字只写在这一处。 */
export const THEME_META: Record<Theme, { label: string; hint: string }> = {
  light: { label: '晴光', hint: '日光液态玻璃与人文书卷排版' },
  dark: { label: '夜幕', hint: '暗透声学玻璃与精密控制室排版' },
};

/** 外观按钮的排列顺序：默认的亮色主方向排在前面。 */
export const THEME_ORDER: Array<Theme> = ['light', 'dark'];

/** 外观的图标：太阳是晴光，月亮是夜幕。 */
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
  // 只有明确选过「夜幕」才用暗色，其它情况（未选择、读不到）一律默认亮色「晴光」
  return stored === 'dark' ? 'dark' : 'light';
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
