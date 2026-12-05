import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { usePlayer } from '../audio/player';
import { cn } from '../lib/cn';

type ToastTone = 'info' | 'success' | 'error';

interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

export interface ToastApi {
  info: (message: string) => void;
  success: (message: string) => void;
  error: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const TOAST_ICONS = {
  info: { icon: Info, color: 'text-fish' },
  success: { icon: CircleCheck, color: 'text-success' },
  error: { icon: CircleAlert, color: 'text-danger' },
} as const;

/** 错误停留久一些，留出阅读时间 */
const TOAST_DURATION: Record<ToastTone, number> = { info: 3500, success: 3500, error: 8000 };

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  // 底部播放器出现后，提示要抬到它上面，否则会盖住音量和导出
  const docked = usePlayer().currentId !== null;

  const dismiss = useCallback((id: number) => {
    setItems((previous) => previous.filter((item) => item.id !== id));
  }, []);

  const show = useCallback(
    (tone: ToastTone, message: string) => {
      const id = nextId.current++;
      // 最多同时显示 4 条，新的挤掉最旧的
      setItems((previous) => [...previous.slice(-3), { id, tone, message }]);
      window.setTimeout(() => dismiss(id), TOAST_DURATION[tone]);
    },
    [dismiss],
  );

  const api = useMemo<ToastApi>(
    () => ({
      info: (message) => show('info', message),
      success: (message) => show('success', message),
      error: (message) => show('error', message),
    }),
    [show],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        className={cn(
          'pointer-events-none fixed right-4 z-[60] flex w-full max-w-sm flex-col gap-2',
          docked ? 'bottom-[88px]' : 'bottom-4',
        )}
        aria-live="polite"
      >
        {items.map((item) => {
          const { icon: Icon, color } = TOAST_ICONS[item.tone];
          return (
            <div
              key={item.id}
              className={cn(
                'pointer-events-auto flex animate-toast-in items-start gap-2.5 rounded-xl border border-line bg-surface px-3.5 py-3 shadow-lg',
              )}
            >
              <Icon className={cn('mt-0.5 size-4 shrink-0', color)} aria-hidden />
              <p className="min-w-0 flex-1 text-sm leading-relaxed break-words text-ink">{item.message}</p>
              <button
                type="button"
                aria-label="关闭"
                onClick={() => dismiss(item.id)}
                className="shrink-0 rounded-md p-0.5 text-faint hover:bg-surface-2 hover:text-ink"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast 必须在 <ToastProvider> 内使用');
  return context;
}
