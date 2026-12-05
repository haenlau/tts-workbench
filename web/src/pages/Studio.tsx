import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  AudioWaveform,
  Copy,
  Download,
  Fingerprint,
  LoaderCircle,
  RotateCcw,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { useEngineConfig } from '../api/config';
import { audioFilename, downloadBlob, historyAudioFilename } from '../audio/download';
import { probeAudio } from '../audio/decode';
import { AudioPlayer } from '../components/AudioPlayer';
import { ErrorBar } from '../components/ErrorBar';
import { PROVIDER_LABELS, ProviderBadge } from '../components/ProviderBadge';
import { useToast } from '../components/Toast';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  SectionLabel,
  Segmented,
  Select,
  Slider,
  Spinner,
  Textarea,
} from '../components/ui';
import { cn } from '../lib/cn';
import { describeError } from '../lib/errors';
import {
  formatBytes,
  formatDateTime,
  formatDuration,
  formatElapsed,
  isAbortError,
  truncate,
  uid,
} from '../lib/format';
import { useAsyncTask, useElapsed } from '../lib/hooks';
import { navigate, takeStashed, useRoute } from '../lib/router';
import { insertStyleTag } from '../lib/tags';
import { getProvider, voiceCompatibility } from '../providers';
import { listMyFishModels, type FishModel, type FishModelPage } from '../providers/fish';
import {
  AUDIO_FORMATS,
  FISH_MODELS,
  FISH_MP3_BITRATES,
  FORMAT_LABELS,
  MIMO_DEFAULT_VOICE_ID,
  MIMO_PRESETS,
  sampleRatesFor,
} from '../providers/presets';
import {
  ProviderError,
  type AudioFormat,
  type Mp3Bitrate,
  type ProviderId,
  type StyleTag,
  type VoiceKind,
  type VoiceRef,
} from '../providers/types';
import { useSettings } from '../storage/settings';
import { addHistory, getHistoryAudio, type HistoryEntry, useHistory } from '../storage/history';
import { getVoice, useVoices } from '../storage/voices';

interface StudioResult {
  blob: Blob;
  mime: string;
  format: AudioFormat;
  filename: string;
  model: string;
  elapsedMs: number;
  voice: VoiceRef;
  text: string;
  note?: string;
  finalText?: string;
}

interface Preview {
  blob: Blob;
  filename: string;
  title: string;
}

interface Director {
  role: string;
  scene: string;
  guidance: string;
}

const EMPTY_DIRECTOR: Director = { role: '', scene: '', guidance: '' };

type MimoSpeed = 'slow' | 'normal' | 'fast';

/** MiMo 没有语速参数：三档各对应一句文字指令（由适配器拼进风格里）。 */
const MIMO_SPEED_VALUE: Record<MimoSpeed, number | undefined> = { slow: 0.8, normal: undefined, fast: 1.25 };

function defaultMimoVoice(): VoiceRef {
  const preset = MIMO_PRESETS.find((item) => item.id === MIMO_DEFAULT_VOICE_ID) ?? MIMO_PRESETS[0];
  return { kind: 'preset', id: preset.id, name: preset.name };
}

function speedToMimoSpeed(speed: number | undefined): MimoSpeed {
  if (speed === undefined || speed === 1) return 'normal';
  return speed < 1 ? 'slow' : 'fast';
}

/** 导演模式：按 角色 / 场景 / 指导 三段组织的一段指令。 */
function formatDirector(director: Director): string {
  const parts: Array<[string, string]> = [
    ['角色', director.role],
    ['场景', director.scene],
    ['指导', director.guidance],
  ];
  return parts
    .filter(([, value]) => value.trim())
    .map(([label, value]) => `${label}：${value.trim()}`)
    .join('\n\n');
}

const optionRow = (selected: boolean): string =>
  cn(
    'flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left transition-colors',
    'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
    selected ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2',
  );

export function StudioPage() {
  const route = useRoute();
  const settings = useSettings();
  const voiceStore = useVoices();
  const history = useHistory();
  const config = useEngineConfig().config;
  const toast = useToast();

  const [provider, setProvider] = useState<ProviderId>(settings.defaultProvider);
  const [voice, setVoice] = useState<VoiceRef | null>(() =>
    settings.defaultProvider === 'mimo' ? defaultMimoVoice() : null,
  );
  const [text, setText] = useState('');
  const [style, setStyle] = useState('');
  const [directorOn, setDirectorOn] = useState(false);
  const [director, setDirector] = useState<Director>(EMPTY_DIRECTOR);
  const [format, setFormat] = useState<AudioFormat>(settings.defaultFormat);
  const [mp3Bitrate, setMp3Bitrate] = useState<Mp3Bitrate>(settings.mp3Bitrate);
  const [sampleRate, setSampleRate] = useState(44100);
  const [speed, setSpeed] = useState(1);
  const [mimoSpeed, setMimoSpeed] = useState<MimoSpeed>('normal');
  const [fishModel, setFishModel] = useState(settings.fishModel);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [received, setReceived] = useState<number | null>(null);
  const [result, setResult] = useState<StudioResult | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const voiceListRef = useRef<VoiceRef[]>([]);
  useEffect(() => {
    voiceListRef.current = voiceStore.voices.map((item) => ({ kind: item.kind, id: item.id, name: item.name }));
  }, [voiceStore.voices]);

  const adapter = getProvider(provider);
  const configured = Boolean(config?.providers?.[provider]?.configured);
  const wantsSampleRate = provider === 'fish' && sampleRatesFor(format).length > 0;
  const elapsed = useElapsed(busy);
  const styleInstruction = directorOn ? formatDirector(director) : style.trim();

  /** 从历史记录“复用参数”过来时还原整份配置。 */
  const applyReuse = useCallback(
    (entry: HistoryEntry) => {
      setProvider(entry.provider);
      setText(entry.text);
      setStyle(entry.style);
      setDirectorOn(false);
      setDirector(EMPTY_DIRECTOR);
      setFormat(entry.format);
      setMp3Bitrate(entry.mp3Bitrate ?? 128);
      setSampleRate(entry.sampleRate ?? 44100);
      setFishModel(entry.fishModel ?? settings.fishModel);
      setSpeed(entry.speed ?? 1);
      setMimoSpeed(speedToMimoSpeed(entry.speed));

      if (entry.voiceKind === 'preset' || entry.voiceKind === 'fish-model') {
        setVoice({ kind: entry.voiceKind, id: entry.voiceId, name: entry.voiceName });
        return;
      }
      const local = voiceListRef.current.find((item) => item.id === entry.voiceId);
      if (local) {
        setVoice({ kind: entry.voiceKind, id: entry.voiceId, name: local.name });
      } else {
        setVoice(entry.provider === 'mimo' ? defaultMimoVoice() : null);
        toast.error(`音色「${entry.voiceName}」已被删除，已切换到默认音色。`);
      }
    },
    [settings.fishModel, toast],
  );

  // 其它页面通过地址参数（#/studio?provider=…&kind=…&id=…）把音色带进来
  useEffect(() => {
    if (route.page !== 'studio') return;

    const routeProvider = route.params.get('provider');
    if (routeProvider === 'mimo' || routeProvider === 'fish') setProvider(routeProvider);

    const kind = route.params.get('kind') as VoiceKind | null;
    const id = route.params.get('id');
    if (kind && id) {
      if (kind === 'preset' || kind === 'fish-model') {
        setVoice({ kind, id, name: route.params.get('name') ?? id });
      } else {
        // 本地音色的名称以音色库为准，地址里的可能已经过期
        void getVoice(id).then((local) => {
          if (local) setVoice({ kind, id, name: local.name });
          else toast.error('找不到这个音色，它可能已经被删除。');
        });
      }
    }

    const reuse = takeStashed<HistoryEntry>();
    if (reuse) applyReuse(reuse);
  }, [route, toast, applyReuse]);

  // 切换引擎后：当前音色在新引擎上不可用就换默认音色，格式不支持就回到 MP3
  useEffect(() => {
    if (provider === 'mimo') {
      if (!voice || !voiceCompatibility(voice, 'mimo').ok) setVoice(defaultMimoVoice());
    } else if (voice && !voiceCompatibility(voice, 'fish').ok) {
      setVoice(null);
    }
    if (!AUDIO_FORMATS[provider].includes(format)) setFormat('mp3');
    // 只在切换引擎时执行，所以故意不把 voice / format 列进依赖
  }, [provider]);

  // 换格式后采样率可能不在可选范围内（例如 MP3 只有 44.1k / 32k）
  useEffect(() => {
    const allowed = sampleRatesFor(format);
    if (allowed.length && !allowed.includes(sampleRate)) setSampleRate(allowed[0]);
  }, [format]);

  const generate = useCallback(async () => {
    const content = text.trim();
    if (!voice || !content) return;
    if (!configured) {
      setError(new ProviderError(`${adapter.label} 还没有配置密钥，暂时无法合成。`, 'NOT_CONFIGURED'));
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError(null);
    setReceived(null);
    setPreview(null);

    try {
      const speedValue = provider === 'fish' ? speed : MIMO_SPEED_VALUE[mimoSpeed];
      const outcome = await adapter.synthesize(voice, content, {
        format,
        sampleRate: wantsSampleRate ? sampleRate : undefined,
        mp3Bitrate: format === 'mp3' ? mp3Bitrate : undefined,
        speed: speedValue,
        style: styleInstruction || undefined,
        fishModel,
        signal: controller.signal,
        onProgress: (bytes) => setReceived(bytes),
      });
      // 取消可能发生在音频已经返回、但还没保存的瞬间，这里统一拦下
      controller.signal.throwIfAborted();

      // 时长只是展示用的附加信息；PCM 等浏览器解不了的格式取不到时长，记 0
      const durationMs = (await probeAudio(outcome.audio).catch(() => null))?.durationMs ?? 0;
      if (settings.autoSaveHistory) {
        const entryId = uid();
        await addHistory(
          {
            id: entryId,
            createdAt: Date.now(),
            provider,
            model: outcome.model,
            voiceKind: voice.kind,
            voiceId: voice.id,
            voiceName: voice.name,
            text: content,
            style: styleInstruction,
            fishModel: provider === 'fish' ? fishModel : undefined,
            format: outcome.format,
            sampleRate: wantsSampleRate ? sampleRate : undefined,
            mp3Bitrate: outcome.format === 'mp3' ? mp3Bitrate : undefined,
            speed: speedValue,
            durationMs,
            elapsedMs: outcome.elapsedMs,
            sizeBytes: outcome.audio.size,
            mime: outcome.mime,
          },
          outcome.audio,
        );
      }

      setResult({
        blob: outcome.audio,
        mime: outcome.mime,
        format: outcome.format,
        filename: audioFilename(voice.name, outcome.format, outcome.mime),
        model: outcome.model,
        elapsedMs: outcome.elapsedMs,
        voice,
        text: content,
        note: outcome.note,
        finalText: outcome.finalText,
      });
      if (outcome.note) toast.info(outcome.note);
    } catch (err) {
      if (!isAbortError(err)) setError(err);
    } finally {
      // 只有当前这次请求才能结束“合成中”状态（期间可能已经开始了下一次）
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }, [
    text,
    voice,
    configured,
    adapter,
    provider,
    format,
    wantsSampleRate,
    sampleRate,
    mp3Bitrate,
    speed,
    mimoSpeed,
    styleInstruction,
    fishModel,
    settings.autoSaveHistory,
    toast,
  ]);

  const applyTag = useCallback(
    (tag: StyleTag) => {
      const insertion = insertStyleTag(textRef.current, text, tag);
      setText(insertion.value);
      requestAnimationFrame(() => {
        textRef.current?.focus();
        textRef.current?.setSelectionRange(insertion.caret, insertion.caret);
      });
    },
    [text],
  );

  const loadPreview = useCallback(
    async (entry: HistoryEntry) => {
      const blob = await getHistoryAudio(entry.id);
      if (!blob) {
        toast.error('这条历史的音频文件已经找不到了。');
        return;
      }
      setResult(null);
      setPreview({
        blob,
        title: `${entry.voiceName} · ${formatDateTime(entry.createdAt)}`,
        filename: historyAudioFilename(entry),
      });
    },
    [toast],
  );

  const current = result
    ? { blob: result.blob, filename: result.filename }
    : preview
      ? { blob: preview.blob, filename: preview.filename }
      : null;

  const hasText = text.trim().length > 0;

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,320px)_minmax(0,1fr)_minmax(0,400px)]">
      {/* 左栏：引擎、音色、输出设置 */}
      <aside className="space-y-4">
        <Card className="space-y-3 p-4">
          <Field label="引擎">
            <Segmented
              fill
              value={provider}
              onChange={setProvider}
              options={[
                { value: 'mimo', label: 'MiMo' },
                { value: 'fish', label: 'Fish Audio' },
              ]}
            />
          </Field>
          {!configured && (
            <Alert tone="warning" title="尚未配置密钥">
              {adapter.label} 的 API Key 还没有配置，暂时无法用这个引擎合成。
            </Alert>
          )}
        </Card>

        <VoicePicker key={provider} provider={provider} value={voice} onChange={setVoice} enabled={configured} />

        <OutputSettings
          provider={provider}
          format={format}
          onFormat={setFormat}
          mp3Bitrate={mp3Bitrate}
          onMp3Bitrate={setMp3Bitrate}
          sampleRate={sampleRate}
          onSampleRate={setSampleRate}
          speed={speed}
          onSpeed={setSpeed}
          mimoSpeed={mimoSpeed}
          onMimoSpeed={setMimoSpeed}
          fishModel={fishModel}
          onFishModel={setFishModel}
        />
      </aside>

      {/* 中栏：文本与风格 */}
      <section className="space-y-4">
        <Card className="p-4">
          <Field
            label="合成文本"
            footer={`${text.length} 字`}
            hint={
              provider === 'mimo' && text.length > 1000
                ? '文本较长：MiMo 在整段音频生成完毕后才一次性返回；如果提示被截断，请分段合成。'
                : undefined
            }
          >
            <Textarea
              ref={textRef}
              rows={10}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder="输入要转换成语音的文字…"
              className="min-h-52"
            />
          </Field>
          <div className="mt-2 flex justify-end">
            <Button
              variant="ghost"
              size="sm"
              icon={<X className="size-3.5" aria-hidden />}
              onClick={() => setText('')}
              disabled={!text}
            >
              清空
            </Button>
          </div>
        </Card>

        <Card className="space-y-4 p-4">
          <SectionLabel>风格控制</SectionLabel>
          {directorOn ? (
            <div className="space-y-3">
              <Field label="角色" hint="人物的身份、性格底色、说话习惯">
                <Textarea rows={2} value={director.role} onChange={(event) => setDirector({ ...director, role: event.target.value })} />
              </Field>
              <Field label="场景" hint="此刻发生了什么、和谁说话、情绪处在什么位置">
                <Textarea rows={2} value={director.scene} onChange={(event) => setDirector({ ...director, scene: event.target.value })} />
              </Field>
              <Field label="指导" hint="语速、气息、停顿、重音、情绪起伏">
                <Textarea rows={4} value={director.guidance} onChange={(event) => setDirector({ ...director, guidance: event.target.value })} />
              </Field>
            </div>
          ) : (
            <Field
              hint={
                provider === 'mimo'
                  ? '用自然语言描述语气与风格，例如：用轻快上扬的语调向领导报喜，语速稍快，带着压抑不住的激动。'
                  : '会以 [提示] 的形式放在文本开头，作为整段的风格，例如：whispers sweetly。'
              }
            >
              <Textarea
                rows={3}
                value={style}
                onChange={(event) => setStyle(event.target.value)}
                placeholder={provider === 'mimo' ? '风格指令（可选）' : '整体风格提示（可选）'}
              />
            </Field>
          )}

          {provider === 'mimo' && (
            <button
              type="button"
              onClick={() => setDirectorOn((value) => !value)}
              className={cn('text-xs hover:underline', directorOn ? 'text-accent' : 'text-muted hover:text-ink')}
            >
              {directorOn ? '收起导演模式' : '导演模式：按角色 / 场景 / 指导刻画声音'}
            </button>
          )}

          <StyleTagPicker tags={adapter.styleTags} onPick={applyTag} />
        </Card>

        <div className="flex items-center gap-3">
          <Button
            variant="primary"
            size="lg"
            className="flex-1"
            icon={busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : <AudioWaveform className="size-5" aria-hidden />}
            onClick={() => void generate()}
            disabled={busy || !voice || !hasText || !configured}
          >
            {busy ? '合成中…' : '开始合成'}
          </Button>
          {busy && (
            <Button variant="secondary" size="lg" icon={<Square className="size-4" aria-hidden />} onClick={() => abortRef.current?.abort()}>
              取消
            </Button>
          )}
        </div>
        {!voice && <p className="text-xs text-faint">请先在左侧选择一个音色。</p>}
      </section>

      {/* 右栏：结果与最近生成 */}
      <aside className="space-y-4">
        {busy && (
          <Card className="space-y-4 p-5">
            <div className="flex items-center gap-3">
              <LoaderCircle className="size-5 animate-spin text-accent" aria-hidden />
              <div>
                <p className="text-sm font-medium text-ink">正在合成…</p>
                <p className="text-xs text-faint">已等待 {formatElapsed(elapsed)}</p>
              </div>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-line">
              <div className="h-full w-full animate-pulse rounded-full bg-accent" />
            </div>
            {received !== null && <p className="text-xs tabular-nums text-muted">已接收 {formatBytes(received)}</p>}
            <p className="text-xs leading-relaxed text-faint">
              {provider === 'mimo'
                ? 'MiMo 在整段音频生成完毕后一次性返回，文本越长等待越久。'
                : 'Fish 边生成边返回音频，上方是已接收的数据量。'}
            </p>
          </Card>
        )}

        {!busy && error !== null && <ErrorBar error={error} onRetry={() => void generate()} />}

        {!busy && current && (
          <Card className="space-y-3 p-4">
            {preview && !result && <p className="text-xs text-faint">来自历史记录 · {preview.title}</p>}
            <AudioPlayer src={current.blob} filename={current.filename} />
            {result && (
              <>
                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-xs">
                  <dt className="text-faint">引擎</dt>
                  <dd className="break-all text-ink">
                    {PROVIDER_LABELS[provider]} · {result.model}
                  </dd>
                  <dt className="text-faint">音色</dt>
                  <dd className="text-ink">{result.voice.name}</dd>
                  <dt className="text-faint">输出</dt>
                  <dd className="text-ink">
                    {FORMAT_LABELS[result.format]} · {formatBytes(result.blob.size)} · 耗时{' '}
                    {formatElapsed(result.elapsedMs)}
                  </dd>
                </dl>
                {result.finalText && (
                  <p className="text-xs leading-relaxed break-words text-muted">实际朗读的文本：{result.finalText}</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    icon={<Download className="size-3.5" aria-hidden />}
                    onClick={() => downloadBlob(result.blob, result.filename)}
                  >
                    下载
                  </Button>
                  <Button size="sm" icon={<RotateCcw className="size-3.5" aria-hidden />} onClick={() => void generate()}>
                    重新生成
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={<Copy className="size-3.5" aria-hidden />}
                    onClick={() => {
                      void navigator.clipboard.writeText(result.text);
                      toast.success('文本已复制');
                    }}
                  >
                    复制文本
                  </Button>
                </div>
              </>
            )}
          </Card>
        )}

        {!busy && !current && error === null && (
          <EmptyState
            icon={<AudioWaveform className="size-5" aria-hidden />}
            title="生成结果会显示在这里"
            description="选择引擎和音色，输入文本，然后点击“开始合成”。生成的音频可以在线试听，也可以下载为 MP3 / WAV。"
          />
        )}

        <RecentList
          entries={history.entries.slice(0, 8)}
          loaded={history.loaded}
          onSelect={(entry) => void loadPreview(entry)}
        />
      </aside>
    </div>
  );
}

/** 按分组排列的标签按钮，点一下插入到合成文本里。 */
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
    <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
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
                className="rounded-md border border-line bg-surface px-2 py-0.5 text-xs text-muted transition-colors hover:border-accent hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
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

function useMyFishModels(enabled: boolean) {
  const task = useAsyncTask<FishModelPage>();
  const { run } = task;

  const reload = useCallback(() => {
    if (enabled) void run(() => listMyFishModels(1));
  }, [enabled, run]);

  useEffect(() => {
    reload();
  }, [reload]);

  return { ...task, reload };
}

/** 左栏的音色选择：MiMo 预置、我的音色，Fish 引擎下再加上我的 Fish 模型。 */
function VoicePicker({
  provider,
  value,
  onChange,
  enabled,
}: {
  provider: ProviderId;
  value: VoiceRef | null;
  onChange: (voice: VoiceRef) => void;
  /** 该引擎是否已配置密钥；没有配置时不去做需要联网的读取。 */
  enabled: boolean;
}) {
  const store = useVoices();
  const [query, setQuery] = useState('');
  const keyword = query.trim().toLowerCase();
  const fishModels = useMyFishModels(provider === 'fish' && enabled);

  const local = store.voices.filter(
    (voice) =>
      !keyword ||
      voice.name.toLowerCase().includes(keyword) ||
      voice.description.toLowerCase().includes(keyword),
  );
  const presets = MIMO_PRESETS.filter(
    (preset) => !keyword || preset.name.toLowerCase().includes(keyword) || preset.id.toLowerCase().includes(keyword),
  );

  return (
    <Card className="space-y-4 p-4">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint" aria-hidden />
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索音色"
          aria-label="搜索音色"
          className="pl-9"
        />
      </div>

      {provider === 'mimo' && (
        <section className="space-y-2">
          <SectionLabel>预置音色</SectionLabel>
          <div className="grid grid-cols-3 gap-2">
            {presets.map((preset) => {
              const selected = value?.kind === 'preset' && value.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => onChange({ kind: 'preset', id: preset.id, name: preset.name })}
                  className={cn(
                    'rounded-lg border px-2 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
                    selected ? 'border-accent bg-accent-soft' : 'border-line hover:bg-surface-2',
                  )}
                >
                  <span className="block truncate text-sm font-medium text-ink">{preset.name}</span>
                  <span className="block truncate text-xs text-faint">
                    {[preset.gender, preset.lang === 'zh' ? '中文' : '英文'].filter(Boolean).join(' · ') || '默认'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-2">
        <div className="flex items-center justify-between">
          <SectionLabel>我的音色</SectionLabel>
          <span className="text-xs tabular-nums text-faint">{store.voices.length} 个</span>
        </div>
        {store.error && <Alert tone="danger" title="无法读取音色库">{store.error}</Alert>}
        {!store.loaded && !store.error && (
          <p className="flex items-center gap-1.5 text-xs text-faint">
            <Spinner />
            正在读取…
          </p>
        )}
        {store.loaded && !store.error && local.length === 0 && (
          <EmptyState
            className="px-3 py-5"
            title={keyword ? '没有匹配的音色' : '还没有自己的音色'}
            description="克隆一段音频样本，或用文字描述设计一个新音色。"
            action={
              <div className="flex gap-2">
                <Button size="sm" icon={<Fingerprint className="size-3.5" aria-hidden />} onClick={() => navigate('clone')}>
                  去克隆
                </Button>
                <Button size="sm" icon={<Sparkles className="size-3.5" aria-hidden />} onClick={() => navigate('design')}>
                  去设计
                </Button>
              </div>
            }
          />
        )}
        <div className="space-y-2">
          {local.map((voice) => {
            const selected = value?.kind === voice.kind && value.id === voice.id;
            return (
              <button
                key={voice.id}
                type="button"
                aria-pressed={selected}
                onClick={() => onChange({ kind: voice.kind, id: voice.id, name: voice.name })}
                className={optionRow(selected)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{voice.name}</span>
                  <span className="block truncate text-xs text-faint">
                    {voice.kind === 'sample' ? '克隆样本' : '设计音色'} · {formatDuration(voice.durationMs)}
                  </span>
                </span>
                {provider === 'fish' && (
                  <Badge tone={voice.fishModelId ? 'success' : 'neutral'}>
                    {voice.fishModelId ? '已建模' : '首次使用自动建模'}
                  </Badge>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {provider === 'fish' && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <SectionLabel>我的 Fish 模型</SectionLabel>
            <button
              type="button"
              onClick={() => navigate('voices', { tab: 'fish' })}
              className="inline-flex items-center gap-0.5 text-xs text-accent hover:underline"
            >
              管理
              <ArrowRight className="size-3" aria-hidden />
            </button>
          </div>
          {fishModels.status === 'running' && (
            <p className="flex items-center gap-1.5 text-xs text-faint">
              <Spinner />
              正在读取…
            </p>
          )}
          {fishModels.status === 'error' && (
            <Alert
              tone="danger"
              title="读取 Fish 模型失败"
              action={
                <Button size="sm" onClick={() => fishModels.reload()}>
                  重试
                </Button>
              }
            >
              <span className="text-xs break-words">{describeError(fishModels.error).detail}</span>
            </Alert>
          )}
          {fishModels.status === 'done' && fishModels.data?.items.length === 0 && (
            <p className="text-xs leading-relaxed text-faint">
              还没有 Fish 模型。选择“我的音色”合成时会自动创建，也可以去公开音色库挑选。
            </p>
          )}
          {fishModels.data?.items.map((model) => (
            <FishModelRow key={model._id} model={model} selected={value?.kind === 'fish-model' && value.id === model._id} onSelect={onChange} />
          ))}
          <button
            type="button"
            onClick={() => navigate('voices', { tab: 'public' })}
            className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-line px-3 py-2 text-xs text-muted transition-colors hover:border-accent hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
          >
            去公开音色库挑选
            <ArrowRight className="size-3" aria-hidden />
          </button>
        </section>
      )}
    </Card>
  );
}

function FishModelRow({
  model,
  selected,
  onSelect,
}: {
  model: FishModel;
  selected: boolean;
  onSelect: (voice: VoiceRef) => void;
}) {
  const ready = model.state === 'trained';
  return (
    <button
      type="button"
      aria-pressed={selected}
      disabled={!ready}
      title={ready ? undefined : `模型状态：${model.state}`}
      onClick={() => onSelect({ kind: 'fish-model', id: model._id, name: model.title })}
      className={cn(optionRow(selected), !ready && 'opacity-50')}
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-ink">{model.title}</span>
        <span className="block truncate text-xs text-faint">{model.languages?.join(' / ') || '语言未知'}</span>
      </span>
      <Badge tone={ready ? 'success' : 'warning'}>{ready ? '可用' : model.state}</Badge>
    </button>
  );
}

function OutputSettings({
  provider,
  format,
  onFormat,
  mp3Bitrate,
  onMp3Bitrate,
  sampleRate,
  onSampleRate,
  speed,
  onSpeed,
  mimoSpeed,
  onMimoSpeed,
  fishModel,
  onFishModel,
}: {
  provider: ProviderId;
  format: AudioFormat;
  onFormat: (format: AudioFormat) => void;
  mp3Bitrate: Mp3Bitrate;
  onMp3Bitrate: (bitrate: Mp3Bitrate) => void;
  sampleRate: number;
  onSampleRate: (rate: number) => void;
  speed: number;
  onSpeed: (speed: number) => void;
  mimoSpeed: MimoSpeed;
  onMimoSpeed: (speed: MimoSpeed) => void;
  fishModel: string;
  onFishModel: (model: string) => void;
}) {
  const modelOption = FISH_MODELS.find((item) => item.id === fishModel);
  const sampleRates = sampleRatesFor(format);

  return (
    <Card className="space-y-4 p-4">
      <SectionLabel>输出设置</SectionLabel>

      <Field
        label="格式"
        hint={
          format === 'pcm'
            ? 'PCM 是不带容器的裸采样数据，只能下载，无法在线试听。'
            : format === 'opus'
              ? 'Opus 体积小，适合语音通话与流媒体。'
              : undefined
        }
      >
        <Segmented
          fill
          value={format}
          onChange={onFormat}
          options={AUDIO_FORMATS[provider].map((id) => ({ value: id, label: FORMAT_LABELS[id] }))}
        />
      </Field>

      {provider === 'fish' && (
        <>
          <Field label="模型">
            <Select value={fishModel} onChange={(event) => onFishModel(event.target.value)}>
              {FISH_MODELS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
              {!modelOption && <option value={fishModel}>{fishModel}（自定义）</option>}
            </Select>
          </Field>
          {modelOption && <p className="-mt-2 text-xs leading-relaxed text-faint">{modelOption.note}</p>}

          {format === 'mp3' && (
            <Field label="MP3 码率">
              <Select value={String(mp3Bitrate)} onChange={(event) => onMp3Bitrate(Number(event.target.value) as Mp3Bitrate)}>
                {FISH_MP3_BITRATES.map((rate) => (
                  <option key={rate} value={String(rate)}>
                    {rate} kbps
                  </option>
                ))}
              </Select>
            </Field>
          )}

          {sampleRates.length > 0 && (
            <Field label="采样率">
              <Select value={String(sampleRate)} onChange={(event) => onSampleRate(Number(event.target.value))}>
                {sampleRates.map((rate) => (
                  <option key={rate} value={String(rate)}>
                    {rate / 1000} kHz
                  </option>
                ))}
              </Select>
            </Field>
          )}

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
      )}

      {provider === 'mimo' && (
        <Field label="语速" hint="MiMo 没有语速参数，这里会转换成一句文字指令附加到风格里。">
          <Segmented
            fill
            value={mimoSpeed}
            onChange={onMimoSpeed}
            options={[
              { value: 'slow', label: '慢' },
              { value: 'normal', label: '正常' },
              { value: 'fast', label: '快' },
            ]}
          />
        </Field>
      )}
    </Card>
  );
}

function RecentList({
  entries,
  loaded,
  onSelect,
}: {
  entries: HistoryEntry[];
  loaded: boolean;
  onSelect: (entry: HistoryEntry) => void;
}) {
  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center justify-between">
        <SectionLabel>最近生成</SectionLabel>
        <button
          type="button"
          onClick={() => navigate('history')}
          className="inline-flex items-center gap-0.5 text-xs text-accent hover:underline"
        >
          全部
          <ArrowRight className="size-3" aria-hidden />
        </button>
      </div>
      {!loaded && <Spinner />}
      {loaded && entries.length === 0 && <p className="text-xs text-faint">还没有生成记录。</p>}
      <ul className="space-y-1">
        {entries.map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              onClick={() => onSelect(entry)}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm text-ink">{truncate(entry.text, 28)}</span>
                <span className="block truncate text-xs text-faint">
                  {entry.voiceName} · {entry.durationMs > 0 ? formatDuration(entry.durationMs) : FORMAT_LABELS[entry.format]}
                </span>
              </span>
              <ProviderBadge provider={entry.provider} />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
