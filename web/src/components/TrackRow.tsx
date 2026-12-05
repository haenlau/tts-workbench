import type { ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import { playTrack, togglePlay, usePlayer, useTrackInfo, type Playable } from '../audio/player';
import { cn } from '../lib/cn';
import { formatDuration } from '../lib/format';
import { Waveform } from './Waveform';

/** “播放键 + 波形 + 时长”的一行。点播放键在全局播放器里放这一段音频。 */
export function TrackRow({
  track,
  className,
  extra,
}: {
  track: Playable;
  className?: string;
  extra?: ReactNode;
}) {
  const { currentId, playing } = usePlayer();
  const info = useTrackInfo(track);
  const isPlaying = currentId === track.id && playing;

  return (
    <div className={cn('flex items-center gap-3 rounded-xl border border-line bg-surface-2 px-3 py-2', className)}>
      <button
        type="button"
        // 已经是当前曲目时交给播放器在播放 / 暂停之间切换，暂停后接着从原位置放
        onClick={() => (currentId === track.id ? togglePlay() : playTrack(track))}
        aria-label={isPlaying ? '暂停' : '播放'}
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-cta text-on-cta transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
      >
        {isPlaying ? (
          <Pause className="size-3.5 fill-current" aria-hidden />
        ) : (
          <Play className="ml-0.5 size-3.5 fill-current" aria-hidden />
        )}
      </button>
      <div className="hidden min-w-0 flex-1 sm:block">
        <Waveform track={track} bars={56} />
      </div>
      <span className="shrink-0 text-xs tabular-nums text-muted">{formatDuration(info.durationMs)}</span>
      {extra}
    </div>
  );
}
