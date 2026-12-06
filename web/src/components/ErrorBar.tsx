import { useState } from 'react';
import { ChevronDown, CircleAlert, RotateCcw } from 'lucide-react';
import { describeError } from '../lib/errors';
import { cn } from '../lib/cn';
import { Button } from './ui';

/**
 * 错误展示条：引擎返回的状态码与原话原样显示，再补一句处理建议；
 * 需要排查时可以展开原始响应体。
 * retryLabel 用来说清楚“重试”到底重试什么：例如创作台里按钮用的是此刻面板上的内容，叫“重新生成”更准确。
 */
export function ErrorBar({
  error,
  onRetry,
  retryLabel = '重试',
  className,
}: {
  error: unknown;
  onRetry?: () => void;
  retryLabel?: string;
  className?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const view = describeError(error);

  return (
    <div role="alert" className={cn('rounded-xl border border-danger/30 bg-danger-soft p-3.5', className)}>
      <div className="flex items-start gap-2.5">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
        <div className="min-w-0 flex-1 space-y-1.5">
          <p className="text-sm font-medium text-ink">{view.title}</p>
          <p className="text-sm leading-relaxed break-words text-ink">{view.detail}</p>
          {view.hint && <p className="text-xs leading-relaxed text-muted">{view.hint}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {onRetry && (
              <Button size="sm" icon={<RotateCcw className="size-3.5" aria-hidden />} onClick={onRetry}>
                {retryLabel}
              </Button>
            )}
            {view.raw && (
              <button
                type="button"
                onClick={() => setExpanded((value) => !value)}
                className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
              >
                <ChevronDown
                  className={cn('size-3.5 transition-transform', expanded && 'rotate-180')}
                  aria-hidden
                />
                查看原始响应
              </button>
            )}
          </div>
          {expanded && view.raw && (
            <pre className="max-h-48 overflow-auto rounded-lg bg-surface p-2.5 text-xs whitespace-pre-wrap break-all text-muted">
              {view.raw}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
