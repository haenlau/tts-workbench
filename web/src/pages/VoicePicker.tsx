import { useCallback, useEffect, useState } from 'react';
import { Pause, Play, Search } from 'lucide-react';
import { useEngineConfig } from '../api/config';
import { playTrack, togglePlay, usePlayer } from '../audio/player';
import { ErrorBar } from '../components/ErrorBar';
import { Dialog } from '../components/Dialog';
import { ProviderDot } from '../components/ProviderBadge';
import { VoiceOrb } from '../components/VoiceOrb';
import { previewTrackId, useVoicePreview } from '../components/voicePreview';
import { Button, Input, Segmented, Spinner } from '../components/ui';
import { cn } from '../lib/cn';
import { formatCount, formatDuration } from '../lib/format';
import { useAsyncTask, useDebouncedValue, type AsyncTaskState } from '../lib/hooks';
import { navigate } from '../lib/router';
import {
  PUBLIC_LANGUAGE_GROUPS,
  languageLabel,
  listMyFishModels,
  publicGroupOf,
  searchPublicFishModels,
  type FishModelPage,
  type PublicLanguageGroup,
} from '../providers/fish';
import { MIMO_PRESETS, PROVIDER_NAMES } from '../providers/presets';
import type { ProviderId, VoiceRef } from '../providers/types';
import { useVoices } from '../storage/voices';

// Fish 是优先引擎：分组和筛选范围的顺序都是 我的音色 → Fish 模型 → 公开音色库 → MiMo 预置
type Scope = 'all' | 'mine' | 'fish' | 'public' | 'presets';

interface Option {
  voice: VoiceRef;
  meta: string[];
  /** 选中后应该切到的引擎；null 表示两家引擎都能用，沿用当前引擎。 */
  engine: ProviderId | null;
  /** Fish 公开音色库自带的示例音频，可以直接播。 */
  sampleUrl?: string;
  /** 不能选用的原因。 */
  disabled?: string;
}

interface Section {
  /** 属于哪个筛选范围。 */
  scope: Exclude<Scope, 'all'>;
  id: string;
  title: string;
  options: Option[];
  /** 已经由接口按关键词筛过，界面上不再筛一遍（接口还会匹配描述和标签）。 */
  serverFiltered?: boolean;
  /** 这一组的数据来自接口时的读取状态；本地音色和 MiMo 预置没有。 */
  remote?: { status: AsyncTaskState<unknown>['status']; error: unknown; reload: () => void };
  /** 这一组为空时的说明。 */
  emptyText?: string;
}

const SCOPES: Array<{ value: Scope; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'mine', label: '我的音色' },
  { value: 'fish', label: 'Fish 模型' },
  { value: 'public', label: '公开音色库' },
  { value: 'presets', label: 'MiMo 预置' },
];

/** 弹窗里公开音色库的每种语言最多先列这么多，要翻全部去音色库。 */
const PUBLIC_LIMIT = 8;

const languagesOf = (list?: string[]): string => (list?.length ? list.map(languageLabel).join(' / ') : '语言未知');

/** 公开音色库里的一种语言：弹窗打开、或者关键词变了，就读第一页。 */
function usePublicGroup(group: PublicLanguageGroup, query: string, enabled: boolean) {
  const task = useAsyncTask<FishModelPage>();
  const { run } = task;
  const load = useCallback(() => run(() => searchPublicFishModels(query, 1, group.language ?? undefined)), [run, query, group]);
  useEffect(() => {
    if (enabled) void load();
  }, [enabled, load]);
  return { task, reload: load };
}

export function VoicePickerDialog({
  open,
  onClose,
  current,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  current: VoiceRef | null;
  /** 选中后回传。engine 是这个音色应该搭配的引擎；本地音色两家都能用，回传 null 表示沿用当前引擎。 */
  onPick: (voice: VoiceRef, engine: ProviderId | null) => void;
}) {
  const config = useEngineConfig().config;
  const store = useVoices();
  const player = usePlayer();
  const preview = useVoicePreview();
  const mimoReady = Boolean(config?.providers?.mimo?.configured);
  const fishReady = Boolean(config?.providers?.fish?.configured);
  const [keyword, setKeyword] = useState('');
  const [scope, setScope] = useState<Scope>('all');
  const query = useDebouncedValue(keyword.trim().toLowerCase(), 250);

  const myModels = useAsyncTask<FishModelPage>();
  const { run: loadMine } = myModels;
  // Fish 的几份列表只在对应分组可能露出来的时候才去读接口
  const showMine = scope === 'all' || scope === 'fish';
  const showPublic = scope === 'all' || scope === 'public';
  const [zhGroup, jaGroup, enGroup, otherGroup] = PUBLIC_LANGUAGE_GROUPS;
  const needPublic = open && fishReady && showPublic;
  const publicZh = usePublicGroup(zhGroup, query, needPublic);
  const publicJa = usePublicGroup(jaGroup, query, needPublic);
  const publicEn = usePublicGroup(enGroup, query, needPublic);
  const publicOther = usePublicGroup(otherGroup, query, needPublic);

  useEffect(() => {
    if (open && fishReady && showMine) void loadMine(() => listMyFishModels(1));
  }, [open, fishReady, showMine, loadMine]);

  /** 试听 ID 和播放器里的轨道 ID 保持一致，这样正在发声的那一个能显示成暂停键。 */
  const trackIdOf = (option: Option): string =>
    option.sampleUrl ? `fish-sample:${option.voice.id}` : previewTrackId(option.voice);

  const publicSection = (group: PublicLanguageGroup, loaded: { task: AsyncTaskState<FishModelPage>; reload: () => void }): Section => ({
    scope: 'public',
    id: `public-${group.id}`,
    title: `公开音色库 · ${group.label}`,
    serverFiltered: true,
    remote: { status: loaded.task.status, error: loaded.task.error, reload: () => void loaded.reload() },
    emptyText: `没有${group.label}音色匹配这个关键词，去音色库可以翻全部。`,
    options: (loaded.task.data?.items ?? [])
      // “其他语言”的查询不带语言条件，返回里混着前三组的音色，按归属筛掉
      .filter((item) => group.language !== null || publicGroupOf(item) === 'other')
      .slice(0, PUBLIC_LIMIT)
      .map((item) => ({
        voice: { kind: 'fish-model' as const, id: item._id, name: item.title },
        meta: [
          languagesOf(item.languages),
          item.author?.nickname ?? '',
          typeof item.task_count === 'number' ? `使用 ${formatCount(item.task_count)} 次` : '',
        ].filter(Boolean),
        engine: 'fish' as const,
        sampleUrl: item.samples?.[0]?.audio,
        disabled: item.state === 'trained' ? undefined : `模型状态：${item.state}`,
      })),
  });

  const sections: Section[] = [
    {
      scope: 'mine',
      id: 'mine',
      title: '我的音色',
      options: store.voices
        .filter((item) => !query || `${item.name} ${item.description}`.toLowerCase().includes(query))
        .map((item) => ({
          voice: { kind: item.kind, id: item.id, name: item.name, fishModelId: item.fishModelId },
          meta: [
            item.kind === 'sample' ? '克隆音色' : '设计音色',
            item.durationMs > 0 ? formatDuration(item.durationMs) : '',
            '两家引擎通用',
          ].filter(Boolean),
          engine: null,
        })),
    },
    {
      scope: 'fish',
      id: 'fish',
      title: '我的 Fish 模型',
      options: (myModels.data?.items ?? []).map((item) => ({
        voice: { kind: 'fish-model' as const, id: item._id, name: item.title },
        meta: [languagesOf(item.languages), item.visibility === 'public' ? '公开' : '私有'],
        engine: 'fish' as const,
        disabled: item.state === 'trained' ? undefined : `模型状态：${item.state}`,
      })),
      remote: { status: myModels.status, error: myModels.error, reload: () => void loadMine(() => listMyFishModels(1)) },
      emptyText: '还没有 Fish 模型。用“我的音色”在 Fish 上合成时会自动创建。',
    },
    publicSection(zhGroup, publicZh),
    publicSection(jaGroup, publicJa),
    publicSection(enGroup, publicEn),
    publicSection(otherGroup, publicOther),
    {
      scope: 'presets',
      id: 'presets',
      title: 'MiMo 预置音色',
      options: MIMO_PRESETS.filter((item) => !query || `${item.name} ${item.id}`.toLowerCase().includes(query)).map((item) => ({
        voice: { kind: 'preset' as const, id: item.id, name: item.name },
        meta: [[item.gender, item.lang === 'zh' ? '中文' : '英文'].filter(Boolean).join(' · ') || '默认音色', '仅 MiMo'],
        engine: 'mimo' as const,
      })),
    },
  ];

  const visible = sections.filter((section) => scope === 'all' || section.scope === scope);

  const audition = (option: Option) => {
    if (option.sampleUrl) {
      const id = `fish-sample:${option.voice.id}`;
      if (player.currentId === id) togglePlay();
      else {
        playTrack({
          id,
          title: option.voice.name,
          subtitle: 'Fish Audio · 公开音色库示例',
          provider: 'fish',
          url: option.sampleUrl,
        });
      }
      return;
    }
    void preview.toggle(option.voice);
  };

  const canAudition = (option: Option): boolean => {
    if (option.disabled) return false;
    if (option.sampleUrl) return true;
    if (option.engine === 'mimo') return mimoReady;
    if (option.engine === 'fish') return fishReady;
    return true;
  };

  const auditionTitle = (option: Option): string => {
    if (option.disabled) return option.disabled;
    if (option.sampleUrl) return '播放这个音色自带的示例音频';
    if (option.engine === 'mimo' && !mimoReady) return 'MiMo 尚未配置密钥';
    if (option.engine === 'fish' && !fishReady) return 'Fish Audio 尚未配置密钥';
    if (option.engine === null) return '播放保存的样本音频';
    return '用一句示例文本实时合成（消耗合成额度）';
  };

  const goTo = (tab: 'clone' | 'design') => {
    onClose();
    navigate('voices', { tab });
  };

  const goToLibrary = () => {
    onClose();
    navigate('voices', { tab: 'discover', sub: 'public' });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title="选择音色"
      description="选中后会切到对应的引擎。克隆和设计出来的音色两家引擎都能用，会沿用当前引擎。"
      footer={
        <>
          <Button variant="ghost" onClick={() => goTo('clone')}>
            去音色库管理
          </Button>
          <Button variant="primary" onClick={onClose}>
            完成
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <Input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索音色名称或描述"
            aria-label="搜索音色"
            className="pl-9"
          />
        </div>
        <div className="overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Segmented compact value={scope} onChange={setScope} options={SCOPES} className="w-max sm:flex sm:w-full sm:[&_button]:flex-1" />
        </div>

        <div className="max-h-[52vh] space-y-4 overflow-y-auto pr-1">
          {visible.map((section) => {
            const remote = section.remote ?? null;
            return (
              <section key={section.id} className="space-y-1">
                <h3 className="px-2.5 text-xs font-semibold tracking-wide text-faint">{section.title}</h3>

                {remote && !fishReady && (
                  <p className="px-2.5 text-xs leading-relaxed text-faint">配置 FISH_API_KEY 后可以在这里挑选 Fish 的音色。</p>
                )}
                {remote && fishReady && remote.status === 'running' && (
                  <p className="flex items-center gap-1.5 px-2.5 text-xs text-faint">
                    <Spinner />
                    正在读取…
                  </p>
                )}
                {remote && fishReady && remote.status === 'error' && <ErrorBar error={remote.error} onRetry={remote.reload} />}
                {remote && fishReady && remote.status === 'done' && section.options.length === 0 && (
                  <p className="px-2.5 text-xs leading-relaxed text-faint">{section.emptyText}</p>
                )}

                {section.id === 'mine' && !store.loaded && !store.error && (
                  <p className="flex items-center gap-1.5 px-2.5 text-xs text-faint">
                    <Spinner />
                    正在读取…
                  </p>
                )}
                {section.id === 'mine' && store.error && <ErrorBar error={store.error} />}
                {section.id === 'mine' && store.loaded && !store.error && store.voices.length === 0 && (
                  <div className="flex flex-wrap items-center gap-2 px-2.5 py-1 text-xs text-faint">
                    还没有自己的音色。
                    <Button size="sm" onClick={() => goTo('clone')}>
                      去克隆
                    </Button>
                    <Button size="sm" onClick={() => goTo('design')}>
                      去设计
                    </Button>
                  </div>
                )}

                {section.options.length > 0 && (
                  <ul className="space-y-0.5">
                    {section.options.map((option) => {
                      const trackId = trackIdOf(option);
                      const selected =
                        current !== null && current.kind === option.voice.kind && current.id === option.voice.id;
                      return (
                        <OptionRow
                          key={`${option.voice.kind}:${option.voice.id}`}
                          option={option}
                          selected={selected}
                          loading={preview.loadingId === trackId}
                          playing={preview.playingId === trackId || (player.playing && player.currentId === trackId)}
                          canAudition={canAudition(option)}
                          auditionTitle={auditionTitle(option)}
                          onPick={() => onPick(option.voice, option.engine)}
                          onAudition={() => audition(option)}
                        />
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}

          {showPublic && (
            <div className="flex justify-center pt-1">
              <Button size="sm" variant="ghost" onClick={goToLibrary}>
                公开音色库还有更多，去音色库按语言翻看 →
              </Button>
            </div>
          )}
        </div>

        {preview.error !== null && preview.loadingId === null && <ErrorBar error={preview.error} />}
      </div>
    </Dialog>
  );
}

function OptionRow({
  option,
  selected,
  loading,
  playing,
  canAudition,
  auditionTitle,
  onPick,
  onAudition,
}: {
  option: Option;
  selected: boolean;
  loading: boolean;
  playing: boolean;
  canAudition: boolean;
  auditionTitle: string;
  onPick: () => void;
  onAudition: () => void;
}) {
  const disabled = Boolean(option.disabled);
  return (
    <li className={cn('flex items-center gap-2 rounded-xl pr-2 pl-2.5 transition-colors', !disabled && 'hover:bg-surface-2', disabled && 'opacity-50')}>
      <button
        type="button"
        disabled={disabled}
        title={option.disabled}
        aria-pressed={selected}
        onClick={onPick}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2 text-left focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
      >
        <VoiceOrb seed={`${option.voice.kind}:${option.voice.id}`} size={36} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-sm font-medium text-ink">{option.voice.name}</span>
            {selected && (
              <span className="shrink-0 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent">当前</span>
            )}
          </span>
          <span className="block truncate text-xs text-faint">{option.meta.join(' · ')}</span>
        </span>
      </button>
      <span className="hidden shrink-0 items-center gap-1.5 text-[11px] text-faint sm:flex">
        {option.engine ? (
          <>
            <ProviderDot provider={option.engine} />
            {PROVIDER_NAMES[option.engine]}
          </>
        ) : (
          '两家通用'
        )}
      </span>
      <button
        type="button"
        aria-label={playing ? '暂停试听' : '试听'}
        title={auditionTitle}
        disabled={!canAudition}
        onClick={onAudition}
        className="flex size-8 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-ink transition-transform hover:bg-surface-3 active:scale-95 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-40"
      >
        {loading ? (
          <Spinner />
        ) : playing ? (
          <Pause className="size-3 fill-current" aria-hidden />
        ) : (
          <Play className="ml-0.5 size-3 fill-current" aria-hidden />
        )}
      </button>
    </li>
  );
}
