import { useEffect, useState } from 'react';
import { Copy, Download, Pause, Play, RotateCcw, Search, Star, Trash2 } from 'lucide-react';
import { downloadBlob, historyAudioFilename } from '../audio/download';
import { togglePlay, usePlayer } from '../audio/player';
import { historyTrackId, playHistoryEntry } from '../audio/tracks';
import { ConfirmDialog } from '../components/Dialog';
import { ProviderBadge } from '../components/ProviderBadge';
import { useToast } from '../components/Toast';
import { Waveform } from '../components/Waveform';
import { Badge, Button, Card, EmptyState, IconButton, Input, Segmented, Spinner } from '../components/ui';
import { cn } from '../lib/cn';
import { formatBytes, formatDateTime, formatDuration, formatElapsed } from '../lib/format';
import { navigate, stashForNavigation } from '../lib/router';
import { FORMAT_LABELS } from '../providers/presets';
import type { ProviderId } from '../providers/types';
import { getStorageUsage, type StorageUsage } from '../storage/db';
import {
  MAX_HISTORY,
  clearHistory,
  getHistoryAudio,
  patchHistory,
  removeHistory,
  type HistoryEntry,
  useHistory,
} from '../storage/history';

type Filter = 'all' | 'favorites' | ProviderId;

const failureOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function HistoryPage() {
  const history = useHistory();
  const toast = useToast();
  const player = usePlayer();
  const [keyword, setKeyword] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [deleting, setDeleting] = useState<HistoryEntry | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void getStorageUsage().then(setUsage);
  }, [history.entries]);

  const favoriteCount = history.entries.filter((entry) => entry.favorite).length;

  const query = keyword.trim().toLowerCase();
  const visible = history.entries.filter(
    (entry) =>
      (filter === 'all' || (filter === 'favorites' ? entry.favorite : entry.provider === filter)) &&
      (!query || entry.text.toLowerCase().includes(query) || entry.voiceName.toLowerCase().includes(query)),
  );

  // 已经是播放器里的当前曲目：只在播放 / 暂停之间切换
  const play = async (entry: HistoryEntry) => {
    if (player.currentId === historyTrackId(entry.id)) {
      togglePlay();
      return;
    }
    const played = await playHistoryEntry(entry, visible);
    if (!played) toast.error('这条记录的音频文件已经找不到了，可以删除这条记录。');
  };

  const download = async (entry: HistoryEntry) => {
    const blob = await getHistoryAudio(entry.id);
    if (!blob) {
      toast.error('这条记录的音频文件已经找不到了。');
      return;
    }
    downloadBlob(blob, historyAudioFilename(entry));
  };

  const copyText = async (entry: HistoryEntry) => {
    try {
      await navigator.clipboard.writeText(entry.text);
      toast.success('文本已复制');
    } catch {
      toast.error('复制失败：浏览器不允许访问剪贴板。');
    }
  };

  const reuse = (entry: HistoryEntry) => {
    stashForNavigation(entry);
    navigate('studio');
    toast.info('已把这条记录的参数带到创作台。');
  };

  const toggleFavorite = async (entry: HistoryEntry) => {
    try {
      await patchHistory(entry.id, { favorite: !entry.favorite });
    } catch (err) {
      toast.error(`操作失败：${failureOf(err)}`);
    }
  };

  const removeOne = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await removeHistory(deleting.id);
      setDeleting(null);
    } catch (err) {
      toast.error(`删除失败：${failureOf(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const clearAll = async () => {
    setBusy(true);
    try {
      await clearHistory();
      setConfirmClear(false);
      toast.success('素材库已清空。');
    } catch (err) {
      toast.error(`清空失败：${failureOf(err)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="type-page-title text-[24px] leading-tight text-ink">素材库</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-faint">
            创作台里生成的音频会自动保存在这台浏览器里，可以随时回听、下载，或把参数带回创作台。
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="hover:text-danger"
          icon={<Trash2 className="size-3.5" aria-hidden />}
          disabled={history.entries.length === 0}
          onClick={() => setConfirmClear(true)}
        >
          清空素材库
        </Button>
      </header>

      <Card glass className="space-y-3 rounded-[24px] p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
            <Input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索文本或音色名"
              className="pl-9"
              aria-label="搜索素材库"
            />
          </div>
          <Segmented
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: '全部' },
              { value: 'favorites', label: favoriteCount > 0 ? `收藏 · ${favoriteCount}` : '收藏' },
              { value: 'fish', label: 'Fish' },
              { value: 'mimo', label: 'MiMo' },
            ]}
          />
        </div>
        <p className="text-xs leading-relaxed text-faint">
          共 {history.entries.length} 条
          {visible.length !== history.entries.length && `，当前显示 ${visible.length} 条`}
          {usage && `；本站数据占用 ${formatBytes(usage.usageBytes)}`}。最多保留 {MAX_HISTORY} 条，超出后自动清理最旧的。
        </p>
        {history.error && <p className="text-xs text-danger">无法读取素材库：{history.error}</p>}
        {!history.loaded && !history.error && (
          <p className="flex items-center gap-1.5 text-xs text-faint">
            <Spinner />
            正在读取…
          </p>
        )}
      </Card>

      {history.loaded && !history.error && visible.length === 0 && (
        <EmptyState
          icon={<Search className="size-5" aria-hidden />}
          title={history.entries.length === 0 ? '素材库还是空的' : '没有匹配的记录'}
          description={
            history.entries.length === 0
              ? '在创作台里成功合成的音频会自动保存在这里，可以随时回听、下载或复用参数。'
              : '换一个关键词或筛选条件试试；给记录点上星标后，可以在“收藏”里快速找到它。'
          }
          action={
            history.entries.length === 0 ? (
              <Button variant="primary" onClick={() => navigate('studio')}>
                去创作台
              </Button>
            ) : undefined
          }
        />
      )}

      <ul className="space-y-2">
        {visible.map((entry) => {
          const trackId = historyTrackId(entry.id);
          const active = player.currentId === trackId;
          const isPlaying = active && player.playing;
          // 正在播放的那一条展开成可拖动的波形（播放队列里存的才是带音频的那份）
          const activeTrack = active ? (player.queue.find((item) => item.id === trackId) ?? null) : null;
          return (
            <li
              key={entry.id}
              className={cn(
                'rounded-2xl border bg-surface/85 p-4 transition-colors ring-1 ring-inset ring-white/[0.04]',
                active ? 'border-accent/60 shadow-sm' : 'border-line',
              )}
            >
              <div className="flex flex-wrap items-start gap-3">
                <button
                  type="button"
                  onClick={() => void play(entry)}
                  aria-label={isPlaying ? '暂停' : '播放'}
                  className={cn(
                    'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full transition-[opacity,transform] active:scale-95 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
                    active
                      ? 'bg-cta text-on-cta hover:opacity-90'
                      : 'border border-line-strong bg-surface-2 text-ink hover:bg-surface-3',
                  )}
                >
                  {isPlaying ? (
                    <Pause className="size-3.5 fill-current" aria-hidden />
                  ) : (
                    <Play className="ml-0.5 size-3.5 fill-current" aria-hidden />
                  )}
                </button>

                <div className="min-w-0 flex-1 basis-64">
                  <div className="flex flex-wrap items-center gap-2">
                    <ProviderBadge provider={entry.provider} />
                    <span className="text-sm font-medium text-ink">{entry.voiceName}</span>
                    <Badge>{FORMAT_LABELS[entry.format]}</Badge>
                    <span className="text-xs tabular-nums text-faint">{formatDateTime(entry.createdAt)}</span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed break-words text-ink">{entry.text}</p>
                  <p className="mt-1 text-xs tabular-nums text-faint">
                    {entry.model} · {entry.durationMs > 0 ? formatDuration(entry.durationMs) : '时长未知'} ·{' '}
                    {formatBytes(entry.sizeBytes)} · 耗时 {formatElapsed(entry.elapsedMs)}
                  </p>
                  {entry.style && <p className="mt-1 text-xs leading-relaxed break-words text-faint">风格：{entry.style}</p>}
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  <IconButton
                    label={entry.favorite ? '取消星标' : '星标'}
                    aria-pressed={Boolean(entry.favorite)}
                    onClick={() => void toggleFavorite(entry)}
                    className={entry.favorite ? 'text-accent hover:text-accent' : undefined}
                  >
                    <Star className={cn('size-4', entry.favorite && 'fill-current')} aria-hidden />
                  </IconButton>
                  <IconButton label="下载" onClick={() => void download(entry)}>
                    <Download className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label="复制文本" onClick={() => void copyText(entry)}>
                    <Copy className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label="复用参数到创作台" onClick={() => reuse(entry)}>
                    <RotateCcw className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label="删除" className="hover:text-danger" onClick={() => setDeleting(entry)}>
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </div>
              </div>

              {activeTrack && (
                <div className="mt-3 border-t border-line pt-2">
                  <Waveform track={activeTrack} bars={120} />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={deleting !== null}
        title="删除这条记录"
        message="删除后无法恢复。"
        confirmLabel="删除"
        danger
        busy={busy}
        onConfirm={() => void removeOne()}
        onClose={() => setDeleting(null)}
      />
      <ConfirmDialog
        open={confirmClear}
        title="清空素材库"
        message={`将删除全部 ${history.entries.length} 条记录及其音频，无法恢复。音色不受影响。`}
        confirmLabel="全部清空"
        danger
        busy={busy}
        onConfirm={() => void clearAll()}
        onClose={() => setConfirmClear(false)}
      />
    </div>
  );
}
