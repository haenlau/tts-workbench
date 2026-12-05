import { useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useEngineConfig } from '../api/config';
import { analyzeBlob } from '../audio/decode';
import { audioFilename } from '../audio/download';
import { playTrack, togglePlay, usePlayer, type Playable } from '../audio/player';
import { isAbortError } from '../lib/format';
import { getProvider } from '../providers';
import { FISH_SAMPLE_TEXT, PROVIDER_NAMES } from '../providers/presets';
import type { ProviderId, VoiceRef } from '../providers/types';
import { useSettings } from '../storage/settings';
import { ErrorBar } from './ErrorBar';
import { Button, Input, Spinner } from './ui';

const auditionTrackId = (provider: ProviderId, voice: VoiceRef): string => `audition:${provider}:${voice.id}`;

/**
 * 用一段试听文本检验某个音色在两家引擎上的实际效果。
 * 克隆样本和设计音色第一次在 Fish 上使用时会先自动建模，所以 Fish 那边可能要多等几秒。
 */
export function Audition({ voice }: { voice: VoiceRef }) {
  const settings = useSettings();
  const config = useEngineConfig().config;
  const { currentId, playing } = usePlayer();
  const [text, setText] = useState(FISH_SAMPLE_TEXT);
  const [busyProvider, setBusyProvider] = useState<ProviderId | null>(null);
  const [failure, setFailure] = useState<{ provider: ProviderId; cause: unknown } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const play = async (provider: ProviderId) => {
    // 这一段试听已经在播放器里：只在播放 / 暂停之间切换，不重新合成
    if (currentId === auditionTrackId(provider, voice)) {
      togglePlay();
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusyProvider(provider);
    setFailure(null);
    try {
      const outcome = await getProvider(provider).synthesize(voice, text.trim() || FISH_SAMPLE_TEXT, {
        format: 'mp3',
        fishModel: settings.fishModel,
        signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      const analysis = await analyzeBlob(outcome.audio);
      const track: Playable = {
        id: auditionTrackId(provider, voice),
        title: voice.name,
        subtitle: `${PROVIDER_NAMES[provider]} · 克隆效果试听`,
        provider,
        blob: outcome.audio,
        format: outcome.format,
        filename: audioFilename(voice.name, outcome.format, outcome.mime),
        durationMs: analysis?.durationMs,
        peaks: analysis?.peaks,
      };
      controller.signal.throwIfAborted();
      playTrack(track);
    } catch (err) {
      if (!isAbortError(err)) setFailure({ provider, cause: err });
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
          const label = provider === 'mimo' ? 'MiMo' : 'Fish';
          const configured = Boolean(config?.providers?.[provider]?.configured);
          const active = currentId === auditionTrackId(provider, voice);
          return (
            <Button
              key={provider}
              size="sm"
              variant={active ? 'primary' : 'secondary'}
              icon={
                active && playing ? (
                  <Pause className="size-3.5 fill-current" aria-hidden />
                ) : (
                  <Play className="size-3.5" aria-hidden />
                )
              }
              loading={busyProvider === provider}
              disabled={!configured || (busyProvider !== null && busyProvider !== provider)}
              title={!configured ? `${PROVIDER_NAMES[provider]} 尚未配置密钥` : undefined}
              onClick={() => void play(provider)}
            >
              {active && playing ? `暂停 ${label} 试听` : `用 ${label} 试听`}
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

      {busyProvider === null && failure && (
        <ErrorBar error={failure.cause} onRetry={() => void play(failure.provider)} />
      )}
    </div>
  );
}
