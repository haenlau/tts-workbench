import type { ProviderId } from '../providers/types';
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
