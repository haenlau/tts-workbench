import { useState, type ReactNode } from 'react';
import { Check, Download, Pause, Play, SkipBack, SkipForward, Volume1, Volume2, VolumeX } from 'lucide-react';
import { renderWav } from '../audio/decode';
import { downloadBlob } from '../audio/download';
import {
  RATES,
  setRate,
  setVolume,
  skip,
  togglePlay,
  usePlayer,
  usePlayerClock,
  type Playable,
} from '../audio/player';
import { formatClock } from '../lib/format';
import { useTheme } from '../lib/hooks';
import { FORMAT_LABELS } from '../providers/presets';
import { RangeSlider } from './liquid-glass/controls/RangeSlider';
import {
  GlassButtonGroup,
  GlassButtonGroupItem,
} from './liquid-glass/glass-button-group';
import { GlassCard } from './liquid-glass/glass-card';
import {
  GlassDropdownMenu,
  GlassDropdownMenuContent,
  GlassDropdownMenuItem,
  GlassDropdownMenuTrigger,
} from './liquid-glass/glass-dropdown-menu';
import { ProviderDot } from './ProviderBadge';
import { useToast } from './Toast';
import { VoiceOrb } from './VoiceOrb';
import { Waveform } from './Waveform';
import { FLOAT_GLASS_OPTICS } from './ui';

function RateMenu({ rate }: { rate: number }) {
  return (
    <GlassDropdownMenu tempo="quick">
      <GlassDropdownMenuTrigger
        aria-label="倍速"
        title="倍速"
        className="h-9! px-3! text-xs! font-medium tabular-nums"
      >
        {rate}x
      </GlassDropdownMenuTrigger>
      <GlassDropdownMenuContent side="top" align="end" className="min-w-32">
        {RATES.map((item) => (
          <GlassDropdownMenuItem key={item} onSelect={() => setRate(item)} className="h-9 text-sm">
            <span className="inline-flex w-4 shrink-0 items-center justify-center">
              {item === rate && <Check className="size-3.5" aria-hidden />}
            </span>
            <span className="tabular-nums">{item}x</span>
          </GlassDropdownMenuItem>
        ))}
      </GlassDropdownMenuContent>
    </GlassDropdownMenu>
  );
}

/**
 * 导出：原生格式直接下载；不是 WAV 的音频再加一项“导出为 WAV”。
 */
function ExportMenu({ track }: { track: Playable }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const blob = track.blob;
  const filename = track.filename;

  if (!blob || !filename) return null;

  const format = track.format ? FORMAT_LABELS[track.format] : '音频';
  const canRenderWav = track.format !== undefined && track.format !== 'wav' && track.format !== 'pcm';
  const baseName = filename.replace(/\.[a-z0-9]+$/i, '');

  const exportWav = async () => {
    setBusy(true);
    try {
      const wav = await renderWav([blob]);
      downloadBlob(wav, `${baseName}.wav`);
    } catch {
      toast.error('没能导出 WAV：浏览器无法解码这段音频。');
    } finally {
      setBusy(false);
    }
  };

  return (
    <GlassDropdownMenu tempo="quick">
      <GlassDropdownMenuTrigger
        aria-label="导出"
        title="导出"
        className="size-9! px-0!"
      >
        {busy ? (
          <span className="size-3.5 animate-pulse rounded-full bg-current opacity-60" aria-hidden />
        ) : (
          <Download className="size-4" aria-hidden />
        )}
      </GlassDropdownMenuTrigger>
      <GlassDropdownMenuContent side="top" align="end" className="min-w-36">
        <GlassDropdownMenuItem onSelect={() => downloadBlob(blob, filename)} className="h-9 text-sm">
          下载 {format}
        </GlassDropdownMenuItem>
        {canRenderWav && (
          <GlassDropdownMenuItem disabled={busy} onSelect={() => void exportWav()} className="h-9 text-sm">
            导出为 WAV
          </GlassDropdownMenuItem>
        )}
      </GlassDropdownMenuContent>
    </GlassDropdownMenu>
  );
}

function ClockText(): ReactNode {
  const { timeMs, durationMs } = usePlayerClock();
  return (
    <span className="tabular-nums">
      {formatClock(timeMs)} / {formatClock(durationMs)}
    </span>
  );
}

function VolumeIcon({ volume }: { volume: number }) {
  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  return <Icon className="size-4 shrink-0 text-muted" aria-hidden />;
}

/**
 * 底部悬浮液态玻璃全局播放器。只要本次会话里放过东西就常驻，切换页面不会打断声音。
 */
export function Dock() {
  const player = usePlayer();
  const theme = useTheme();
  const current = player.queue.find((item) => item.id === player.currentId) ?? null;
  if (!current) return null;

  const many = player.queue.length > 1;

  return (
    <div className="relative z-20 shrink-0 px-3 pb-3 sm:px-4 sm:pb-3.5">
      <GlassCard
        tint={0.76}
        blur={8}
        optics={FLOAT_GLASS_OPTICS}
        className="rounded-[24px] text-ink"
      >
        <footer
          className="relative flex h-[72px] items-center gap-2.5 px-3.5 sm:gap-4 sm:px-5"
          aria-label="播放器"
        >
          <div className="flex min-w-0 items-center gap-3 sm:w-56 sm:shrink-0 lg:w-68">
            <VoiceOrb seed={current.id} size={40} glow={player.playing} />
            <div className="hidden min-w-0 sm:block">
              <p className="truncate text-sm font-medium text-ink" title={current.title}>
                {current.title}
              </p>
              <p className="flex items-center gap-1.5 text-xs text-faint">
                {current.provider && <ProviderDot provider={current.provider} />}
                {current.subtitle && <span className="truncate">{current.subtitle}</span>}
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-1 items-center gap-3">
            <GlassButtonGroup aria-label="播放控制" material="clear" size="md">
              <GlassButtonGroupItem
                aria-label="上一轨"
                disabled={!many}
                onClick={() => skip(-1)}
                className="hidden sm:inline-flex"
              >
                <SkipBack className="size-4" aria-hidden />
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                aria-label={player.playing ? '暂停' : '播放'}
                onClick={togglePlay}
              >
                {player.playing ? (
                  <Pause className="size-4 fill-current" aria-hidden />
                ) : (
                  <Play className="ml-0.5 size-4 fill-current" aria-hidden />
                )}
              </GlassButtonGroupItem>
              <GlassButtonGroupItem
                aria-label="下一轨"
                disabled={!many}
                onClick={() => skip(1)}
                className="hidden sm:inline-flex"
              >
                <SkipForward className="size-4" aria-hidden />
              </GlassButtonGroupItem>
            </GlassButtonGroup>

            <div className="hidden min-w-0 flex-1 md:block">
              <Waveform track={current} bars={110} />
            </div>
          </div>

          <span className="shrink-0 text-xs text-muted">
            <ClockText />
          </span>

          <div className="flex shrink-0 items-center gap-2">
            <RateMenu rate={player.rate} />
            <div className="hidden items-center gap-2 lg:flex">
              <VolumeIcon volume={player.volume} />
              <div className="w-24">
                <RangeSlider
                  value={player.volume}
                  onChange={setVolume}
                  min={0}
                  max={1}
                  step={0.02}
                  size="sm"
                  label=""
                  showValue={false}
                  theme={theme}
                  color={theme === 'dark' ? '#e6e2d8' : '#1f1b16'}
                />
              </div>
            </div>
            <ExportMenu track={current} />
          </div>

          {player.error && (
            <p
              role="status"
              className="absolute right-4 bottom-full mb-2 max-w-md rounded-xl border border-danger/30 bg-surface px-3 py-1.5 text-xs text-danger shadow-lg"
            >
              {player.error}
            </p>
          )}
        </footer>
      </GlassCard>
    </div>
  );
}
