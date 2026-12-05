import { useCallback, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { useEngineConfig } from '../api/config';
import { AudioPlayer } from './AudioPlayer';
import { ErrorBar } from './ErrorBar';
import { PROVIDER_LABELS, ProviderBadge } from './ProviderBadge';
import { Button, Input, Spinner } from './ui';
import { isAbortError } from '../lib/format';
import { getProvider, voiceCompatibility } from '../providers';
import { FISH_SAMPLE_TEXT } from '../providers/presets';
import type { ProviderId, VoiceRef } from '../providers/types';
import { useSettings } from '../storage/settings';

/**
 * “点一下试听”的通用状态：同一时刻只加载一条，后点的会取消先点的；
 * 加载结果留在内存里，切换卡片时不必重新请求。
 */
export function useSamplePlayer<K extends string>() {
  const [loadingKey, setLoadingKey] = useState<K | null>(null);
  const [current, setCurrent] = useState<{ key: K; src: Blob | string } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const abortRef = useRef<AbortController | null>(null);

  const show = useCallback((key: K, src: Blob | string) => {
    setCurrent({ key, src });
  }, []);

  const load = useCallback(async (key: K, loader: (signal: AbortSignal) => Promise<Blob>) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoadingKey(key);
    setError(null);
    try {
      const blob = await loader(controller.signal);
      controller.signal.throwIfAborted();
      setCurrent({ key, src: blob });
    } catch (err) {
      if (!isAbortError(err)) setError(err);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoadingKey(null);
      }
    }
  }, []);

  return { loadingKey, current, error, load, show };
}

/**
 * 用一段试听文本检验某个音色在两家引擎上的实际效果。
 * 克隆样本和设计音色第一次在 Fish 上使用时会先自动建模，所以 Fish 那边可能要多等几秒。
 */
export function Audition({ voice }: { voice: VoiceRef }) {
  const settings = useSettings();
  const config = useEngineConfig().config;
  const [text, setText] = useState(FISH_SAMPLE_TEXT);
  const [busyProvider, setBusyProvider] = useState<ProviderId | null>(null);
  const [result, setResult] = useState<{ provider: ProviderId; blob: Blob } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const abortRef = useRef<AbortController | null>(null);

  const play = async (provider: ProviderId) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyProvider(provider);
    setError(null);
    try {
      const outcome = await getProvider(provider).synthesize(voice, text.trim() || FISH_SAMPLE_TEXT, {
        format: 'mp3',
        fishModel: settings.fishModel,
        signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      setResult({ provider, blob: outcome.audio });
    } catch (err) {
      if (!isAbortError(err)) setError(err);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusyProvider(null);
      }
    }
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {(['mimo', 'fish'] as const).map((provider) => {
          const compatibility = voiceCompatibility(voice, provider);
          const configured = Boolean(config?.providers?.[provider]?.configured);
          return (
            <Button
              key={provider}
              size="sm"
              variant={result?.provider === provider ? 'primary' : 'secondary'}
              icon={busyProvider === provider ? undefined : <Play className="size-3.5" aria-hidden />}
              loading={busyProvider === provider}
              disabled={!compatibility.ok || !configured || (busyProvider !== null && busyProvider !== provider)}
              title={!compatibility.ok ? compatibility.reason : !configured ? `${PROVIDER_LABELS[provider]} 尚未配置密钥` : undefined}
              onClick={() => void play(provider)}
            >
              用 {provider === 'mimo' ? 'MiMo' : 'Fish'} 试听
            </Button>
          );
        })}
        {busyProvider && (
          <span className="inline-flex items-center gap-1.5 text-xs text-faint">
            <Spinner />
            {busyProvider === 'fish' && voice.kind !== 'fish-model' && !voice.fishModelId
              ? '首次使用会先自动创建 Fish 模型，请稍候…'
              : '正在合成…'}
          </span>
        )}
      </div>

      <Input value={text} onChange={(event) => setText(event.target.value)} placeholder="试听文本" aria-label="试听文本" />

      {!busyProvider && error !== null && <ErrorBar error={error} />}

      {!busyProvider && result && (
        <div>
          <p className="mb-1.5 flex items-center gap-1.5 text-xs text-faint">
            <ProviderBadge provider={result.provider} />
            的合成效果
          </p>
          <AudioPlayer src={result.blob} />
        </div>
      )}
    </div>
  );
}
