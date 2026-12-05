import { useCallback, useRef, useState } from 'react';
import { analyzeBlob } from '../audio/decode';
import { audioFilename } from '../audio/download';
import { pause, playTrack, togglePlay, usePlayer, type Playable } from '../audio/player';
import { isAbortError, safeFileName } from '../lib/format';
import { sniffAudio } from '../audio/wav';
import { getProvider } from '../providers';
import { FISH_SAMPLE_TEXT, MIMO_PRESETS, PROVIDER_NAMES, mimoSampleSentence } from '../providers/presets';
import { ProviderError, type ProviderId, type VoiceRef } from '../providers/types';
import { useSettings } from '../storage/settings';
import { getVoiceAudio } from '../storage/voices';

/** 同一个音色的试听在播放器里始终是同一轨，反复试听不会把队列塞满。 */
export const previewTrackId = (voice: VoiceRef): string => `voice:${voice.kind}:${voice.id}`;

// 每个音色最近一次试听的结果。示例文本是固定的，再点一次直接重放，不用再等合成、也不再扣额度。
// Fish 模型的试听跟所选模型有关，所以模型变了就重新合成。
const lastPreviews = new Map<string, Playable>();

/**
 * “试听一个音色”。克隆和设计音色直接放它们的样本；
 * MiMo 预置音色和 Fish 模型没有现成样本，要用一句示例文本实时合成（消耗合成额度）。
 * 结果交给全局播放器，所以任何页面都能用。
 */
export function useVoicePreview() {
  const settings = useSettings();
  const { currentId, playing } = usePlayer();
  const [loadingId, setLoadingId] = useState<string | null>(null);
  // 报错要记住是哪个音色的：换了一个音色以后，不能还挂着上一个的报错
  const [failure, setFailure] = useState<{ id: string; error: unknown } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const toggle = useCallback(
    async (voice: VoiceRef) => {
      const id = previewTrackId(voice);
      // 已经是播放器里的当前曲目：只在播放 / 暂停之间切换，不重新合成
      if (currentId === id) {
        togglePlay();
        return;
      }
      const cacheKey = voice.kind === 'fish-model' ? `${id}|${settings.fishModel}` : id;
      const cached = lastPreviews.get(cacheKey);
      if (cached) {
        playTrack(cached);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoadingId(id);
      setFailure(null);
      try {
        let track: Playable;
        if (voice.kind === 'sample' || voice.kind === 'design') {
          const blob = await getVoiceAudio(voice.id);
          if (!blob) throw new ProviderError('找不到这个音色的样本音频，它可能已经被删除。', 'SAMPLE_MISSING');
          const family = sniffAudio(new Uint8Array(await blob.arrayBuffer()));
          const analysis = await analyzeBlob(blob);
          track = {
            id,
            title: voice.name,
            subtitle: '音色样本',
            blob,
            format: family === 'mp3' ? 'mp3' : 'wav',
            filename: `${safeFileName(voice.name)}.${family === 'mp3' ? 'mp3' : 'wav'}`,
            durationMs: analysis?.durationMs,
            peaks: analysis?.peaks,
          };
        } else {
          const provider: ProviderId = voice.kind === 'preset' ? 'mimo' : 'fish';
          const preset = MIMO_PRESETS.find((item) => item.id === voice.id);
          const sample = provider === 'mimo' && preset ? mimoSampleSentence(preset) : FISH_SAMPLE_TEXT;
          const outcome = await getProvider(provider).synthesize(voice, sample, {
            format: 'mp3',
            fishModel: settings.fishModel,
            signal: controller.signal,
          });
          controller.signal.throwIfAborted();
          const analysis = await analyzeBlob(outcome.audio);
          track = {
            id,
            title: voice.name,
            subtitle: `${PROVIDER_NAMES[provider]} · 试听`,
            provider,
            blob: outcome.audio,
            format: outcome.format,
            filename: audioFilename(voice.name, outcome.format, outcome.mime),
            durationMs: analysis?.durationMs,
            peaks: analysis?.peaks,
          };
        }
        controller.signal.throwIfAborted();
        lastPreviews.set(cacheKey, track);
        playTrack(track);
      } catch (err) {
        if (!isAbortError(err)) setFailure({ id, error: err });
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
          setLoadingId(null);
        }
      }
    },
    [currentId, settings.fishModel],
  );

  return {
    /** 正在合成试听的音色 ID（previewTrackId）。 */
    loadingId,
    /** 最近一次试听失败的原因。 */
    error: failure?.error ?? null,
    /** 这次失败属于哪个音色（previewTrackId）；没有失败时为 null。 */
    errorId: failure?.id ?? null,
    /** 开始试听；如果播放器里正是这个音色，则在播放 / 暂停之间切换。 */
    toggle,
    pause,
    /** 正在发声的那一轨；不是本音色时为 null。 */
    playingId: playing ? currentId : null,
  };
}
