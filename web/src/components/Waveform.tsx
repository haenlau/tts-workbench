import { useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { resamplePeaks } from '../audio/decode';
import { seekTo, usePlayer, usePlayerClock, useTrackInfo, type Playable } from '../audio/player';
import { cn } from '../lib/cn';
import { clamp } from '../lib/format';

/**
 * 没有波形数据时（远程示例音频、浏览器解不了的格式）用的静态起伏：
 * 看起来像波形，但不代表真实内容，所以刻意做得比较平。
 */
const PLACEHOLDER = Array.from(
  { length: 160 },
  (_, index) => 0.2 + 0.6 * Math.abs(Math.sin(index * 0.9) * Math.sin(index * 0.23 + 1)),
);

function WaveBars({ peaks, progress }: { peaks: number[]; progress: number }) {
  return (
    <>
      {peaks.map((peak, index) => (
        <div
          key={index}
          className={cn(
            'min-w-px flex-1 rounded-full transition-colors',
            (index + 0.5) / peaks.length <= progress ? 'bg-accent' : 'bg-wave-idle',
          )}
          style={{ height: `${Math.max(8, peak * 100)}%` }}
        />
      ))}
    </>
  );
}

const ratioOf = (event: PointerEvent<HTMLDivElement>): number => {
  const rect = event.currentTarget.getBoundingClientRect();
  return rect.width > 0 ? clamp((event.clientX - rect.left) / rect.width, 0, 1) : 0;
};

/** 正在播放的那一条：已播部分是墨色实心，可以点击或拖动跳转。 */
function Scrubber({ peaks, className }: { peaks: number[]; className?: string }) {
  const { timeMs, durationMs } = usePlayerClock();
  const dragging = useRef(false);
  const progress = durationMs > 0 ? clamp(timeMs / durationMs, 0, 1) : 0;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    seekTo(progress + (event.key === 'ArrowLeft' ? -0.05 : 0.05));
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = true;
        seekTo(ratioOf(event));
      }}
      onPointerMove={(event) => {
        if (dragging.current) seekTo(ratioOf(event));
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onKeyDown={onKeyDown}
      className={cn(
        'cursor-pointer touch-none rounded-sm',
        'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
        className,
      )}
    >
      <WaveBars peaks={peaks} progress={progress} />
    </div>
  );
}

/**
 * 一段音频的波形。它是当前曲目时显示播放进度并可拖动；否则只是一幅静态缩略图。
 * 显隐和占位由外层容器负责，这里只管波形本身。
 */
export function Waveform({
  track,
  bars = 64,
  height = 'h-9',
  className,
}: {
  track: Playable;
  bars?: number;
  /** 高度工具类，例如 h-7、h-9。 */
  height?: string;
  className?: string;
}) {
  const { currentId } = usePlayer();
  const info = useTrackInfo(track);
  const peaks = resamplePeaks(info.peaks ?? PLACEHOLDER, bars);
  const merged = cn('flex items-center gap-px select-none', height, className);

  // 只有正在播放的那一条订阅进度，列表里其它波形不会跟着每帧重绘
  return currentId === track.id ? (
    <Scrubber peaks={peaks} className={merged} />
  ) : (
    <div className={merged} aria-hidden>
      <WaveBars peaks={peaks} progress={0} />
    </div>
  );
}
