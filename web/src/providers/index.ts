import type { ProviderId, ProviderAdapter, VoiceRef } from './types';
import { fishAdapter } from './fish';
import { mimoAdapter } from './mimo';

const registry: Record<ProviderId, ProviderAdapter> = {
  mimo: mimoAdapter,
  fish: fishAdapter,
};

export function getProvider(id: ProviderId): ProviderAdapter {
  return registry[id];
}

/** 这个音色能不能在该引擎上使用；不能时附带原因。 */
export function voiceCompatibility(
  voice: VoiceRef,
  provider: ProviderId,
): { ok: true } | { ok: false; reason: string } {
  if (voice.kind === 'preset' && provider !== 'mimo') {
    return { ok: false, reason: 'MiMo 预置音色只能在 MiMo 上使用' };
  }
  if (voice.kind === 'fish-model' && provider !== 'fish') {
    return { ok: false, reason: 'Fish 模型只能在 Fish 上使用' };
  }
  return { ok: true };
}
