import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Download, Pause, Play } from 'lucide-react';
import { decodeAudio, extractPeaks } from '../audio/decode';
import { downloadBlob } from '../audio/download';
import { claimPlayback, releasePlayback } from '../audio/playerBus';
import { cn } from '../lib/cn';
import { formatDuration } from '../lib/format';
import { useObjectUrl } from '../lib/hooks';

const PEAK_BARS = 96;

/**
 * 音频播放器。Blob 与远程 URL 都能播；Blob 会顺带算出波形。
 * 页面上同时只会有一段音频在发声（见 playerBus）。
 */
export function AudioPlayer({
  src,
  filename,
  className,
  onError,
}: {
  src: Blob | string | null | undefined;
  /** 传入后在右侧显示下载按钮（只对 Blob 生效）。 */
  filename?: string;
  className?: string;
  onError?: (message: string) => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stopRef = useRef<() => void>(() => {});
  const blob = src instanceof Blob ? src : null;
  const objectUrl = useObjectUrl(blob);
  const url = typeof src === 'string' ? src : objectUrl;
  const mime = blob?.type ?? '';

  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [peaks, setPeaks] = useState<number[] | null>(null);

  // 换了音源就清空上一段的状态
  useEffect(() => {
    audioRef.current?.pause();
    setCurrent(0);
    setDuration(0);
    setPlaying(false);
    setError(null);
  }, [url]);

  // 算波形；解不出来（格式不支持等）就退回普通进度条
  useEffect(() => {
    if (!blob) {
      setPeaks(null);
      return;
    }
    let cancelled = false;
    decodeAudio(blob)
      .then((buffer) => {
        if (!cancelled) setPeaks(extractPeaks(buffer, PEAK_BARS));
      })
      .catch(() => {
        if (!cancelled) setPeaks(null);
      });
    return () => {
      cancelled = true;
    };
  }, [blob]);

  // PCM 是不带容器的裸采样数据，浏览器放不了
  const playable = mime !== 'application/octet-stream';

  const toggle = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!audio.paused) {
      audio.pause();
      return;
    }
    audio.play().catch((reason: unknown) => {
      const message = reason instanceof Error ? reason.message : String(reason);
      setError(`无法播放这段音频：${message}`);
      onError?.(message);
    });
  };

  const handlePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    stopRef.current = () => audio.pause();
    claimPlayback(stopRef.current);
    setPlaying(true);
  };

  const handleStop = () => {
    setPlaying(false);
    releasePlayback(stopRef.current);
  };

  const seek = (event: PointerEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * audio.duration;
    setCurrent(audio.currentTime * 1000);
  };

  if (!url) return null;

  const progress = duration > 0 ? Math.min(1, current / duration) : 0;

  return (
    <div className={cn('rounded-xl border border-line bg-surface p-3', className)}>
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        onPlay={handlePlay}
        onPause={handleStop}
        onEnded={handleStop}
        onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime * 1000)}
        onDurationChange={(event) => {
          const value = event.currentTarget.duration;
          setDuration(Number.isFinite(value) ? value * 1000 : 0);
        }}
        onError={() => {
          setError('浏览器无法播放这段音频，可以下载后用本地播放器打开。');
          onError?.('浏览器无法解码该音频');
        }}
      />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          disabled={!playable}
          aria-label={playing ? '暂停' : '播放'}
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-full bg-accent text-on-accent transition-colors',
            'hover:bg-accent-strong focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-40',
          )}
        >
          {playing ? (
            <Pause className="size-4 fill-current" aria-hidden />
          ) : (
            <Play className="ml-0.5 size-4 fill-current" aria-hidden />
          )}
        </button>

        <div className="min-w-0 flex-1">
          {peaks ? (
            <div
              className="flex h-10 cursor-pointer touch-none items-center gap-px select-none"
              onPointerDown={seek}
              role="slider"
              aria-label="播放进度"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(current)}
              tabIndex={-1}
            >
              {peaks.map((peak, index) => {
                const played = duration > 0 && (index / peaks.length) * duration <= current;
                return (
                  <div
                    key={index}
                    className={cn('flex-1 rounded-sm transition-colors', played ? 'bg-accent' : 'bg-line')}
                    style={{ height: `${Math.max(10, peak * 100)}%` }}
                  />
                );
              })}
            </div>
          ) : (
            <div
              className="relative h-2 cursor-pointer touch-none rounded-full bg-line select-none"
              onPointerDown={seek}
              role="slider"
              aria-label="播放进度"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(current)}
              tabIndex={-1}
            >
              <div
                className="absolute inset-y-0 left-0 rounded-full bg-accent"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
          )}
          <div className="mt-1 flex justify-between text-xs tabular-nums text-faint">
            <span>{formatDuration(current)}</span>
            <span>{formatDuration(duration)}</span>
          </div>
        </div>

        {filename && blob && (
          <button
            type="button"
            aria-label="下载"
            title="下载"
            onClick={() => downloadBlob(blob, filename)}
            className="shrink-0 rounded-lg p-2 text-muted transition-colors hover:bg-surface-2 hover:text-ink"
          >
            <Download className="size-4" aria-hidden />
          </button>
        )}
      </div>

      {!playable && (
        <p className="mt-2 text-xs leading-relaxed text-muted">
          PCM 是不带容器的裸采样数据，浏览器无法直接试听，请下载后使用。
        </p>
      )}
      {error && <p className="mt-2 text-xs leading-relaxed text-danger">{error}</p>}
    </div>
  );
}
