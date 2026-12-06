import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { usePlayer } from '../audio/player';
import { GlassToaster, createToaster } from './liquid-glass/glass-toast';

export interface ToastApi {
  info: (message: string) => void;
  success: (message: string) => void;
  error: (message: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const air1Toaster = createToaster();

export function ToastProvider({ children }: { children: ReactNode }) {
  // 底部播放器出现后，通知栈抬到它上方，避免遮挡音量与导出按钮
  const docked = usePlayer().currentId !== null;

  const api = useMemo<ToastApi>(
    () => ({
      info: (message) => {
        air1Toaster.info(message, { duration: 3500 });
      },
      success: (message) => {
        air1Toaster.success(message, { duration: 3500 });
      },
      error: (message) => {
        air1Toaster.error(message, { duration: 8000 });
      },
    }),
    [],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <GlassToaster
        toaster={air1Toaster}
        maxVisible={4}
        side="bottom"
        align="end"
        offset={docked ? 98 : 20}
        title="通知"
        labels={{ less: '收起', clear: '清空' }}
        aria-label="通知"
      />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast 必须在 <ToastProvider> 内使用');
  return context;
}
