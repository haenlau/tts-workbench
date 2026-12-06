import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '../lib/cn';
import {
  GlassDialog,
  GlassDialogContent,
  GlassDialogDescription,
  GlassDialogTitle,
} from './liquid-glass/glass-dialog';
import { Button } from './ui';

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  return (
    <GlassDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <GlassDialogContent
        dim={0.38}
        tint={0.68}
        blur={10.25}
        className={cn(
          'flex max-h-[88dvh] flex-col gap-0! rounded-[30px]! p-0! text-ink',
          wide ? 'w-[min(42rem,calc(100%-1.5rem))]!' : 'w-[min(28rem,calc(100%-1.5rem))]!',
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0">
            <GlassDialogTitle className="type-section-title text-[18px] text-ink">{title}</GlassDialogTitle>
            {description && (
              <GlassDialogDescription className="mt-1 text-sm leading-relaxed text-muted opacity-100">
                {description}
              </GlassDialogDescription>
            )}
          </div>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-faint transition-colors hover:bg-surface-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {children && <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>}
        {footer && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-line px-6 py-3.5">
            {footer}
          </div>
        )}
      </GlassDialogContent>
    </GlassDialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = '确定',
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={message}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            取消
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
