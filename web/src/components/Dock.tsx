import { useCallback, useRef, useState, type ReactNode } from 'react';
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
import { cn } from '../lib/cn';
import { formatClock } from '../lib/format';
import { useDismiss } from '../lib/hooks';
import { FORMAT_LABELS } from '../providers/presets';
import { ProviderDot } from './ProviderBadge';
import { useToast } from './Toast';
import { VoiceOrb } from './VoiceOrb';
import { Waveform } from './Waveform';
import { IconButton } from './ui';

const MENU_ITEM =
  'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-40';

function MenuItem({
  active = false,
  disabled = false,
  onSelect,
  children,
}: {
  active?: boolean;
  disabled?: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" role="menuitem" disabled={disabled} onClick={onSelect} className={cn(MENU_ITEM, active ? 'text-ink' : 'text-muted')}>
      <span className="w-4 shrink-0">{active && <Check className="size-4 text-accent" aria-hidden />}</span>
      {children}
    </button>
  );
}

/** 播放器右侧的小菜单：点按钮展开，点到外面或按 Esc 收起。 */
function Menu({
  label,
  button,
  children,
}: {
  label: string;
  button: ReactNode;
  /** 参数用来让菜单项在选中后把菜单收起。 */
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, ref, close);

  return (
    <div className="relative" ref={ref}>
      <IconButton
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {button}
      </IconButton>
      {open && (
        <div
          role="menu"
          aria-label={label}
          className="absolute right-0 bottom-full z-30 mb-2 min-w-36 rounded-xl border border-line bg-surface p-1.5 shadow-2xl"
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

function RateMenu({ rate }: { rate: number }) {
  return (
    <Menu label="倍速" button={<span className="text-xs font-medium tabular-nums">{rate}x</span>}>
      {(close) =>
        RATES.map((item) => (
          <MenuItem key={item} active={item === rate} onSelect={() => { setRate(item); close(); }}>
            {item}x
          </MenuItem>
        ))
      }
    </Menu>
  );
}

/**
 * 导出：原生格式直接下载；不是 WAV 的音频再加一项“导出为 WAV”
 * （浏览器只解码得了 WAV / MP3 这类常见格式，没有 MP3 编码器，所以反过来 WAV 转 MP3 做不了）。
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

  const exportWav = async (close: () => void) => {
    close();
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
    <Menu label="导出" button={busy ? <span className="size-4 animate-pulse rounded-full bg-line-strong" aria-hidden /> : <Download className="size-4" aria-hidden />}>
      {(close) => (
        <>
          <MenuItem onSelect={() => { downloadBlob(blob, filename); close(); }}>下载 {format}</MenuItem>
          {canRenderWav && <MenuItem disabled={busy} onSelect={() => void exportWav(close)}>导出为 WAV</MenuItem>}
        </>
      )}
    </Menu>
  );
}

function ClockText() {
  const { timeMs, durationMs } = usePlayerClock();
  return <span className="tabular-nums">{formatClock(timeMs)} / {formatClock(durationMs)}</span>;
}

function VolumeIcon({ volume }: { volume: number }) {
  const Icon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;
  return <Icon className="size-4 shrink-0 text-muted" aria-hidden />;
}

/**
 * 底部全局播放器。只要本次会话里放过东西就常驻，切换页面不会打断声音。
 * 它挂在应用外壳上（而不是某个页面里），所以播放状态不随页面卸载而丢失。
 */
export function Dock() {
  const player = usePlayer();
  const current = player.queue.find((item) => item.id === player.currentId) ?? null;
  if (!current) return null;

  const many = player.queue.length > 1;

  return (
    <footer className="relative flex h-[72px] shrink-0 items-center gap-2 border-t border-line bg-surface px-3 sm:gap-4 sm:px-5" aria-label="播放器">
      <div className="flex min-w-0 items-center gap-3 sm:w-60 sm:shrink-0 lg:w-72">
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

      <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
        <div className="hidden sm:block">
          <IconButton label="上一轨" disabled={!many} onClick={() => skip(-1)}>
            <SkipBack className="size-4" aria-hidden />
          </IconButton>
        </div>
        <button
          type="button"
          aria-label={player.playing ? '暂停' : '播放'}
          onClick={togglePlay}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-cta text-on-cta transition-[opacity,transform] hover:opacity-90 active:scale-95 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
        >
          {player.playing ? (
            <Pause className="size-4 fill-current" aria-hidden />
          ) : (
            <Play className="ml-0.5 size-4 fill-current" aria-hidden />
          )}
        </button>
        <div className="hidden sm:block">
          <IconButton label="下一轨" disabled={!many} onClick={() => skip(1)}>
            <SkipForward className="size-4" aria-hidden />
          </IconButton>
        </div>
        <div className="hidden min-w-0 flex-1 md:block">
          <Waveform track={current} bars={110} />
        </div>
      </div>

      <span className="shrink-0 text-xs text-muted">
        <ClockText />
      </span>

      <div className="flex shrink-0 items-center gap-1">
        <RateMenu rate={player.rate} />
        <div className="hidden items-center gap-2 lg:flex">
          <VolumeIcon volume={player.volume} />
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={player.volume}
            aria-label="音量"
            onChange={(event) => setVolume(Number(event.target.value))}
            className="w-20"
          />
        </div>
        <ExportMenu track={current} />
      </div>

      {player.error && (
        <p
          role="status"
          className="absolute right-4 bottom-full mb-2 max-w-md rounded-lg border border-danger/30 bg-surface px-3 py-1.5 text-xs text-danger shadow-lg"
        >
          {player.error}
        </p>
      )}
    </footer>
  );
}
