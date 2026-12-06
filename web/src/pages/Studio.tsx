import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AudioLines, ArrowLeftRight, Download, Mic, Pause, Play, Plus, Square, Star, X } from 'lucide-react';
import { useEngineConfig } from '../api/config';
import { downloadBlob } from '../audio/download';
import { playTrack, togglePlay, usePlayer } from '../audio/player';
import { historyTrackId, playHistoryEntry } from '../audio/tracks';
import { ConfirmDialog } from '../components/Dialog';
import { ErrorBar } from '../components/ErrorBar';
import { ProviderDot } from '../components/ProviderBadge';
import { useToast } from '../components/Toast';
import { VoiceOrb } from '../components/VoiceOrb';
import { Waveform } from '../components/Waveform';
import { GlassButton } from '../components/liquid-glass/glass-button';
import { GlassCard } from '../components/liquid-glass/glass-card';
import { GlassLens } from '../components/liquid-glass/glass-lens';
import {
  GlassPopover,
  GlassPopoverContent,
  GlassPopoverTrigger,
} from '../components/liquid-glass/glass-popover';
import {
  Alert,
  Button,
  FLOAT_GLASS_OPTICS,
  Field,
  GlassOptionSelect,
  IconButton,
  PROVIDER_BADGE_CLASS,
  SHELL_GLASS_OPTICS,
  Segmented,
  Slider,
  Spinner,
  Textarea,
} from '../components/ui';
import { previewTrackId, useVoicePreview } from '../components/voicePreview';
import { cn } from '../lib/cn';
import { estimateSpeechMs, formatBytes, formatDuration, formatElapsed, formatEstimate, truncate } from '../lib/format';
import { navigate, takeStashed, useRoute } from '../lib/router';
import { insertStyleTag } from '../lib/tags';
import { getProvider, voiceCompatibility } from '../providers';
import {
  AUDIO_FORMATS,
  FISH_MODELS,
  FISH_MP3_BITRATES,
  FISH_STYLE_PRESETS,
  FISH_STYLE_TAGS,
  FORMAT_LABELS,
  MIMO_PRESETS,
  MIMO_STYLE_PRESETS,
  MIMO_STYLE_TAGS,
  PROVIDER_NAMES,
  sampleRatesFor,
  type StylePreset,
} from '../providers/presets';
import type { AudioFormat, Mp3Bitrate, ProviderId, StyleTag, VoiceKind, VoiceRef } from '../providers/types';
import type { LocalVoice } from '../storage/db';
import { useHistory, type HistoryEntry } from '../storage/history';
import { useVoices } from '../storage/voices';
import {
  MIMO_SPEED_VALUE,
  applyReuse,
  applyRouteVoice,
  applyStylePreset,
  cancel,
  chooseVoice,
  clearTakes,
  clearText,
  dismissNotice,
  drainNotes,
  ensureEngineUsable,
  formatKHz,
  getStudio,
  mimoSpeedOf,
  retry,
  run,
  setDirector,
  setDirectorOn,
  setFishModel,
  setFormat,
  setMp3Bitrate,
  setSampleRate,
  setSpeed,
  setStyle,
  setText,
  switchEngine,
  toggleStar,
  useStudio,
  useStudioMounted,
  type Director,
  type Take,
} from '../studio/store';
import { VoicePickerDialog } from './VoicePicker';

type PanelTab = 'config' | 'recent';

const PANEL_TABS: Array<{ id: PanelTab; label: string }> = [
  { id: 'config', label: '声音配置' },
  { id: 'recent', label: '最近记录' },
];

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform);
const modKey = isMac ? '⌘' : 'Ctrl';
const shortcutLabel = isMac ? '⌘↵' : 'Ctrl ↵';

/** 操作栏上的三个快捷标签：给每种引擎挑三个最常用的，写法用的是各自文档里的语法。 */
function quickTags(tags: StyleTag[], wanted: Array<[label: string, source: string]>): StyleTag[] {
  return wanted.flatMap(([label, source]) => {
    const tag = tags.find((item) => item.label === source);
    return tag ? [{ ...tag, label }] : [];
  });
}

const QUICK_TAGS: Record<ProviderId, StyleTag[]> = {
  mimo: quickTags(MIMO_STYLE_TAGS, [
    ['停顿', '沉默片刻'],
    ['气口', '吸气'],
    ['轻笑', '轻笑'],
  ]),
  fish: quickTags(FISH_STYLE_TAGS, [
    ['停顿', '短停顿'],
    ['轻笑', '轻笑'],
    ['叹气', '叹气'],
  ]),
};

/** 当前音色卡片下面那行小字：只写我们确实知道的信息。 */
const present = (value: string | undefined): value is string => Boolean(value);

function voiceTags(voice: VoiceRef, localVoices: LocalVoice[]): string[] {
  if (voice.kind === 'preset') {
    const preset = MIMO_PRESETS.find((item) => item.id === voice.id);
    return [preset?.gender, preset?.lang === 'zh' ? '中文' : preset?.lang === 'en' ? '英文' : '', '预置音色'].filter(present);
  }
  if (voice.kind === 'fish-model') return ['Fish 模型', '仅 Fish Audio'];
  const local = localVoices.find((item) => item.id === voice.id);
  if (!local) return ['两家引擎通用'];
  return [
    local.kind === 'sample' ? '克隆音色' : '设计音色',
    local.durationMs > 0 ? formatDuration(local.durationMs) : '',
    '两家引擎通用',
  ].filter(present);
}

/**
 * 从某个时刻到现在过了多久，每 200ms 刷新一次，用来显示“已等待 N 秒”。
 */
function useRunningMs(since: number | null): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (since === null) return;
    const timer = window.setInterval(() => tick((value) => value + 1), 200);
    return () => window.clearInterval(timer);
  }, [since]);
  return since === null ? 0 : Math.max(0, performance.now() - since);
}

export function StudioPage() {
  const route = useRoute();
  const voiceStore = useVoices();
  const history = useHistory();
  const config = useEngineConfig().config;
  const toast = useToast();
  const player = usePlayer();
  const preview = useVoicePreview();
  const studio = useStudio();

  const [panelTab, setPanelTab] = useState<PanelTab>('config');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [confirmClearText, setConfirmClearText] = useState(false);
  const [confirmClearTakes, setConfirmClearTakes] = useState(false);

  const textRef = useRef<HTMLTextAreaElement | null>(null);

  useStudioMounted();

  const closePicker = useCallback(() => setPickerOpen(false), []);

  const { provider, voice, text, speed } = studio;
  const format = studio.formats[provider];
  const adapter = getProvider(provider);
  const configured = Boolean(config?.providers?.[provider]?.configured);
  const mimoReady = Boolean(config?.providers?.mimo?.configured);
  const fishReady = Boolean(config?.providers?.fish?.configured);
  const wantsSampleRate = provider === 'fish' && sampleRatesFor(format).length > 0;
  const busy = studio.busyProviders.length > 0;
  const elapsed = useRunningMs(studio.busySince);
  const charCount = text.replace(/\s/g, '').length;
  const hasText = text.trim().length > 0;

  const abReason = !voice
    ? '先选择一个音色'
    : !voiceCompatibility(voice, 'mimo').ok || !voiceCompatibility(voice, 'fish').ok
      ? 'A/B 对比要用克隆或设计出来的音色：预置音色只有 MiMo 能用，Fish 模型只有 Fish 能用'
      : !mimoReady || !fishReady
        ? 'A/B 对比需要两家引擎都配置密钥'
        : null;

  const generateReason = busy
    ? '正在合成…'
    : !voice
      ? '请先选择音色'
      : !hasText
        ? '请先输入文案'
        : !configured
          ? `${PROVIDER_NAMES[provider]} 还没有配置密钥`
          : null;

  const formatBadge =
    provider === 'fish' && format === 'mp3'
      ? `MP3 · ${studio.mp3Bitrate} kbps`
      : wantsSampleRate
        ? `${FORMAT_LABELS[format]} · ${formatKHz(studio.sampleRate)}`
        : FORMAT_LABELS[format];

  useEffect(() => {
    ensureEngineUsable();
  }, [config]);

  const notes = studio.notes;
  useEffect(() => {
    for (const note of drainNotes()) toast.info(note);
  }, [notes, toast]);

  useEffect(() => {
    if (route.page !== 'studio') return;
    const routeProvider = route.params.get('provider');
    const kind = route.params.get('kind') as VoiceKind | null;
    const id = route.params.get('id');
    if (routeProvider === 'mimo' || routeProvider === 'fish' || (kind && id)) {
      applyRouteVoice(routeProvider === 'mimo' || routeProvider === 'fish' ? routeProvider : null, kind, id, route.params.get('name'));
      window.history.replaceState(window.history.state, '', '#/studio');
    }
    const reuse = takeStashed<HistoryEntry>();
    if (reuse) applyReuse(reuse);
  }, [route]);

  const applyTag = useCallback((tag: StyleTag) => {
    const insertion = insertStyleTag(textRef.current, getStudio().text, tag);
    setText(insertion.value);
    setTagsOpen(false);
    requestAnimationFrame(() => {
      textRef.current?.focus();
      textRef.current?.setSelectionRange(insertion.caret, insertion.caret);
    });
  }, []);

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) return;
    event.preventDefault();
    if (generateReason !== null) return;
    run([provider]);
  };

  const playTake = (take: Take) => {
    if (player.currentId === take.id) togglePlay();
    else playTrack(take, studio.takes);
  };

  const downloadTake = (take: Take) => {
    if (take.blob && take.filename) downloadBlob(take.blob, take.filename);
  };

  const playRecent = async (entry: HistoryEntry) => {
    if (player.currentId === historyTrackId(entry.id)) {
      togglePlay();
      return;
    }
    const played = await playHistoryEntry(entry, history.entries);
    if (!played) toast.error('这条记录的音频文件已经找不到了。');
  };

  const auditionVoice = () => {
    if (voice) void preview.toggle(voice);
  };

  return (
    <div className="flex min-h-full flex-col gap-3 p-2.5 sm:p-3 xl:h-full xl:flex-row xl:overflow-hidden xl:p-0">
      {/* 中央静谧写作空间：保持编辑区的稳定与高对比阅读体验 */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col rounded-[26px] border border-line bg-surface/55 ring-1 ring-inset ring-white/[0.04] xl:overflow-y-auto">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line px-5 sm:px-7">
          <h2 className="text-sm font-semibold tracking-tight text-ink">创作台</h2>
          <div className="flex items-center gap-4 text-xs tabular-nums text-muted">
            <span>
              {charCount} 字 · {formatEstimate(estimateSpeechMs(text))}
            </span>
            <button
              type="button"
              onClick={() => setConfirmClearText(true)}
              disabled={!text}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-faint transition-colors hover:bg-surface-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-40"
            >
              清空文案
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        </header>

        <div className="flex min-h-[340px] flex-1 flex-col px-5 pt-5 pb-4 sm:px-7 sm:pt-6">
          <textarea
            ref={textRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`输入要转换成语音的文案，按 ${modKey} + Enter 生成…`}
            aria-label="合成文本"
            spellCheck={false}
            className="min-h-[220px] w-full flex-1 resize-none bg-transparent font-serif text-[18px] leading-[1.88] text-ink outline-none placeholder:text-faint"
          />

          {provider === 'mimo' && text.length > 1000 && (
            <p className="mt-2 text-xs text-faint">文本较长：MiMo 在整段音频生成完毕后才一次性返回；如果提示被截断，请分段合成。</p>
          )}

          {busy && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
              {studio.busyProviders.map((target) => (
                <span key={target} className="inline-flex items-center gap-1.5">
                  <ProviderDot provider={target} />
                  {PROVIDER_NAMES[target]} 合成中
                  {studio.received[target] !== undefined && (
                    <span className="tabular-nums text-faint">· 已接收 {formatBytes(studio.received[target])}</span>
                  )}
                </span>
              ))}
              <span className="tabular-nums text-faint">已等待 {formatElapsed(elapsed)}</span>
              {studio.busyProviders.length === 1 && studio.busyProviders[0] === 'mimo' && (
                <span className="text-faint">文本越长等待越久</span>
              )}
            </div>
          )}

          {/* 悬浮液态玻璃操作栏：真实 WebGL2 玻璃折射下方声波底景 */}
          <div className="relative mt-4 shrink-0">
            <GlassCard
              tint={0.76}
              blur={9}
              optics={FLOAT_GLASS_OPTICS}
              className="rounded-[24px] p-2.5 text-ink"
            >
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <GlassButton
                    material="clear"
                    size="sm"
                    pull={false}
                    onClick={() => setPickerOpen(true)}
                    aria-label="更换音色"
                    className="h-9! gap-2 px-2.5! pr-3! text-ink"
                  >
                    <span className="inline-flex items-center gap-2">
                      {voice ? (
                        <VoiceOrb seed={`${voice.kind}:${voice.id}`} size={20} />
                      ) : (
                        <span className="flex size-5 items-center justify-center rounded-full border border-dashed border-line-strong" />
                      )}
                      <span className="max-w-36 truncate text-xs font-medium">{voice?.name ?? '选择音色'}</span>
                      <span
                        className={cn(
                          'inline-flex h-5 items-center rounded-full border px-1.5 text-[10px] font-medium',
                          PROVIDER_BADGE_CLASS[provider],
                        )}
                      >
                        {provider === 'mimo' ? 'MiMo' : 'Fish'}
                      </span>
                    </span>
                  </GlassButton>

                  <span className="mx-0.5 hidden h-4 w-px bg-line sm:inline-block" aria-hidden />

                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_TAGS[provider].map((tag) => (
                      <button
                        key={tag.text}
                        type="button"
                        onClick={() => applyTag(tag)}
                        className="rounded-full border border-line bg-surface-2 px-2.5 py-1 text-xs text-muted transition-colors hover:bg-surface-3 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                      >
                        + {tag.label}
                      </button>
                    ))}

                    <GlassPopover open={tagsOpen} onOpenChange={setTagsOpen} from="bottom" tempo="quick">
                      <GlassPopoverTrigger
                        aria-label="更多风格标签"
                        className="h-8! gap-1! px-3! text-xs! font-medium!"
                      >
                        <Plus className="size-3.5" aria-hidden />
                        更多
                      </GlassPopoverTrigger>
                      <GlassPopoverContent
                        over="edge"
                        side="top"
                        align="center"
                        sideOffset={10}
                        className="w-[min(28rem,calc(100vw-2rem))]! max-h-80 overflow-y-auto rounded-[24px]! p-4!"
                      >
                        <StyleTagPicker tags={adapter.styleTags} onPick={applyTag} />
                      </GlassPopoverContent>
                    </GlassPopover>
                  </div>
                </div>

                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <Button
                    size="md"
                    icon={<ArrowLeftRight className="size-3.5" aria-hidden />}
                    disabled={busy || abReason !== null}
                    title={
                      abReason ??
                      '两家各合成一轨，用的是同一段风格指令，语速按同一档换算；哪家的先返回就先自动播放哪一轨'
                    }
                    onClick={() => run(['fish', 'mimo'])}
                  >
                    双引擎 A/B
                  </Button>
                  {busy && (
                    <Button
                      size="md"
                      variant="ghost"
                      icon={<Square className="size-3.5 fill-current" aria-hidden />}
                      onClick={cancel}
                    >
                      取消
                    </Button>
                  )}
                  <Button
                    size="md"
                    variant="primary"
                    loading={busy}
                    icon={<AudioLines className="size-4" aria-hidden />}
                    disabled={generateReason !== null}
                    title={generateReason ?? undefined}
                    onClick={() => run([provider])}
                  >
                    {busy ? (
                      '合成中…'
                    ) : (
                      <span className="inline-flex items-center gap-1.5">
                        生成语音
                        <span className="font-sans text-[11px] opacity-65">{shortcutLabel}</span>
                      </span>
                    )}
                  </Button>
                </div>
              </div>
            </GlassCard>
          </div>

          {Object.entries(studio.failures).map(([target, failure]) => (
            <ErrorBar
              key={target}
              error={failure.error}
              className="mt-3"
              retryLabel="重新生成"
              onRetry={() => retry(target as ProviderId)}
            />
          ))}
        </div>

        <TakesList
          takes={studio.takes}
          currentId={player.currentId}
          onPlay={playTake}
          onStar={toggleStar}
          onDownload={downloadTake}
          onClear={() => setConfirmClearTakes(true)}
        />
      </section>

      {/* 右侧液态玻璃声音配置面板 */}
      <GlassCard
        tint={0.78}
        blur={9}
        optics={SHELL_GLASS_OPTICS}
        className="flex shrink-0 flex-col rounded-[26px] text-ink xl:h-full xl:w-[356px]"
      >
        <aside className="flex h-full min-h-0 flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-4">
            <div
              role="tablist"
              data-glass-host=""
              className="relative isolate inline-flex items-center gap-1 rounded-full bg-surface-2 p-1 ring-1 ring-inset ring-line"
            >
              <GlassLens value={panelTab} />
              {PANEL_TABS.map((tab) => {
                const selected = panelTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setPanelTab(tab.id)}
                    className={cn(
                      'relative inline-flex h-7 items-center rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors duration-200 select-none',
                      '[[data-glass-moving]_&]:transition-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
                      selected
                        ? 'text-ink [[data-glass-traveling]_&]:text-muted'
                        : 'text-muted hover:text-ink',
                    )}
                  >
                    {selected && (
                      <span
                        aria-hidden
                        data-glass-highlight=""
                        className="absolute inset-0 rounded-full bg-white shadow-sm dark:bg-[#2a2c32] [[data-glass-moving]_&]:opacity-0"
                      />
                    )}
                    <span className="relative z-20">{tab.label}</span>
                  </button>
                );
              })}
            </div>
            <span className="rounded-full border border-line bg-surface-2 px-2.5 py-0.5 text-[11px] tabular-nums text-muted">
              {formatBadge}
            </span>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {panelTab === 'config' ? (
              <div className="space-y-5">
                <div>
                  <PanelLabel label="合成引擎" aside="选音色时自动切换" />
                  <Segmented
                    fill
                    value={provider}
                    onChange={switchEngine}
                    options={[
                      { value: 'fish', label: <EngineOption provider="fish" /> },
                      { value: 'mimo', label: <EngineOption provider="mimo" /> },
                    ]}
                  />
                </div>

                {studio.notice !== null && (
                  <Alert
                    tone="info"
                    action={
                      <Button size="sm" onClick={dismissNotice}>
                        知道了
                      </Button>
                    }
                  >
                    {studio.notice}
                  </Alert>
                )}

                {!configured && (
                  <Alert tone="warning" title="尚未配置密钥">
                    {PROVIDER_NAMES[provider]} 的 API Key 还没有配置，暂时无法用这个引擎合成。
                  </Alert>
                )}

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-medium text-muted">当前音色</span>
                    <button
                      type="button"
                      onClick={() => setPickerOpen(true)}
                      className="text-xs font-medium text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                    >
                      更换音色 →
                    </button>
                  </div>
                  <VoiceCard
                    voice={voice}
                    tags={voice ? voiceTags(voice, voiceStore.voices) : []}
                    loading={voice !== null && preview.loadingId === previewTrackId(voice)}
                    playing={voice !== null && preview.playingId === previewTrackId(voice)}
                    onAudition={auditionVoice}
                    onChange={() => setPickerOpen(true)}
                  />
                  {voice !== null && preview.loadingId === previewTrackId(voice) && (
                    <p className="mt-2 text-xs text-faint">正在合成试听，请稍候…</p>
                  )}
                  {voice !== null && preview.loadingId === null && preview.error !== null && preview.errorId === previewTrackId(voice) && (
                    <ErrorBar error={preview.error} className="mt-2" />
                  )}
                </div>

                <StyleSection
                  provider={provider}
                  style={studio.style}
                  onStyle={setStyle}
                  onPreset={applyStylePreset}
                  directorOn={studio.directorOn}
                  onDirectorOn={setDirectorOn}
                  director={studio.director}
                  onDirector={setDirector}
                  speed={speed}
                  onSpeed={setSpeed}
                  fishModel={studio.fishModel}
                  onFishModel={setFishModel}
                />

                <OutputSection
                  provider={provider}
                  format={format}
                  onFormat={setFormat}
                  mp3Bitrate={studio.mp3Bitrate}
                  onMp3Bitrate={setMp3Bitrate}
                  sampleRate={studio.sampleRate}
                  onSampleRate={setSampleRate}
                />
              </div>
            ) : (
              <RecentPanel
                entries={history.entries}
                loaded={history.loaded}
                playingId={player.playing ? player.currentId : null}
                onPlay={(entry) => void playRecent(entry)}
              />
            )}
          </div>
        </aside>
      </GlassCard>

      <VoicePickerDialog
        open={pickerOpen}
        onClose={closePicker}
        current={voice}
        onPick={(next, engine) => {
          chooseVoice(next, engine);
          setPickerOpen(false);
        }}
      />

      <ConfirmDialog
        open={confirmClearText}
        title="清空文案"
        message="当前文案会被清空，无法撤销。已经生成的 Takes 不受影响。"
        confirmLabel="清空"
        danger
        onConfirm={() => {
          clearText();
          setConfirmClearText(false);
          textRef.current?.focus();
        }}
        onClose={() => setConfirmClearText(false)}
      />
      <ConfirmDialog
        open={confirmClearTakes}
        title="清空列表"
        message={`将移除列表里的 ${studio.takes.length} 轨。开启了自动保存的，音频仍然在素材库里；没有开启的会一并丢失。`}
        confirmLabel="清空列表"
        danger
        onConfirm={() => {
          clearTakes();
          setConfirmClearTakes(false);
        }}
        onClose={() => setConfirmClearTakes(false)}
      />
    </div>
  );
}

function PanelLabel({ label, aside }: { label: string; aside?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-muted">{label}</span>
      {aside && <span className="text-[11px] text-faint">{aside}</span>}
    </div>
  );
}

function EngineOption({ provider }: { provider: ProviderId }) {
  return (
    <span className="inline-flex items-center gap-2">
      <ProviderDot provider={provider} />
      {PROVIDER_NAMES[provider]}
    </span>
  );
}

/** 右侧面板里的“当前音色”卡片。 */
function VoiceCard({
  voice,
  tags,
  loading,
  playing,
  onAudition,
  onChange,
}: {
  voice: VoiceRef | null;
  tags: string[];
  loading: boolean;
  playing: boolean;
  onAudition: () => void;
  onChange: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-line bg-surface-2 p-3.5">
      {voice ? (
        <>
          <div className="flex min-w-0 items-center gap-3">
            <VoiceOrb seed={`${voice.kind}:${voice.id}`} size={42} glow />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink" title={voice.name}>
                {voice.name}
              </p>
              <p className="mt-0.5 truncate text-xs text-faint">{tags.join(' · ')}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <GlassButton
              material="clear"
              size="sm"
              pull={false}
              onClick={onAudition}
              disabled={loading}
              aria-label={playing ? '暂停试听' : '试听这个音色'}
              title={
                voice.kind === 'sample' || voice.kind === 'design'
                  ? '播放保存的样本音频'
                  : '用一句示例文本实时合成（消耗合成额度）'
              }
              className="size-8! px-0! text-ink"
            >
              {loading ? (
                <Spinner />
              ) : playing ? (
                <Pause className="size-3.5 fill-current" aria-hidden />
              ) : (
                <Play className="ml-0.5 size-3.5 fill-current" aria-hidden />
              )}
            </GlassButton>
            <Button size="sm" onClick={onChange}>
              更换
            </Button>
          </div>
        </>
      ) : (
        <>
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-faint">
              <Mic className="size-4" aria-hidden />
            </span>
            <p className="text-xs leading-relaxed text-faint">
              还没有选择音色，
              <br />
              点右侧「更换」挑一个
            </p>
          </div>
          <Button size="sm" onClick={onChange}>
            更换
          </Button>
        </>
      )}
    </div>
  );
}

function StyleSection({
  provider,
  style,
  onStyle,
  onPreset,
  directorOn,
  onDirectorOn,
  director,
  onDirector,
  speed,
  onSpeed,
  fishModel,
  onFishModel,
}: {
  provider: ProviderId;
  style: string;
  onStyle: (style: string) => void;
  onPreset: (preset: StylePreset) => void;
  directorOn: boolean;
  onDirectorOn: (on: boolean) => void;
  director: Director;
  onDirector: (director: Director) => void;
  speed: number;
  onSpeed: (speed: number) => void;
  fishModel: string;
  onFishModel: (model: string) => void;
}) {
  const presets: StylePreset[] = provider === 'mimo' ? MIMO_STYLE_PRESETS : FISH_STYLE_PRESETS;
  const modelOption = FISH_MODELS.find((item) => item.id === fishModel);
  const modelOptions = useMemo(
    () => [
      ...FISH_MODELS.map((item) => ({ value: item.id, label: item.label })),
      ...(!modelOption ? [{ value: fishModel, label: `${fishModel}（自定义）` }] : []),
    ],
    [fishModel, modelOption],
  );

  return (
    <div className="space-y-3">
      <PanelLabel label={provider === 'mimo' ? '导演风格控制' : '风格提示'} aside={provider === 'mimo' ? '自然语言指令' : 'Fish 专属'} />

      <div className="flex flex-wrap gap-1.5">
        {presets.map((preset) => (
          <Chip key={preset.label} active={style.trim() === preset.text} onClick={() => onPreset(preset)}>
            {preset.label}
          </Chip>
        ))}
      </div>

      {directorOn ? (
        <div className="space-y-2.5">
          <Field label="角色" hint="人物的身份、性格底色、说话习惯">
            <Textarea rows={2} value={director.role} onChange={(event) => onDirector({ ...director, role: event.target.value })} />
          </Field>
          <Field label="场景" hint="此刻发生了什么、和谁说话、情绪处在什么位置">
            <Textarea rows={2} value={director.scene} onChange={(event) => onDirector({ ...director, scene: event.target.value })} />
          </Field>
          <Field label="指导" hint="语速、气息、停顿、重音、情绪起伏">
            <Textarea rows={3} value={director.guidance} onChange={(event) => onDirector({ ...director, guidance: event.target.value })} />
          </Field>
        </div>
      ) : (
        <Textarea
          rows={3}
          value={style}
          onChange={(event) => onStyle(event.target.value)}
          placeholder={provider === 'mimo' ? '风格指令（可选）' : '整体风格提示（可选）'}
          aria-label="风格指令"
          className="min-h-0 resize-none"
        />
      )}

      {provider === 'mimo' && (
        <button
          type="button"
          onClick={() => onDirectorOn(!directorOn)}
          className="text-[11px] text-faint transition-colors hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
        >
          {directorOn ? '收起三段式，改写成一句话' : '按 角色 / 场景 / 指导 三段来写'}
        </button>
      )}

      {provider === 'fish' ? (
        <>
          <div>
            <GlassOptionSelect
              label="模型"
              value={fishModel}
              onChange={onFishModel}
              options={modelOptions}
            />
            {modelOption && <p className="mt-1.5 text-xs leading-relaxed text-faint">{modelOption.note}</p>}
          </div>
          <Slider
            label="语速"
            value={speed}
            min={0.5}
            max={2}
            step={0.05}
            onChange={onSpeed}
            format={(value) => `${value.toFixed(2)}×`}
          />
        </>
      ) : (
        <div>
          <PanelLabel label="语速" />
          <Segmented
            fill
            value={mimoSpeedOf(speed)}
            onChange={(next) => onSpeed(MIMO_SPEED_VALUE[next])}
            options={[
              { value: 'slow', label: '慢' },
              { value: 'normal', label: '正常' },
              { value: 'fast', label: '快' },
            ]}
          />
          <p className="mt-1.5 text-xs leading-relaxed text-faint">
            MiMo 没有连续的语速参数，只有这三档，会转换成一句文字指令附加到风格里。双引擎对比时按同一个语速换算。
          </p>
        </div>
      )}
    </div>
  );
}

function Chip({
  active = false,
  onClick,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        'rounded-full border px-3 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
        active
          ? 'border-transparent bg-cta font-medium text-on-cta shadow-sm'
          : 'border-line bg-surface-2 text-muted hover:bg-surface-3 hover:text-ink',
      )}
    >
      {children}
    </button>
  );
}

function OutputSection({
  provider,
  format,
  onFormat,
  mp3Bitrate,
  onMp3Bitrate,
  sampleRate,
  onSampleRate,
}: {
  provider: ProviderId;
  format: AudioFormat;
  onFormat: (format: AudioFormat) => void;
  mp3Bitrate: Mp3Bitrate;
  onMp3Bitrate: (bitrate: Mp3Bitrate) => void;
  sampleRate: number;
  onSampleRate: (rate: number) => void;
}) {
  const sampleRates = sampleRatesFor(format);
  const hint =
    format === 'pcm'
      ? 'PCM 是不带容器的裸采样数据，只能下载，无法在线试听。'
      : format === 'opus'
        ? 'Opus 体积小，适合语音通话与流媒体。'
        : undefined;

  const bitrateOptions = useMemo(
    () => FISH_MP3_BITRATES.map((rate) => ({ value: String(rate), label: `${rate} kbps` })),
    [],
  );

  const sampleRateOptions = useMemo(
    () => sampleRates.map((rate) => ({ value: String(rate), label: formatKHz(rate) })),
    [sampleRates],
  );

  return (
    <div className="space-y-3 border-t border-line pt-4">
      <PanelLabel label="输出格式" />
      <Segmented
        fill
        value={format}
        onChange={onFormat}
        options={AUDIO_FORMATS[provider].map((id) => ({ value: id, label: FORMAT_LABELS[id] }))}
      />
      {hint && <p className="text-xs leading-relaxed text-faint">{hint}</p>}

      {provider === 'fish' && format === 'mp3' && (
        <GlassOptionSelect
          label="MP3 码率"
          value={String(mp3Bitrate)}
          onChange={(next) => onMp3Bitrate(Number(next) as Mp3Bitrate)}
          options={bitrateOptions}
        />
      )}

      {provider === 'fish' && sampleRates.length > 0 && (
        <GlassOptionSelect
          label="采样率"
          value={String(sampleRate)}
          onChange={(next) => onSampleRate(Number(next))}
          options={sampleRateOptions}
        />
      )}
    </div>
  );
}

/** 右侧面板“最近记录”分页：点一条就在底部播放器里播。 */
function RecentPanel({
  entries,
  loaded,
  playingId,
  onPlay,
}: {
  entries: HistoryEntry[];
  loaded: boolean;
  playingId: string | null;
  onPlay: (entry: HistoryEntry) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted">最近生成</span>
        <button
          type="button"
          onClick={() => navigate('history')}
          className="text-xs text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
        >
          素材库 →
        </button>
      </div>
      {!loaded && <Spinner />}
      {loaded && entries.length === 0 && <p className="text-xs text-faint">还没有生成记录。</p>}
      <ul className="space-y-1">
        {entries.slice(0, 40).map((entry) => {
          const active = playingId === historyTrackId(entry.id);
          return (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => onPlay(entry)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
                  active && 'bg-surface-2 ring-1 ring-inset ring-line-strong',
                )}
              >
                <VoiceOrb seed={`voice:${entry.voiceKind}:${entry.voiceId}`} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">{truncate(entry.text, 26)}</span>
                  <span className="flex items-center gap-1.5 text-xs text-faint">
                    <ProviderDot provider={entry.provider} />
                    <span className="truncate">
                      {entry.voiceName} · {entry.durationMs > 0 ? formatDuration(entry.durationMs) : FORMAT_LABELS[entry.format]}
                    </span>
                  </span>
                </span>
                {entry.favorite && <Star className="size-3.5 shrink-0 fill-current text-accent" aria-label="已星标" />}
                {active && <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** 写作区下面的版本轨列表。点一行就在底部播放器里播这一轨。 */
function TakesList({
  takes,
  currentId,
  onPlay,
  onStar,
  onDownload,
  onClear,
}: {
  takes: Take[];
  currentId: string | null;
  onPlay: (take: Take) => void;
  onStar: (take: Take) => void;
  onDownload: (take: Take) => void;
  onClear: () => void;
}) {
  return (
    <section className="max-h-[42%] shrink-0 overflow-y-auto border-t border-line px-5 py-4 sm:px-7" aria-label="本次生成">
      <div className="mb-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold tracking-wide text-muted">本次生成 (Takes)</span>
          <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] tabular-nums text-faint">{takes.length}</span>
        </div>
        <div className="flex items-center gap-3 text-[11px] text-faint">
          <span className="hidden sm:inline">
            {takes.length > 0 ? '同一文案可以反复调参对比，点任意一轨试听；换了文案的地方会有一条分隔线' : '每一轨都会留在这里，方便反复对比'}
          </span>
          {takes.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="transition-colors hover:text-ink hover:underline focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
            >
              清空列表
            </button>
          )}
        </div>
      </div>

      {takes.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line bg-surface-2/40 px-4 py-6 text-center text-xs leading-relaxed text-faint">
          生成结果会出现在这里。写好文案后点「生成语音」，或按 {modKey} + Enter。
        </p>
      ) : (
        <ul className="space-y-2">
          {takes.map((take, index) => (
            <TakeRow
              key={take.id}
              take={take}
              active={currentId === take.id}
              startsBlock={index === 0 || takes[index - 1].text !== take.text}
              onPlay={() => onPlay(take)}
              onStar={() => onStar(take)}
              onDownload={() => onDownload(take)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function TakeRow({
  take,
  active,
  startsBlock,
  onPlay,
  onStar,
  onDownload,
}: {
  take: Take;
  active: boolean;
  startsBlock: boolean;
  onPlay: () => void;
  onStar: () => void;
  onDownload: () => void;
}) {
  const excerpt = truncate(take.text, 36);
  const details = [
    take.summary,
    take.blob ? formatBytes(take.blob.size) : '',
    `耗时 ${formatElapsed(take.elapsedMs)}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <li className={cn(!startsBlock && 'border-t border-line pt-2')}>
      <div
        role="button"
        tabIndex={0}
        aria-label={`播放 Take #${take.seq}`}
        title={`${take.text}\n\n${details}`}
        onClick={onPlay}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onPlay();
          }
        }}
        className={cn(
          'w-full rounded-2xl border px-3.5 py-2.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
          active
            ? 'border-accent/55 bg-surface shadow-sm'
            : 'border-line bg-surface/75 hover:bg-surface-2',
        )}
      >
        <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
          <span
            className={cn(
              'justify-self-start rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums',
              active ? 'bg-cta text-on-cta' : 'bg-surface-2 text-muted',
            )}
          >
            Take #{take.seq}
          </span>

          <div className="flex min-w-0 items-center gap-2 sm:gap-3">
            {take.provider && (
              <span className="flex min-w-0 items-center gap-1.5 text-xs">
                <ProviderDot provider={take.provider} />
                <span className="truncate text-ink">{PROVIDER_NAMES[take.provider]}</span>
                <span className="text-faint">·</span>
                <span className="truncate text-muted">{take.voice.name}</span>
              </span>
            )}
            <div className="hidden min-w-[96px] max-w-[34%] flex-1 sm:block">
              <Waveform track={take} bars={56} height="h-7" />
            </div>
            <span className="ml-auto shrink-0 text-xs tabular-nums text-muted">
              {(take.durationMs ?? 0) > 0 ? formatDuration(take.durationMs ?? 0) : take.format ? FORMAT_LABELS[take.format] : ''}
            </span>
            <span className="flex shrink-0 items-center" onClick={(event) => event.stopPropagation()}>
              <IconButton
                label={take.starred ? '取消星标' : '星标'}
                aria-pressed={take.starred}
                onClick={onStar}
                className={take.starred ? 'text-accent hover:text-accent' : undefined}
              >
                <Star className={cn('size-4', take.starred && 'fill-current')} aria-hidden />
              </IconButton>
              <IconButton label="下载" onClick={onDownload}>
                <Download className="size-4" aria-hidden />
              </IconButton>
            </span>
          </div>

          <p className="col-start-2 min-w-0 truncate text-xs text-faint">
            <span className="text-muted">「{excerpt}」</span>
            {' · '}
            {take.summary}
          </p>
        </div>
      </div>
    </li>
  );
}

/** 按分组排列的全部风格标签，点一下插入到合成文本里。 */
function StyleTagPicker({ tags, onPick }: { tags: StyleTag[]; onPick: (tag: StyleTag) => void }) {
  const groups = useMemo(() => {
    const map = new Map<string, StyleTag[]>();
    for (const tag of tags) {
      const list = map.get(tag.group);
      if (list) list.push(tag);
      else map.set(tag.group, [tag]);
    }
    return [...map.entries()];
  }, [tags]);

  return (
    <div className="space-y-2.5">
      {groups.map(([group, items]) => (
        <div key={group} className="flex gap-2.5">
          <span className="w-16 shrink-0 pt-1 text-xs leading-5 opacity-60">{group}</span>
          <div className="flex flex-wrap gap-1.5">
            {items.map((tag) => (
              <button
                key={tag.text}
                type="button"
                onClick={() => onPick(tag)}
                title={`插入 ${tag.text.trim()}`}
                className="rounded-full border border-current/15 bg-current/8 px-2.5 py-0.5 text-xs transition-colors hover:bg-current/18 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
              >
                {tag.label}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
