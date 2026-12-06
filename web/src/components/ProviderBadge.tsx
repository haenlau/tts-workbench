import type { ReactNode } from 'react';
import { PROVIDER_NAMES } from '../providers/presets';
import type { ProviderId } from '../providers/types';
import { cn } from '../lib/cn';
import { Badge } from './ui';

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  mimo: '小米 MiMo',
  fish: 'Fish Audio',
};

export function ProviderBadge({ provider, className }: { provider: ProviderId; className?: string }) {
  return (
    <Badge tone={provider} className={className}>
      {provider === 'mimo' ? 'MiMo' : 'Fish'}
    </Badge>
  );
}

/**
 * 引擎识别点，不带颜色，靠形状分：Fish 是实心墨点，MiMo 是空心墨圈。只做小圆点，不大面积铺色。
 * 标签（ProviderBadge）同理，取色在 components/ui.tsx 的 PROVIDER_BADGE_CLASS。
 */
export function ProviderDot({ provider, className }: { provider: ProviderId; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'inline-block size-2 shrink-0 rounded-full',
        provider === 'mimo' ? 'border-[1.5px] border-mimo bg-transparent' : 'bg-fish',
        className,
      )}
    />
  );
}

/** “● MiMo · 冰糖”这样的一小段来源说明。 */
export function ProviderLabel({
  provider,
  children,
  className,
}: {
  provider: ProviderId;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-xs', className)}>
      <ProviderDot provider={provider} />
      <span className="truncate text-ink">{PROVIDER_NAMES[provider]}</span>
      {children && <span className="truncate text-muted">{children}</span>}
    </span>
  );
}
