import { useEffect, useRef, useState } from 'react';
import { Copy, Download, History, Play, RotateCcw, Search, Trash2 } from 'lucide-react';
import { downloadBlob, historyAudioFilename } from '../audio/download';
import { AudioPlayer } from '../components/AudioPlayer';
import { ConfirmDialog } from '../components/Dialog';
import { ProviderBadge } from '../components/ProviderBadge';
import { useToast } from '../components/Toast';
import { Badge, Button, Card, EmptyState, IconButton, Input, Segmented, Spinner } from '../components/ui';
import { formatBytes, formatDateTime, formatDuration, formatElapsed } from '../lib/format';
import { navigate, stashForNavigation } from '../lib/router';
import { FORMAT_LABELS } from '../providers/presets';
import type { ProviderId } from '../providers/types';
import { getStorageUsage, type StorageUsage } from '../storage/db';
import {
  MAX_HISTORY,
  clearHistory,
  getHistoryAudio,
  removeHistory,
  type HistoryEntry,
  useHistory,
} from '../storage/history';

type ProviderFilter = 'all' | ProviderId;

export function HistoryPage() {
  const history = useHistory();
  const toast = useToast();
  const [keyword, setKeyword] = useState('');
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>('all');
  // undefined = 正在从 IndexedDB 读取；null = 音频文件缺失
  const [expandedBlob, setExpandedBlob] = useState<Blob | null | undefined>(undefined);
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [deleting, setDeleting] = useState<HistoryEntry | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState(false);
  const expandedRef = useRef<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    void getStorageUsage().then(setUsage);
  }, [history.entries]);

  const collapse = () => {
    expandedRef.current = null;
    setExpandedId(null);
  };

  const togglePlay = async (entry: HistoryEntry) => {
    if (expandedRef.current === entry.id) {
      collapse();
      return;
    }
    expandedRef.current = entry.id;
    setExpandedId(entry.id);
    setExpandedBlob(undefined);
    const blob = await getHistoryAudio(entry.id);
    // 读取期间用户可能已经切到别的条目
    if (expandedRef.current === entry.id) setExpandedBlob(blob ?? null);
  };

  const download = async (entry: HistoryEntry) => {
    const blob = await getHistoryAudio(entry.id);
    if (!blob) {
      toast.error('这条历史的音频文件已经找不到了。');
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
    toast.info('已把这条记录的参数带到工作台。');
  };

  const removeOne = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await removeHistory(deleting.id);
      if (expandedRef.current === deleting.id) collapse();
      setDeleting(null);
    } catch (err) {
      toast.error(`删除失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const clearAll = async () => {
    setBusy(true);
    try {
      await clearHistory();
      collapse();
      setConfirmClear(false);
      toast.success('历史记录已清空。');
    } catch (err) {
      toast.error(`清空失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };

  const query = keyword.trim().toLowerCase();
  const visible = history.entries.filter(
    (entry) =>
      (providerFilter === 'all' || entry.provider === providerFilter) &&
      (!query || entry.text.toLowerCase().includes(query) || entry.voiceName.toLowerCase().includes(query)),
  );

  return (
    <div className="space-y-4">
      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
            <Input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="搜索文本或音色名"
              className="pl-9"
              aria-label="搜索历史记录"
            />
          </div>
          <Segmented
            value={providerFilter}
            onChange={setProviderFilter}
            options={[
              { value: 'all', label: '全部' },
              { value: 'mimo', label: 'MiMo' },
              { value: 'fish', label: 'Fish' },
            ]}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-faint">
          <p>
            共 {history.entries.length} 条
            {visible.length !== history.entries.length && `，当前显示 ${visible.length} 条`}
            {usage && `；本站数据占用 ${formatBytes(usage.usageBytes)}`}。最多保留 {MAX_HISTORY} 条，超出后自动清理最旧的。
          </p>
          <Button
            size="sm"
            variant="ghost"
            className="hover:text-danger"
            icon={<Trash2 className="size-3.5" aria-hidden />}
            disabled={history.entries.length === 0}
            onClick={() => setConfirmClear(true)}
          >
            清空历史
          </Button>
        </div>
        {history.error && <p className="text-xs text-danger">无法读取历史记录：{history.error}</p>}
        {!history.loaded && !history.error && (
          <p className="flex items-center gap-1.5 text-xs text-faint">
            <Spinner />
            正在读取…
          </p>
        )}
      </Card>

      {history.loaded && !history.error && visible.length === 0 && (
        <EmptyState
          icon={<History className="size-5" aria-hidden />}
          title={history.entries.length === 0 ? '还没有生成记录' : '没有匹配的记录'}
          description={
            history.entries.length === 0
              ? '在工作台里成功合成的音频会自动保存在这里，可以随时回听、下载或复用参数。'
              : '换一个关键词或引擎筛选条件试试。'
          }
          action={
            history.entries.length === 0 ? (
              <Button variant="primary" onClick={() => navigate('studio')}>
                去工作台
              </Button>
            ) : undefined
          }
        />
      )}

      <ul className="space-y-3">
        {visible.map((entry) => {
          const expanded = expandedId === entry.id;
          return (
            <li key={entry.id} className="rounded-xl border border-line bg-surface p-3.5">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1 basis-72">
                  <div className="flex flex-wrap items-center gap-2">
                    <ProviderBadge provider={entry.provider} />
                    <span className="text-sm font-medium text-ink">{entry.voiceName}</span>
                    <Badge>{FORMAT_LABELS[entry.format]}</Badge>
                    <span className="text-xs text-faint">{formatDateTime(entry.createdAt)}</span>
                  </div>
                  <p className="mt-1.5 text-sm leading-relaxed break-words text-ink">{entry.text}</p>
                  <p className="mt-1 text-xs text-faint">
                    {entry.model} · {entry.durationMs > 0 ? formatDuration(entry.durationMs) : '时长未知'} ·{' '}
                    {formatBytes(entry.sizeBytes)} · 耗时 {formatElapsed(entry.elapsedMs)}
                  </p>
                  {entry.style && <p className="mt-1 text-xs leading-relaxed break-words text-faint">风格：{entry.style}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    size="sm"
                    variant={expanded ? 'secondary' : 'primary'}
                    icon={<Play className="size-3.5" aria-hidden />}
                    onClick={() => void togglePlay(entry)}
                  >
                    {expanded ? '收起' : '播放'}
                  </Button>
                  <IconButton label="下载" onClick={() => void download(entry)}>
                    <Download className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label="复制文本" onClick={() => void copyText(entry)}>
                    <Copy className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label="复用参数到工作台" onClick={() => reuse(entry)}>
                    <RotateCcw className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label="删除" className="hover:text-danger" onClick={() => setDeleting(entry)}>
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </div>
              </div>

              {expanded && (
                <div className="mt-3">
                  {expandedBlob === undefined ? (
                    <p className="flex items-center gap-1.5 text-xs text-faint">
                      <Spinner />
                      正在读取音频…
                    </p>
                  ) : expandedBlob ? (
                    <AudioPlayer src={expandedBlob} filename={historyAudioFilename(entry)} />
                  ) : (
                    <p className="text-xs text-danger">这条历史的音频文件已经找不到了，可以删除这条记录。</p>
                  )}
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
        title="清空全部历史记录"
        message={`将删除全部 ${history.entries.length} 条记录及其音频，无法恢复。音色库不受影响。`}
        confirmLabel="全部清空"
        danger
        busy={busy}
        onConfirm={() => void clearAll()}
        onClose={() => setConfirmClear(false)}
      />
    </div>
  );
}
