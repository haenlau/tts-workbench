import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AudioLines, ArrowLeftRight, Download, Mic, Pause, Play, Plus, Square, Star, X } from 'lucide-react';
import { useEngineConfig } from '../api/config';
import { downloadBlob } from '../audio/download';
import { playTrack, togglePlay, usePlayer } from '../audio/player';
import { historyTrackId, playHistoryEntry } from '../audio/tracks';
import { ErrorBar } from '../components/ErrorBar';
import { ProviderDot } from '../components/ProviderBadge';
import { ConfirmDialog } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { previewTrackId, useVoicePreview } from '../components/voicePreview';
import { VoiceOrb } from '../components/VoiceOrb';
import { Waveform } from '../components/Waveform';
import { Alert, Button, Field, IconButton, PROVIDER_BADGE_CLASS, Segmented, Select, Slider, Spinner, Textarea } from '../components/ui';
import { cn } from '../lib/cn';
import { estimateSpeechMs, formatBytes, formatDuration, formatElapsed, formatEstimate, truncate } from '../lib/format';
import { useDismiss } from '../lib/hooks';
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
import type { LocalVoice } from '../storage/db';
import { useHistory, type HistoryEntry } from '../storage/history';
import { useVoices } from '../storage/voices';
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
 * 起点来自状态而不是本组件，所以合成到一半离开页面再回来，不会从 0 重新数。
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
  // 文案、参数、Takes、合成中的状态都在模块级，离开页面再回来还在
  const studio = useStudio();

  // 这几样只属于当前这次显示，不需要跨页面保留
  const [panelTab, setPanelTab] = useState<PanelTab>('config');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [confirmClearText, setConfirmClearText] = useState(false);
  const [confirmClearTakes, setConfirmClearTakes] = useState(false);

  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const actionBarRef = useRef<HTMLDivElement | null>(null);

  // 页面显示着的时候，刚生成的音频才自动播放
  useStudioMounted();

  const closeTags = useCallback(() => setTagsOpen(false), []);
  const closePicker = useCallback(() => setPickerOpen(false), []);
  useDismiss(tagsOpen, actionBarRef, closeTags);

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

  // 双引擎对比的前提：同一个音色两家都能用（只有克隆和设计音色），并且两家都有密钥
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

  // 引擎配置读回来以后：默认引擎没有密钥而另一家有时，切到能用的那一家（每次会话只做一次）
  useEffect(() => {
    ensureEngineUsable();
  }, [config]);

  // 生成过程中的提示（例如“Fish 模型已自动重建”）：页面在的时候弹出来
  const notes = studio.notes;
  useEffect(() => {
    for (const note of drainNotes()) toast.info(note);
  }, [notes, toast]);

  // 其它页面通过地址参数（#/studio?provider=…&kind=…&id=…）把音色带进来，或者从素材库“复用参数”。
  // 两者都是一次性的意图：地址参数用完就从地址栏拿掉（只改当前这条历史记录，不新增），
  // 否则之后换了引擎、换了音色，一刷新又被改回去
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
    // 和“生成语音”按钮是同一个门槛：合成中、没选音色、没写文案、引擎没配密钥时都不响应。
    // 尤其是合成中：放行的话会取消正在进行的这一次，再重新发起，界面上还看不出来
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
    // 已经是当前曲目：只在播放 / 暂停之间切换，不从头重放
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
    <div className="flex min-h-full flex-col xl:h-full xl:flex-row xl:overflow-hidden">
      {/* 中央写作区 */}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col xl:overflow-y-auto">
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-line px-5 sm:px-7">
          <h2 className="text-sm font-medium text-ink">创作台</h2>
          <div className="flex items-center gap-4 text-xs tabular-nums text-muted">
            <span>
              {charCount} 字 · {formatEstimate(estimateSpeechMs(text))}
            </span>
            <button
              type="button"
              onClick={() => setConfirmClearText(true)}
              disabled={!text}
              className="inline-flex items-center gap-1 text-faint transition-colors hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-40"
            >
              清空文案
              <X className="size-3.5" aria-hidden />
            </button>
          </div>
        </header>

        <div className="flex min-h-[330px] flex-1 flex-col px-5 pt-4 sm:px-7 sm:pt-5">
          {/* 写作区是整套界面里唯一用衬线体的地方（styles.css 的 --font-serif）：它是“正文”，读起来要像书页 */}
          <textarea
            ref={textRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={`输入要转换成语音的文案，按 ${modKey} + Enter 生成…`}
            aria-label="合成文本"
            spellCheck={false}
            className="min-h-[220px] w-full flex-1 resize-none bg-transparent font-serif text-[18px] leading-[1.85] text-ink outline-none placeholder:text-faint"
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
                  {studio.received[target] !== undefined && <span className="tabular-nums text-faint">· 已接收 {formatBytes(studio.received[target])}</span>}
                </span>
              ))}
              <span className="tabular-nums text-faint">已等待 {formatElapsed(elapsed)}</span>
              {studio.busyProviders.length === 1 && studio.busyProviders[0] === 'mimo' && (
                <span className="text-faint">文本越长等待越久</span>
              )}
            </div>
          )}

          {/* 操作栏：紧跟在写作区下面，Takes 再多也不会把它挤出视野 */}
          <div ref={actionBarRef} className="relative mt-3 shrink-0">
            {tagsOpen && (
              <div className="absolute bottom-full left-0 z-20 mb-2 max-h-80 w-[min(34rem,100%)] overflow-y-auto rounded-xl border border-line bg-surface p-3 shadow-2xl">
                <StyleTagPicker tags={adapter.styleTags} onPick={applyTag} />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-line bg-surface p-2.5 shadow-lg">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  aria-label="更换音色"
                  className="flex items-center gap-2 rounded-xl border border-line bg-surface-2 py-1.5 pr-3 pl-1.5 transition-colors hover:bg-surface-3 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                >
                  {voice ? (
                    <VoiceOrb seed={`${voice.kind}:${voice.id}`} size={20} />
                  ) : (
                    <span className="flex size-5 items-center justify-center rounded-full border border-dashed border-line-strong" />
                  )}
                  <span className="text-xs font-medium text-ink">{voice?.name ?? '选择音色'}</span>
                  <span
                    className={cn(
                      'inline-flex h-5 items-center rounded-md border px-1.5 text-[10px] font-medium',
                      PROVIDER_BADGE_CLASS[provider],
                    )}
                  >
                    {provider === 'mimo' ? 'MiMo' : 'Fish'}
                  </span>
                </button>
                <span className="mx-0.5 h-4 w-px bg-line" aria-hidden />
                {QUICK_TAGS[provider].map((tag) => (
                  <button
                    key={tag.text}
                    type="button"
                    onClick={() => applyTag(tag)}
                    className="rounded-lg bg-surface-2 px-2.5 py-1 text-xs text-muted transition-colors hover:bg-surface-3 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                  >
                    + {tag.label}
                  </button>
                ))}
                <button
                  type="button"
                  aria-expanded={tagsOpen}
                  aria-label="更多风格标签"
                  onClick={() => setTagsOpen((value) => !value)}
                  className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-xs text-faint transition-colors hover:bg-surface-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                >
                  <Plus className="size-3.5" aria-hidden />
                  更多
                </button>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  icon={<ArrowLeftRight className="size-3.5" aria-hidden />}
                  disabled={busy || abReason !== null}
                  title={
                    abReason ??
                    '两家各合成一轨，用的是同一段风格指令，语速按同一档换算；哪家的先返回就先自动播放哪一轨'
                  }
                  // Fish 排在前面：它是优先引擎，那一轨固定在列表上面
                  onClick={() => run(['fish', 'mimo'])}
                >
                  双引擎 A/B 对比
                </Button>
                {busy && (
                  <Button size="sm" variant="ghost" icon={<Square className="size-3.5 fill-current" aria-hidden />} onClick={cancel}>
                    取消
                  </Button>
                )}
                <Button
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
                    <>
                      生成语音
                      <span className="font-sans text-[11px] opacity-60">{shortcutLabel}</span>
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>

          {Object.entries(studio.failures).map(([target, failure]) => (
            <ErrorBar
              key={target}
              error={failure.error}
              className="mt-3"
              // 按钮用的是此刻面板上的内容（用户多半已经照着提示改过了），所以不叫“重试”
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

      {/* 右侧声音配置 */}
      <aside className="flex shrink-0 flex-col border-t border-line bg-surface xl:h-full xl:w-[340px] xl:border-t-0 xl:border-l">
        <div className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line px-5">
          <div role="tablist" className="flex items-center gap-5 text-sm font-medium">
            {PANEL_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={panelTab === tab.id}
                onClick={() => setPanelTab(tab.id)}
                className={cn(
                  '-mb-px border-b-2 px-0.5 pb-1 transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
                  panelTab === tab.id ? 'border-ink text-ink' : 'border-transparent text-faint hover:text-ink',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="rounded-md bg-surface-2 px-2 py-0.5 text-[11px] tabular-nums text-muted">{formatBadge}</span>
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

              {/* 为什么音色或者引擎和刚才选的不一样了，写在这里，不只是一闪而过的提示 */}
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
            <RecentPanel entries={history.entries} loaded={history.loaded} playingId={player.playing ? player.currentId : null} onPlay={(entry) => void playRecent(entry)} />
          )}
        </div>
      </aside>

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
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-2 p-3.5">
      {voice ? (
        <>
          <div className="flex min-w-0 items-center gap-3">
            <VoiceOrb seed={`${voice.kind}:${voice.id}`} size={44} glow />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink" title={voice.name}>
                {voice.name}
              </p>
              <p className="mt-0.5 truncate text-xs text-faint">{tags.join(' · ')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onAudition}
            disabled={loading}
            aria-label={playing ? '暂停试听' : '试听这个音色'}
            title={
              voice.kind === 'sample' || voice.kind === 'design'
                ? '播放保存的样本音频'
                : '用一句示例文本实时合成（消耗合成额度）'
            }
            className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line-strong bg-surface text-ink transition-transform hover:bg-surface-3 active:scale-95 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none disabled:opacity-50"
          >
            {loading ? (
              <Spinner />
            ) : playing ? (
              <Pause className="size-3.5 fill-current" aria-hidden />
            ) : (
              <Play className="ml-0.5 size-3.5 fill-current" aria-hidden />
            )}
          </button>
        </>
      ) : (
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-full border border-dashed border-line-strong text-faint">
            <Mic className="size-4" aria-hidden />
          </span>
          <p className="text-xs leading-relaxed text-faint">
            还没有选择音色，
            <br />
            点右侧「更换」挑一个
          </p>
        </div>
      )}
      <Button size="sm" onClick={onChange}>
        更换
      </Button>
    </div>
  );
}

/**
 * 引擎各自的参数。两家引擎能调的东西不一样，所以按引擎切换整块内容：
 * MiMo 是自然语言的导演指令 + 三档语速；Fish 是风格提示 + 模型 + 连续语速。
 * 语速其实只有一个连续值：MiMo 面板上显示的是它落在哪一档，选某一档就是把它设成那一档对应的值。
 */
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

  return (
    <div className="space-y-3">
      <PanelLabel label={provider === 'mimo' ? '导演风格控制' : '风格提示'} aside={provider === 'mimo' ? '自然语言指令' : 'Fish 专属'} />

      <div className="flex flex-wrap gap-1.5">
        {presets.map((preset) => (
          // 选中的预设再点一次是取消，会还给自己上次写的那句，所以点错了也不丢东西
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
            <PanelLabel label="模型" />
            <Select value={fishModel} onChange={(event) => onFishModel(event.target.value)} aria-label="Fish 模型">
              {FISH_MODELS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
              {!modelOption && <option value={fishModel}>{fishModel}（自定义）</option>}
            </Select>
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
        'rounded-full border px-2.5 py-1 text-xs transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
        active ? 'border-transparent bg-cta text-on-cta' : 'border-line bg-surface-2 text-muted hover:bg-surface-3 hover:text-ink',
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
        <div>
          <PanelLabel label="MP3 码率" />
          <Select
            value={String(mp3Bitrate)}
            onChange={(event) => onMp3Bitrate(Number(event.target.value) as Mp3Bitrate)}
            aria-label="MP3 码率"
          >
            {FISH_MP3_BITRATES.map((rate) => (
              <option key={rate} value={String(rate)}>
                {rate} kbps
              </option>
            ))}
          </Select>
        </div>
      )}

      {provider === 'fish' && sampleRates.length > 0 && (
        <div>
          <PanelLabel label="采样率" />
          <Select value={String(sampleRate)} onChange={(event) => onSampleRate(Number(event.target.value))} aria-label="采样率">
            {sampleRates.map((rate) => (
              <option key={rate} value={String(rate)}>
                {formatKHz(rate)}
              </option>
            ))}
          </Select>
        </div>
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
      <ul className="space-y-0.5">
        {entries.slice(0, 40).map((entry) => {
          const active = playingId === historyTrackId(entry.id);
          return (
            <li key={entry.id}>
              <button
                type="button"
                onClick={() => onPlay(entry)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
                  active && 'bg-surface-2',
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
          <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] tabular-nums text-faint">{takes.length}</span>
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
        <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-xs leading-relaxed text-faint">
          生成结果会出现在这里。写好文案后点「生成语音」，或按 {modKey} + Enter。
        </p>
      ) : (
        <ul className="space-y-2">
          {takes.map((take, index) => (
            <TakeRow
              key={take.id}
              take={take}
              active={currentId === take.id}
              // 列表是新的在上：和上面那一轨文案不同，说明从这里往下是另一段文案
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

/**
 * 列表里的一轨。第一行是编号、引擎、音色、波形；第二行写明这段是哪段文案、用了什么参数，
 * 否则调了几次参之后分不清哪一轨是哪一轨。
 */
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
  /** 这一轨是不是一段文案的头一轨（往下方向）。是的话上面加一条分隔线。 */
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
          // 焦点在里面的星标 / 下载按钮上时，按键是给按钮的，不触发行本身的播放
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            onPlay();
          }
        }}
        className={cn(
          'w-full rounded-xl border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
          active ? 'border-accent/60 bg-surface' : 'border-line bg-surface hover:bg-surface-2',
        )}
      >
        <div className="grid grid-cols-[4.25rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1">
          <span
            className={cn(
              'justify-self-start rounded-md px-2 py-0.5 text-xs font-semibold tabular-nums',
              active ? 'bg-accent text-on-accent' : 'bg-surface-2 text-muted',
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
            {/* 这两个按钮在可点的整行里面，拦住冒泡，免得点星标触发了播放 */}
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
    <div className="space-y-2">
      {groups.map(([group, items]) => (
        <div key={group} className="flex gap-2">
          <span className="w-16 shrink-0 pt-1 text-xs leading-5 text-faint">{group}</span>
          <div className="flex flex-wrap gap-1.5">
            {items.map((tag) => (
              <button
                key={tag.text}
                type="button"
                onClick={() => onPick(tag)}
                title={`插入 ${tag.text.trim()}`}
                className="rounded-md border border-line bg-surface-2 px-2 py-0.5 text-xs text-muted transition-colors hover:border-accent hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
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
