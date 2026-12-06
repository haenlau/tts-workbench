import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Library, Pencil, Pause, Play, RefreshCw, Search, Server, Sparkles, Trash2 } from 'lucide-react';
import { useEngineConfig } from '../api/config';
import { playTrack, togglePlay, usePlayer } from '../audio/player';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { ErrorBar } from '../components/ErrorBar';
import { useToast } from '../components/Toast';
import { VoiceOrb } from '../components/VoiceOrb';
import { previewTrackId, useVoicePreview } from '../components/voicePreview';
import { Alert, Badge, Button, Card, EmptyState, Field, IconButton, Input, Segmented, Spinner, Tabs, Textarea } from '../components/ui';
import { cn } from '../lib/cn';
import { describeError } from '../lib/errors';
import { formatBytes, formatCount, formatDateTime, formatDuration, parseServerTime } from '../lib/format';
import { useDebouncedValue } from '../lib/hooks';
import { navigate, useRoute } from '../lib/router';
import {
  PUBLIC_LANGUAGE_GROUPS,
  deleteFishModel,
  languageLabel,
  listMyFishModels,
  publicGroupOf,
  searchPublicFishModels,
  type FishModel,
  type FishModelPage,
  type PublicLanguageGroup,
} from '../providers/fish';
import { MIMO_PRESETS } from '../providers/presets';
import type { VoiceRef } from '../providers/types';
import type { LocalVoice } from '../storage/db';
import { patchVoice, removeVoice, useVoices } from '../storage/voices';
import { ClonePanel } from './Clone';
import { DesignPanel } from './Design';

type TabId = 'discover' | 'clone' | 'design';
type DiscoverSub = 'presets' | 'public';

interface View {
  tab: TabId;
  sub: DiscoverSub;
}

const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'discover', label: '发现音色' },
  { id: 'clone', label: '我的克隆' },
  { id: 'design', label: 'AI 设计' },
];

/** “发现音色”默认打开哪一边。Fish 是优先引擎，所以先看 Fish 公开音色库。 */
const DEFAULT_SUB: DiscoverSub = 'public';

/**
 * 解析地址参数。旧版把 MiMo 预置 / 我的音色 / Fish 模型 / 公开音色库做成四个分页，
 * 这些旧地址（#/voices?tab=…）现在也都要能打开。
 */
function resolveView(params: URLSearchParams | null): View {
  const tab = params?.get('tab');
  if (tab === 'clone' || tab === 'mine' || tab === 'fish') return { tab: 'clone', sub: DEFAULT_SUB };
  if (tab === 'design') return { tab: 'design', sub: DEFAULT_SUB };
  if (tab === 'public') return { tab: 'discover', sub: 'public' };
  return { tab: 'discover', sub: params?.get('sub') === 'presets' ? 'presets' : DEFAULT_SUB };
}

export function VoicesPage() {
  const route = useRoute();
  const store = useVoices();
  const [view, setView] = useState<View>(() => resolveView(route.page === 'voices' ? route.params : null));

  // 站内其它位置通过 #/voices?tab=… 指定打开哪个分页
  useEffect(() => {
    if (route.page === 'voices') setView(resolveView(route.params));
  }, [route]);

  // 分页写进地址，刷新后还停在同一页
  const openTab = (tab: TabId) => navigate('voices', { tab });
  const openSub = (sub: DiscoverSub) => navigate('voices', { tab: 'discover', sub });

  return (
    <div className="space-y-5">
      <header>
        <h2 className="type-page-title text-[24px] leading-tight text-ink">音色库</h2>
        <p className="mt-1.5 text-sm leading-relaxed text-faint">
          挑一个现成的音色，克隆你自己的声音，或者用一句话设计一个新音色。克隆和设计出来的音色在两家引擎上通用。
        </p>
      </header>

      <Tabs
        tabs={TABS.map((tab) => (tab.id === 'clone' ? { ...tab, count: store.voices.length } : tab))}
        value={view.tab}
        onChange={openTab}
      />

      {view.tab === 'discover' && (
        <div className="space-y-4">
          <Segmented
            value={view.sub}
            onChange={openSub}
            options={[
              { value: 'public', label: 'Fish 公开音色库' },
              { value: 'presets', label: 'MiMo 预置音色' },
            ]}
          />
          {view.sub === 'presets' ? <PresetSection /> : <PublicLibrarySection />}
        </div>
      )}
      {view.tab === 'clone' && <CloneTab />}
      {view.tab === 'design' && <DesignPanel />}
    </div>
  );
}

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h3 className="type-section-title text-[16px] text-ink">{title}</h3>
      <p className="mt-0.5 text-xs leading-relaxed text-faint">{description}</p>
    </div>
  );
}

/** 把一个音色的试听按钮和全局播放器连起来：正在放的就是它时显示成暂停。 */
function AuditionButton({
  preview,
  voice,
  disabled = false,
  title,
  label = '试听',
}: {
  preview: ReturnType<typeof useVoicePreview>;
  voice: VoiceRef;
  disabled?: boolean;
  title?: string;
  label?: string;
}) {
  const id = previewTrackId(voice);
  const active = preview.playingId === id;
  return (
    <Button
      size="sm"
      icon={active ? <Pause className="size-3.5 fill-current" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
      loading={preview.loadingId === id}
      // 同一时刻只合成一条试听
      disabled={disabled || (preview.loadingId !== null && preview.loadingId !== id)}
      title={title}
      onClick={() => void preview.toggle(voice)}
    >
      {active ? '暂停' : label}
    </Button>
  );
}

/** 公开音色库的音色自带示例音频，直接在播放器里放，不消耗额度。 */
function SampleButton({ model }: { model: FishModel }) {
  const { currentId, playing } = usePlayer();
  const trackId = `fish-sample:${model._id}`;
  const url = model.samples?.[0]?.audio;
  const active = currentId === trackId;

  return (
    <Button
      size="sm"
      icon={active && playing ? <Pause className="size-3.5 fill-current" aria-hidden /> : <Play className="size-3.5" aria-hidden />}
      disabled={!url}
      title={url ? '播放这个音色自带的示例音频' : '这个音色没有示例音频'}
      onClick={() => {
        if (!url) return;
        if (active) {
          togglePlay();
          return;
        }
        playTrack({ id: trackId, title: model.title, subtitle: 'Fish Audio · 公开音色库示例', provider: 'fish', url });
      }}
    >
      {active && playing ? '暂停' : '试听'}
    </Button>
  );
}

function ModelCard({
  name,
  seed,
  meta,
  description,
  tags,
  actions,
}: {
  name: string;
  seed: string;
  meta: string[];
  description?: string;
  tags?: string[];
  actions: ReactNode;
}) {
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-start gap-3">
        <VoiceOrb seed={seed} size={44} />
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-ink" title={name}>
            {name}
          </p>
          {meta.length > 0 && <p className="mt-0.5 truncate text-xs text-faint">{meta.join(' · ')}</p>}
        </div>
      </div>
      {description && <p className="line-clamp-3 text-xs leading-relaxed break-words text-muted">{description}</p>}
      {tags && tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {tags.slice(0, 6).map((tag) => (
            <Badge key={tag}>{tag}</Badge>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">{actions}</div>
    </Card>
  );
}

// ------------------------------------------------------------------ 发现音色

function PresetSection() {
  const config = useEngineConfig().config;
  const preview = useVoicePreview();
  const configured = Boolean(config?.providers?.mimo?.configured);

  return (
    <div className="space-y-4">
      {!configured && (
        <Alert tone="warning" title="MiMo 尚未配置密钥">
          预置音色可以浏览，但试听和合成都需要可用的 MiMo 密钥。
        </Alert>
      )}
      {preview.error !== null && preview.loadingId === null && <ErrorBar error={preview.error} />}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {MIMO_PRESETS.map((preset) => {
          const voice: VoiceRef = { kind: 'preset', id: preset.id, name: preset.name };
          return (
            <ModelCard
              key={preset.id}
              name={preset.name}
              seed={`preset:${preset.id}`}
              meta={[[preset.gender, preset.lang === 'zh' ? '中文' : '英文'].filter(Boolean).join(' · ') || '默认音色', '仅 MiMo']}
              actions={
                <>
                  <AuditionButton
                    preview={preview}
                    voice={voice}
                    disabled={!configured}
                    title={configured ? '用一句示例文本实时合成（消耗合成额度）' : 'MiMo 尚未配置密钥'}
                  />
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<ArrowRight className="size-3.5" aria-hidden />}
                    onClick={() => navigate('studio', { provider: 'mimo', kind: 'preset', id: preset.id, name: preset.name })}
                  >
                    用于合成
                  </Button>
                </>
              }
            />
          );
        })}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ 我的克隆

function CloneTab() {
  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
      <section className="min-w-0 space-y-8">
        <div className="space-y-3">
          <SectionHeading title="我的音色" description="克隆和设计出来的音色保存在这台浏览器里，两家引擎都能用。" />
          <MineSection />
        </div>
        <div className="space-y-3">
          <SectionHeading
            title="我的 Fish 模型"
            description="存在你的 Fish 账号下。“我的音色”第一次在 Fish 上使用时自动创建的模型，也会出现在这里。"
          />
          <FishModelsSection />
        </div>
      </section>
      <aside className="min-w-0">
        <ClonePanel />
      </aside>
    </div>
  );
}

function MineSection() {
  const store = useVoices();
  const toast = useToast();
  const preview = useVoicePreview();
  const [editing, setEditing] = useState<LocalVoice | null>(null);
  const [deleting, setDeleting] = useState<LocalVoice | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeletingBusy(true);
    try {
      await removeVoice(deleting.id);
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
            <Button variant="ghost" icon={<Sparkles className="size-4" aria-hidden />} onClick={() => navigate('voices', { tab: 'design' })}>
              去 AI 设计
            </Button>
          }
        />
      )}

      <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
        {store.voices.map((voice) => {
          const voiceRef: VoiceRef = { kind: voice.kind, id: voice.id, name: voice.name, fishModelId: voice.fishModelId };
          return (
            <Card key={voice.id} className="space-y-3 p-4">
              <div className="flex items-start gap-3">
                <VoiceOrb seed={`${voice.kind}:${voice.id}`} size={44} glow />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-semibold text-ink" title={voice.name}>
                    {voice.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-faint">
                    {voice.kind === 'sample' ? '克隆音色' : '设计音色'} ·{' '}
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
                {voice.fishModelId ? 'Fish 已建模' : 'Fish 首次使用时自动建模'}
              </Badge>

              <div className="flex flex-wrap gap-2">
                <AuditionButton preview={preview} voice={voiceRef} label="试听样本" title="播放保存的样本音频" />
                <Button
                  size="sm"
                  variant="primary"
                  icon={<ArrowRight className="size-3.5" aria-hidden />}
                  onClick={() => navigate('studio', { kind: voice.kind, id: voice.id })}
                >
                  用于合成
                </Button>
              </div>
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
            ? `确定删除「${deleting.name}」吗？样本音频会从这台浏览器里移除；已经创建的 Fish 模型不受影响，可以在下方的“我的 Fish 模型”里单独删除。`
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

/** 卡片标题下的一行来源信息。withDate 为 true 时带上创建时间（自己的模型才有意义）。 */
function modelMeta(model: FishModel, withDate: boolean): string[] {
  const created = parseServerTime(model.created_at);
  return [
    model.author?.nickname,
    withDate && created !== null ? formatDateTime(created) : '',
    model.languages?.length ? model.languages.map(languageLabel).join(' / ') : '',
    typeof model.task_count === 'number' ? `使用 ${formatCount(model.task_count)} 次` : '',
  ].filter((item): item is string => item !== undefined && item !== '');
}

function FishModelsSection() {
  const config = useEngineConfig().config;
  const store = useVoices();
  const toast = useToast();
  const preview = useVoicePreview();
  const configured = Boolean(config?.providers?.fish?.configured);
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

      {configured && (
        <div className="flex justify-end">
          <IconButton label="刷新" disabled={models.status === 'running'} onClick={() => void models.refresh()}>
            <RefreshCw className={cn('size-4', models.status === 'running' && 'animate-spin')} aria-hidden />
          </IconButton>
        </div>
      )}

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
          description="用“我的音色”里的克隆音色在 Fish 上合成时会自动建模，也可以到公开音色库挑选现成的。"
          action={<Button onClick={() => navigate('voices', { tab: 'discover', sub: 'public' })}>去公开音色库</Button>}
        />
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {models.items.map((model) => {
          const ready = model.state === 'trained';
          const voice: VoiceRef = { kind: 'fish-model', id: model._id, name: model.title };
          return (
            <ModelCard
              key={model._id}
              name={model.title}
              seed={`fish-model:${model._id}`}
              meta={modelMeta(model, true)}
              description={model.description}
              tags={model.tags}
              actions={
                <>
                  <AuditionButton
                    preview={preview}
                    voice={voice}
                    disabled={!ready}
                    title={ready ? '用一句示例文本实时合成（消耗合成额度）' : `模型状态：${model.state}`}
                  />
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<ArrowRight className="size-3.5" aria-hidden />}
                    disabled={!ready}
                    onClick={() => navigate('studio', { provider: 'fish', kind: 'fish-model', id: model._id, name: model.title })}
                  >
                    用于合成
                  </Button>
                  <Button size="sm" variant="ghost" className="hover:text-danger" icon={<Trash2 className="size-3.5" aria-hidden />} onClick={() => setDeleting(model)}>
                    删除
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

/**
 * 公开音色库里的一种语言，各自翻页。
 * 接口不带条件时默认按热度排，几乎全是英语和西语音色，所以按语言分别取，才能做到中文在前。
 */
function PublicLanguageGroupSection({
  group,
  query,
  configured,
}: {
  group: PublicLanguageGroup;
  query: string;
  configured: boolean;
}) {
  const models = usePagedModels(
    useCallback((page: number) => searchPublicFishModels(query, page, group.language ?? undefined), [query, group.language]),
    configured,
  );
  // “其他语言”那组的查询不带语言条件，返回里混着前三组的音色，按归属筛掉
  const items = group.language ? models.items : models.items.filter((model) => publicGroupOf(model) === 'other');
  const empty = query ? `没有匹配这个关键词的${group.label}音色。` : `暂时没有可用的${group.label}音色。`;

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">{group.label}</h3>
        {items.length > 0 && <span className="text-xs tabular-nums text-faint">已显示 {items.length} 个</span>}
      </div>

      {models.status === 'running' && models.items.length === 0 && (
        <p className="flex items-center gap-1.5 text-xs text-faint">
          <Spinner />
          正在检索…
        </p>
      )}
      {models.status === 'error' && <ErrorBar error={models.error} onRetry={() => void models.refresh()} />}
      {models.status === 'done' && items.length === 0 && (
        <p className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-xs text-faint">{empty}</p>
      )}

      {items.length > 0 && (
        <div className="grid gap-3 lg:grid-cols-2">
          {items.map((model) => (
            <ModelCard
              key={model._id}
              name={model.title}
              seed={`fish-model:${model._id}`}
              meta={modelMeta(model, false)}
              description={model.description}
              tags={model.tags}
              actions={
                <>
                  <SampleButton model={model} />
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
          ))}
        </div>
      )}

      {models.status === 'done' && models.hasMore && (
        <div className="flex justify-end">
          <Button onClick={() => void models.loadMore()}>加载更多{group.label}音色</Button>
        </div>
      )}
      {models.status === 'done' && !models.hasMore && models.items.length > 0 && models.windowLimited && (
        <p className="text-right text-xs text-faint">Fish 只开放排名靠前的一部分{group.label}音色，用关键词搜索可以看到更多。</p>
      )}
    </section>
  );
}

function PublicLibrarySection() {
  const config = useEngineConfig().config;
  const [keyword, setKeyword] = useState('');
  const query = useDebouncedValue(keyword.trim(), 350);
  const configured = Boolean(config?.providers?.fish?.configured);

  return (
    <div className="space-y-5">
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

      {configured &&
        PUBLIC_LANGUAGE_GROUPS.map((group) => (
          <PublicLanguageGroupSection key={group.id} group={group} query={query} configured={configured} />
        ))}
    </div>
  );
}
