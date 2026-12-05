import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Fingerprint,
  Library,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Server,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import { useEngineConfig } from '../api/config';
import { AudioPlayer } from '../components/AudioPlayer';
import { useSamplePlayer } from '../components/Audition';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { ErrorBar } from '../components/ErrorBar';
import { useToast } from '../components/Toast';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  IconButton,
  Input,
  Spinner,
  Tabs,
  Textarea,
} from '../components/ui';
import { cn } from '../lib/cn';
import { describeError } from '../lib/errors';
import { formatBytes, formatCount, formatDateTime, formatDuration, parseServerTime, safeFileName } from '../lib/format';
import { useDebouncedValue } from '../lib/hooks';
import { navigate, useRoute } from '../lib/router';
import { deleteFishModel, fishAdapter, listMyFishModels, searchPublicFishModels, type FishModel, type FishModelPage } from '../providers/fish';
import { mimoAdapter } from '../providers/mimo';
import { FISH_SAMPLE_TEXT, MIMO_PRESETS, mimoSampleSentence } from '../providers/presets';
import type { LocalVoice } from '../storage/db';
import { getVoiceAudio, patchVoice, removeVoice, useVoices } from '../storage/voices';

type TabId = 'mimo' | 'mine' | 'fish' | 'public';

const TAB_IDS: TabId[] = ['mimo', 'mine', 'fish', 'public'];

const isTabId = (value: string | null): value is TabId => value !== null && (TAB_IDS as string[]).includes(value);

export function VoicesPage() {
  const route = useRoute();
  const store = useVoices();
  const [tab, setTab] = useState<TabId>(() => {
    const param = route.params.get('tab');
    return isTabId(param) ? param : 'mimo';
  });

  // 其它页面通过 #/voices?tab=… 指定打开哪个分页
  useEffect(() => {
    if (route.page !== 'voices') return;
    const param = route.params.get('tab');
    if (isTabId(param)) setTab(param);
  }, [route]);

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-ink">音色库</h2>
          <p className="mt-0.5 text-xs leading-relaxed text-faint">
            MiMo 预置音色、你自己克隆和设计的音色，以及 Fish 的模型与公开音色库。同一个本地音色可以在两家引擎上使用。
          </p>
        </div>
        <div className="flex gap-2">
          <Button icon={<Fingerprint className="size-4" aria-hidden />} onClick={() => navigate('clone')}>
            克隆音色
          </Button>
          <Button icon={<Sparkles className="size-4" aria-hidden />} onClick={() => navigate('design')}>
            设计音色
          </Button>
        </div>
      </Card>

      <Tabs
        tabs={[
          { id: 'mimo', label: 'MiMo 预置' },
          { id: 'mine', label: '我的音色', count: store.voices.length },
          { id: 'fish', label: 'Fish 模型' },
          { id: 'public', label: '公开音色库' },
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'mimo' && <PresetTab />}
      {tab === 'mine' && <MineTab />}
      {tab === 'fish' && <FishModelsTab />}
      {tab === 'public' && <PublicLibraryTab />}
    </div>
  );
}

/** 试听按钮只在对应引擎配好密钥时可用；同一时刻只加载一条。 */
function auditionDisabled(player: Player, key: string, configured: boolean): boolean {
  return !configured || (player.loadingKey !== null && player.loadingKey !== key);
}

// ------------------------------------------------------------------ MiMo 预置音色

function PresetTab() {
  const config = useEngineConfig().config;
  const player = useSamplePlayer<string>();
  const configured = Boolean(config?.providers?.mimo?.configured);

  return (
    <div className="space-y-4">
      {!configured && (
        <Alert tone="warning" title="MiMo 尚未配置密钥">
          预置音色可以浏览，但试听和合成都需要可用的 MiMo 密钥。
        </Alert>
      )}
      {player.error !== null && player.loadingKey === null && <ErrorBar error={player.error} />}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {MIMO_PRESETS.map((preset) => (
          <Card key={preset.id} className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-base font-semibold text-ink">{preset.name}</p>
                <p className="truncate text-xs text-faint">Voice ID：{preset.id}</p>
              </div>
              <Badge>{[preset.gender, preset.lang === 'zh' ? '中文' : '英文'].filter(Boolean).join(' · ') || '默认'}</Badge>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                icon={<Play className="size-3.5" aria-hidden />}
                loading={player.loadingKey === preset.id}
                disabled={auditionDisabled(player, preset.id, configured)}
                title={configured ? '合成一句示例（消耗合成额度）' : 'MiMo 尚未配置密钥'}
                onClick={() =>
                  void player.load(preset.id, (signal) =>
                    mimoAdapter
                      .synthesize(
                        { kind: 'preset', id: preset.id, name: preset.name },
                        mimoSampleSentence(preset),
                        { format: 'mp3', signal },
                      )
                      .then((outcome) => outcome.audio),
                  )
                }
              >
                试听
              </Button>
              <Button
                size="sm"
                variant="primary"
                icon={<ArrowRight className="size-3.5" aria-hidden />}
                onClick={() => navigate('studio', { provider: 'mimo', kind: 'preset', id: preset.id, name: preset.name })}
              >
                用于合成
              </Button>
            </div>
            {player.current?.key === preset.id && <AudioPlayer src={player.current.src} />}
          </Card>
        ))}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 我的音色

function MineTab() {
  const store = useVoices();
  const toast = useToast();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sample, setSample] = useState<Blob | null>(null);
  const [editing, setEditing] = useState<LocalVoice | null>(null);
  const [deleting, setDeleting] = useState<LocalVoice | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // 展开某个音色时才去 IndexedDB 取它的样本音频
  useEffect(() => {
    let cancelled = false;
    setSample(null);
    if (!expandedId) return;
    void getVoiceAudio(expandedId).then((blob) => {
      if (!cancelled) setSample(blob ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [expandedId]);

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletingBusy(true);
    try {
      await removeVoice(deleting.id);
      if (expandedId === deleting.id) setExpandedId(null);
      toast.success(`已删除音色「${deleting.name}」`);
      setDeleting(null);
    } catch (err) {
      toast.error(`删除失败：${describeError(err).detail}`);
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {store.error && <Alert tone="danger" title="无法读取音色库">{store.error}</Alert>}
      {!store.loaded && !store.error && (
        <p className="flex items-center gap-1.5 text-xs text-faint">
          <Spinner />
          正在读取…
        </p>
      )}
      {store.loaded && !store.error && store.voices.length === 0 && (
        <EmptyState
          icon={<Library className="size-5" aria-hidden />}
          title="还没有自己的音色"
          description="上传一段音频样本克隆出你的声音，或者用文字描述设计一个全新的音色。"
          action={
            <div className="flex gap-2">
              <Button variant="primary" icon={<Fingerprint className="size-4" aria-hidden />} onClick={() => navigate('clone')}>
                克隆音色
              </Button>
              <Button icon={<Sparkles className="size-4" aria-hidden />} onClick={() => navigate('design')}>
                设计音色
              </Button>
            </div>
          }
        />
      )}

      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {store.voices.map((voice) => {
          const expanded = expandedId === voice.id;
          return (
            <Card key={voice.id} className="space-y-3 p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-ink" title={voice.name}>
                    {voice.name}
                  </p>
                  <p className="mt-0.5 text-xs text-faint">
                    {voice.kind === 'sample' ? '克隆样本' : '设计音色'} ·{' '}
                    {voice.durationMs > 0 ? formatDuration(voice.durationMs) : '—'} · {voice.audioFormat.toUpperCase()} ·{' '}
                    {formatBytes(voice.sizeBytes)}
                  </p>
                </div>
                <div className="flex shrink-0">
                  <IconButton label="编辑" onClick={() => setEditing(voice)}>
                    <Pencil className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton label="删除" className="hover:text-danger" onClick={() => setDeleting(voice)}>
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </div>
              </div>

              {voice.description && (
                <p className="line-clamp-3 text-xs leading-relaxed break-words text-muted" title={voice.description}>
                  {voice.description}
                </p>
              )}

              <Badge tone={voice.fishModelId ? 'success' : 'neutral'}>
                {voice.fishModelId ? 'Fish 已建模' : 'Fish 未建模（首次使用时自动创建）'}
              </Badge>

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  icon={<Volume2 className="size-3.5" aria-hidden />}
                  onClick={() => setExpandedId(expanded ? null : voice.id)}
                >
                  {expanded ? '收起样本' : '试听样本'}
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<ArrowRight className="size-3.5" aria-hidden />}
                  onClick={() => navigate('studio', { provider: 'mimo', kind: voice.kind, id: voice.id })}
                >
                  用 MiMo 合成
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<ArrowRight className="size-3.5" aria-hidden />}
                  onClick={() => navigate('studio', { provider: 'fish', kind: voice.kind, id: voice.id })}
                >
                  用 Fish 合成
                </Button>
              </div>

              {expanded &&
                (sample ? (
                  <AudioPlayer src={sample} filename={`${safeFileName(voice.name)}.${voice.audioFormat}`} />
                ) : (
                  <p className="flex items-center gap-1.5 text-xs text-faint">
                    <Spinner />
                    正在读取样本…
                  </p>
                ))}
            </Card>
          );
        })}
      </div>

      {editing && <EditDialog voice={editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog
        open={deleting !== null}
        title="删除音色"
        message={
          deleting
            ? `确定删除「${deleting.name}」吗？样本音频会从这台浏览器里移除；已经创建的 Fish 模型不受影响，可以在“Fish 模型”分页里单独删除。`
            : ''
        }
        confirmLabel="删除"
        danger
        busy={deletingBusy}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

function EditDialog({ voice, onClose }: { voice: LocalVoice; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(voice.name);
  const [description, setDescription] = useState(voice.description);
  const [transcript, setTranscript] = useState(voice.transcript);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const dirty = name.trim() !== voice.name || description.trim() !== voice.description || transcript.trim() !== voice.transcript;

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await patchVoice(voice.id, { name: name.trim(), description: description.trim(), transcript: transcript.trim() });
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  const unlinkFishModel = async () => {
    setSaving(true);
    setError(null);
    try {
      await patchVoice(voice.id, { fishModelId: undefined });
      toast.success('已解除 Fish 模型关联，下次在 Fish 上使用时会重新建模。');
      onClose();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title="编辑音色"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            取消
          </Button>
          <Button variant="primary" loading={saving} disabled={!name.trim() || !dirty} onClick={() => void submit()}>
            保存
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="名称">
          <Input value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field
          label={voice.kind === 'design' ? '音色描述' : '备注'}
          hint={voice.kind === 'design' ? '在 MiMo 上合成时，这段描述就是音色的定义。' : undefined}
        >
          <Textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
        <Field label="样本里说的话" hint="提供给 Fish 建模能提升发音准确度。">
          <Textarea rows={3} value={transcript} onChange={(event) => setTranscript(event.target.value)} />
        </Field>

        {voice.fishModelId && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2.5">
            <p className="text-xs break-all text-muted">已关联 Fish 模型：{voice.fishModelId}</p>
            <Button size="sm" variant="ghost" disabled={saving} onClick={() => void unlinkFishModel()}>
              解除关联
            </Button>
          </div>
        )}

        {error !== null && !saving && <ErrorBar error={error} />}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ Fish 模型

/**
 * 分页读取 Fish 模型列表。
 * 请求带序号：搜索词变化时旧请求的响应晚到，直接丢弃，避免列表闪回旧结果。
 */
function usePagedModels(fetchPage: (page: number) => Promise<FishModelPage>, enabled: boolean) {
  const [items, setItems] = useState<FishModel[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [windowLimited, setWindowLimited] = useState(false);
  const [status, setStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [error, setError] = useState<unknown>(null);
  const requestSeq = useRef(0);

  const load = useCallback(
    async (target: number) => {
      const seq = ++requestSeq.current;
      setStatus('running');
      setError(null);
      try {
        const result = await fetchPage(target);
        if (requestSeq.current !== seq) return;
        setItems((previous) => (target === 1 ? result.items : [...previous, ...result.items]));
        setPage(target);
        setHasMore(result.hasMore);
        setWindowLimited(result.windowLimited);
        setStatus('done');
      } catch (err) {
        if (requestSeq.current !== seq) return;
        setError(err);
        setStatus('error');
      }
    },
    [fetchPage],
  );

  useEffect(() => {
    if (enabled) {
      void load(1);
    } else {
      setItems([]);
      setStatus('idle');
    }
  }, [enabled, load]);

  return {
    items,
    hasMore,
    windowLimited,
    status,
    error,
    loadMore: () => load(page + 1),
    refresh: () => load(1),
  };
}

type Player = ReturnType<typeof useSamplePlayer<string>>;

function ModelCard({
  model,
  player,
  actions,
}: {
  model: FishModel;
  player: Player;
  actions: ReactNode;
}) {
  const created = parseServerTime(model.created_at);
  const meta = [
    model.author?.nickname,
    created !== null ? formatDateTime(created) : '',
    model.languages?.length ? model.languages.join(' / ') : '',
    typeof model.task_count === 'number' ? `使用 ${formatCount(model.task_count)} 次` : '',
  ].filter(Boolean);

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-base font-semibold break-words text-ink">{model.title}</p>
          {meta.length > 0 && <p className="mt-0.5 text-xs text-faint">{meta.join(' · ')}</p>}
        </div>
        {model.state !== 'trained' && <Badge tone="warning">{model.state}</Badge>}
      </div>
      {model.description && (
        <p className="line-clamp-3 text-xs leading-relaxed break-words text-muted">{model.description}</p>
      )}
      {model.tags && model.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {model.tags.slice(0, 8).map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">{actions}</div>
      {player.current?.key === model._id && <AudioPlayer src={player.current.src} />}
    </Card>
  );
}

/** 用一段固定文字在 Fish 上合成，听这个模型的真实效果。 */
function fishModelAudition(model: FishModel, signal: AbortSignal): Promise<Blob> {
  return fishAdapter
    .synthesize({ kind: 'fish-model', id: model._id, name: model.title }, FISH_SAMPLE_TEXT, { format: 'mp3', signal })
    .then((outcome) => outcome.audio);
}

function FishModelsTab() {
  const config = useEngineConfig().config;
  const configured = Boolean(config?.providers?.fish?.configured);
  const store = useVoices();
  const toast = useToast();
  const player = useSamplePlayer<string>();
  const models = usePagedModels(useCallback((page: number) => listMyFishModels(page), []), configured);
  const [deleting, setDeleting] = useState<FishModel | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletingBusy(true);
    try {
      await deleteFishModel(deleting._id);
      // 同时解除本地音色与这个模型的关联，否则下次合成仍会指向一个已经不存在的模型
      for (const voice of store.voices.filter((item) => item.fishModelId === deleting._id)) {
        await patchVoice(voice.id, { fishModelId: undefined });
      }
      toast.success(`已删除 Fish 模型「${deleting.title}」`);
      setDeleting(null);
      models.refresh();
    } catch (err) {
      toast.error(`删除失败：${describeError(err).detail}`);
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {!configured && (
        <Alert tone="warning" title="Fish 尚未配置密钥">
          配置 FISH_API_KEY 后才能读取和管理 Fish 模型。
        </Alert>
      )}

      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-faint">这里的模型存在你的 Fish 账号下。“我的音色”第一次在 Fish 上使用时自动创建的模型也会出现在这里。</p>
        {configured && (
          <IconButton label="刷新" disabled={models.status === 'running'} onClick={() => void models.refresh()}>
            <RefreshCw className={cn('size-4', models.status === 'running' && 'animate-spin')} aria-hidden />
          </IconButton>
        )}
      </div>

      {models.status === 'running' && models.items.length === 0 && (
        <p className="flex items-center gap-1.5 text-xs text-faint">
          <Spinner />
          正在读取…
        </p>
      )}
      {models.status === 'error' && <ErrorBar error={models.error} onRetry={() => void models.refresh()} />}
      {models.status === 'done' && models.items.length === 0 && (
        <EmptyState
          icon={<Server className="size-5" aria-hidden />}
          title="还没有 Fish 模型"
          description="在“克隆音色”里保存一个样本后点“立即创建 Fish 模型”，或者直接在工作台里用本地音色合成（会自动建模）。也可以到公开音色库挑选现成的。"
          action={<Button onClick={() => navigate('voices', { tab: 'public' })}>去公开音色库</Button>}
        />
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {models.items.map((model) => (
          <ModelCard
            key={model._id}
            model={model}
            player={player}
            actions={
              <>
                <Button
                  size="sm"
                  icon={<Play className="size-3.5" aria-hidden />}
                  loading={player.loadingKey === model._id}
                  disabled={model.state !== 'trained' || auditionDisabled(player, model._id, configured)}
                  onClick={() => void player.load(model._id, (signal) => fishModelAudition(model, signal))}
                >
                  试听
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<ArrowRight className="size-3.5" aria-hidden />}
                  disabled={model.state !== 'trained'}
                  onClick={() => navigate('studio', { provider: 'fish', kind: 'fish-model', id: model._id, name: model.title })}
                >
                  用于合成
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="hover:text-danger"
                  icon={<Trash2 className="size-3.5" aria-hidden />}
                  onClick={() => setDeleting(model)}
                >
                  删除
                </Button>
              </>
            }
          />
        ))}
      </div>

      {models.status === 'done' && models.hasMore && (
        <div className="flex justify-center">
          <Button onClick={() => void models.loadMore()}>加载更多</Button>
        </div>
      )}

      <ConfirmDialog
        open={deleting !== null}
        title="删除 Fish 模型"
        message={
          deleting
            ? `确定从 Fish 账号里删除模型「${deleting.title}」吗？删除后无法恢复；关联它的本地音色会在下次使用时重新建模。`
            : ''
        }
        confirmLabel="删除"
        danger
        busy={deletingBusy}
        onConfirm={() => void confirmDelete()}
        onClose={() => setDeleting(null)}
      />
    </div>
  );
}

// ------------------------------------------------------------------ 公开音色库

function PublicLibraryTab() {
  const config = useEngineConfig().config;
  const configured = Boolean(config?.providers?.fish?.configured);
  const player = useSamplePlayer<string>();
  const [keyword, setKeyword] = useState('');
  const query = useDebouncedValue(keyword.trim(), 350);
  const models = usePagedModels(useCallback((page: number) => searchPublicFishModels(query, page), [query]), configured);

  return (
    <div className="space-y-4">
      {!configured && (
        <Alert tone="warning" title="Fish 尚未配置密钥">
          配置 FISH_API_KEY 后才能检索公开音色库。
        </Alert>
      )}

      <div className="relative max-w-xl">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
        <Input
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
          placeholder="搜索音色名称、描述或标签，例如 narrator、female、中文"
          className="pl-9"
          aria-label="搜索公开音色库"
        />
      </div>

      {models.status === 'running' && models.items.length === 0 && (
        <p className="flex items-center gap-1.5 text-xs text-faint">
          <Spinner />
          正在检索…
        </p>
      )}
      {models.status === 'error' && <ErrorBar error={models.error} onRetry={() => void models.refresh()} />}
      {models.status === 'done' && models.items.length === 0 && (
        <EmptyState icon={<Search className="size-5" aria-hidden />} title="没有找到匹配的音色" description="换个关键词试试，英文关键词的结果通常更多。" />
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {models.items.map((model) => {
          const sampleUrl = model.samples?.[0]?.audio;
          return (
            <ModelCard
              key={model._id}
              model={model}
              player={player}
              actions={
                <>
                  <Button
                    size="sm"
                    icon={<Play className="size-3.5" aria-hidden />}
                    disabled={!sampleUrl}
                    title={sampleUrl ? '播放官方示例音频' : '这个音色没有示例音频'}
                    onClick={() => {
                      if (sampleUrl) player.show(model._id, sampleUrl);
                    }}
                  >
                    试听
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<ArrowRight className="size-3.5" aria-hidden />}
                    disabled={model.state !== 'trained'}
                    onClick={() => navigate('studio', { provider: 'fish', kind: 'fish-model', id: model._id, name: model.title })}
                  >
                    用于合成
                  </Button>
                </>
              }
            />
          );
        })}
      </div>

      {models.status === 'done' && models.hasMore && (
        <div className="flex justify-center">
          <Button onClick={() => void models.loadMore()}>加载更多</Button>
        </div>
      )}
      {models.status === 'done' && !models.hasMore && models.items.length > 0 && models.windowLimited && (
        <p className="text-center text-xs text-faint">Fish 只开放排名靠前的一部分公开音色，缩小关键词范围可以看到更多结果。</p>
      )}
    </div>
  );
}
