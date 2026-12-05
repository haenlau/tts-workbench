import { useRef, useState } from 'react';
import { ArrowRight, Lightbulb, Save, Sparkles } from 'lucide-react';
import { useEngineConfig } from '../api/config';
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
  Textarea,
  Toggle,
} from '../components/ui';
import { formatDuration, formatElapsed, isAbortError, uid } from '../lib/format';
import { useElapsed } from '../lib/hooks';
import { navigate } from '../lib/router';
import { fishDesign, type FishDesignCandidate } from '../providers/fish';
import { mimoDesignPreview } from '../providers/mimo';
import {
  DESIGN_DIMENSIONS,
  DESIGN_PITFALLS,
  FISH_DESIGN_LANGUAGES,
  FISH_REFERENCE_TEXT_MAX,
  MIMO_DESIGN_EXAMPLES,
} from '../providers/presets';
import type { ProviderId, SynthResult } from '../providers/types';
import type { LocalVoice } from '../storage/db';
import { useSettings } from '../storage/settings';
import { putVoice } from '../storage/voices';

const DEFAULT_PREVIEW_TEXT = '夜已经深了，城市还在呼吸。欢迎收听今晚的节目。';
const MAX_DESCRIPTION = 2000;

interface SaveState {
  saving: boolean;
  /** 保存成功后的本地音色 ID。 */
  voiceId?: string;
}

export function DesignPage() {
  const settings = useSettings();
  const config = useEngineConfig().config;
  const toast = useToast();

  const [provider, setProvider] = useState<ProviderId>(settings.defaultProvider);
  const [description, setDescription] = useState('');
  const [name, setName] = useState('设计音色');
  const [text, setText] = useState(DEFAULT_PREVIEW_TEXT);
  const [polish, setPolish] = useState(true);
  const [count, setCount] = useState(2);
  const [language, setLanguage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [mimoResult, setMimoResult] = useState<SynthResult | null>(null);
  const [candidates, setCandidates] = useState<FishDesignCandidate[]>([]);
  const [saveStates, setSaveStates] = useState<Record<string, SaveState>>({});
  const abortRef = useRef<AbortController | null>(null);
  const elapsed = useElapsed(busy);

  const configured = Boolean(config?.providers?.[provider]?.configured);
  const trimmedDescription = description.trim();
  const previewText = text.trim();
  const canGenerate =
    configured &&
    !busy &&
    trimmedDescription.length > 0 &&
    trimmedDescription.length <= MAX_DESCRIPTION &&
    (provider === 'mimo' ? polish || previewText.length > 0 : previewText.length > 0);

  const generate = async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError(null);
    setMimoResult(null);
    setCandidates([]);
    try {
      if (provider === 'mimo') {
        const outcome = await mimoDesignPreview({
          description: trimmedDescription,
          text: previewText,
          polishText: polish,
          format: 'mp3',
          signal: controller.signal,
        });
        controller.signal.throwIfAborted();
        setMimoResult(outcome);
      } else {
        const list = await fishDesign({
          instruction: trimmedDescription,
          referenceText: previewText,
          n: count,
          language,
          signal: controller.signal,
        });
        controller.signal.throwIfAborted();
        setCandidates(list);
      }
    } catch (err) {
      if (!isAbortError(err)) setError(err);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  };

  /** 把一段试听音频连同它的描述存进音色库。 */
  const save = async (key: string, audio: Blob, audioFormat: 'mp3' | 'wav', spokenText: string, durationMs: number, voiceName: string) => {
    setSaveStates((previous) => ({ ...previous, [key]: { saving: true } }));
    try {
      // 候选没有给出时长时自己量一下；PCM 等解不了的格式量不到就记 0
      const measured = durationMs || (await probeAudio(audio).catch(() => null))?.durationMs || 0;
      const now = Date.now();
      const voice: LocalVoice = {
        id: uid(),
        name: voiceName,
        kind: 'design',
        description: trimmedDescription,
        transcript: spokenText,
        durationMs: measured,
        audioFormat,
        sizeBytes: audio.size,
        createdAt: now,
        updatedAt: now,
      };
      await putVoice(voice, audio);
      setSaveStates((previous) => ({ ...previous, [key]: { saving: false, voiceId: voice.id } }));
      toast.success(`已保存为音色「${voice.name}」，可以去工作台使用了。`);
    } catch (err) {
      setSaveStates((previous) => ({ ...previous, [key]: { saving: false } }));
      setError(err);
    }
  };

  const baseName = name.trim() || '设计音色';

  const insertDimension = (example: string) => {
    setDescription((previous) => {
      const current = previous.trimEnd();
      if (!current) return `${example}，`;
      return /[,，。；;]$/.test(current) ? `${current}${example}，` : `${current}，${example}，`;
    });
  };

  const hasResults = mimoResult !== null || candidates.length > 0;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,440px)_minmax(0,1fr)]">
      <section className="space-y-4">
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
              {PROVIDER_LABELS[provider]} 的 API Key 还没有配置，暂时无法设计音色。
            </Alert>
          )}
        </Card>

        <Card className="space-y-4 p-4">
          <SectionLabel>音色描述</SectionLabel>
          <Field
            footer={`${description.length} / ${MAX_DESCRIPTION}`}
            hint="1–4 句即可，中英文都可以。把性别年龄、音色质感、情绪语气、语速节奏里的几项说具体。"
          >
            <Textarea
              rows={6}
              value={description}
              maxLength={MAX_DESCRIPTION}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="例如：一位年迈的老先生，说带北方口音的普通话，语速缓慢而沉稳，嗓音略带沙哑和沧桑感，像在讲故事。"
            />
          </Field>

          <div className="space-y-1.5">
            <p className="text-xs text-faint">点一下补充一个维度：</p>
            <div className="flex flex-wrap gap-1.5">
              {DESIGN_DIMENSIONS.map((dimension) => (
                <button
                  key={dimension.label}
                  type="button"
                  title={dimension.example}
                  onClick={() => insertDimension(dimension.example)}
                  className="rounded-md border border-line bg-surface px-2 py-0.5 text-xs text-muted transition-colors hover:border-accent hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
                >
                  {dimension.label}
                </button>
              ))}
            </div>
          </div>

          <details className="rounded-lg border border-line bg-surface-2">
            <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-muted select-none">
              参考示例（点击填入）
            </summary>
            <ul className="space-y-1 px-3 pb-3">
              {MIMO_DESIGN_EXAMPLES.map((example) => (
                <li key={example.label}>
                  <button
                    type="button"
                    onClick={() => setDescription(example.text)}
                    className="w-full rounded-md px-2 py-1.5 text-left text-xs leading-relaxed text-muted hover:bg-surface hover:text-ink"
                  >
                    <span className="mr-1.5 font-medium text-ink">{example.label}</span>
                    {example.text}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        </Card>

        <Card className="space-y-4 p-4">
          <SectionLabel>试听设置</SectionLabel>
          <Field label="音色名称" hint="保存到音色库时使用的名字。">
            <Input value={name} onChange={(event) => setName(event.target.value)} maxLength={60} />
          </Field>

          {provider === 'mimo' ? (
            <>
              <Field label="试听文本" hint="贴合音色的文本，效果最好。">
                <Textarea rows={3} value={text} onChange={(event) => setText(event.target.value)} />
              </Field>
              <Toggle
                checked={polish}
                onChange={setPolish}
                label="自动润色 / 生成试听文本"
                description="开启后模型会按音色润色试听文本；文本留空时直接生成一段。"
              />
            </>
          ) : (
            <>
              <Field
                label="试听文本"
                footer={`${text.length} / ${FISH_REFERENCE_TEXT_MAX}`}
                hint="Fish 的每个候选都会朗读这段文字，最多 150 个字符。"
              >
                <Textarea
                  rows={3}
                  value={text}
                  maxLength={FISH_REFERENCE_TEXT_MAX}
                  onChange={(event) => setText(event.target.value)}
                />
              </Field>
              <Field label="候选数量" hint="按请求计费（$0.01），与候选数量无关：多要几个不额外收费。">
                <Segmented
                  fill
                  value={String(count)}
                  onChange={(value) => setCount(Number(value))}
                  options={['1', '2', '3', '4'].map((value) => ({ value, label: `${value} 个` }))}
                />
              </Field>
              <Field label="语言">
                <Select value={language} onChange={(event) => setLanguage(event.target.value)}>
                  {FISH_DESIGN_LANGUAGES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </Select>
              </Field>
            </>
          )}
        </Card>

        <Button
          variant="primary"
          size="lg"
          className="w-full"
          loading={busy}
          disabled={!canGenerate}
          icon={<Sparkles className="size-5" aria-hidden />}
          onClick={() => void generate()}
        >
          {busy ? `正在生成… 已等待 ${formatElapsed(elapsed)}` : '生成音色'}
        </Button>
      </section>

      <section className="space-y-4">
        {!busy && error !== null && <ErrorBar error={error} onRetry={hasResults ? undefined : () => void generate()} />}

        {!busy && !hasResults && error === null && (
          <EmptyState
            icon={<Sparkles className="size-5" aria-hidden />}
            title="用文字描述，造一个新音色"
            description="写下你想要的声音，引擎会生成对应的音色并朗读一段试听。满意的结果可以保存到音色库，之后在 MiMo 和 Fish 上都能使用。"
          />
        )}

        {mimoResult && (
          <ResultCard
            title="MiMo 设计的音色"
            provider="mimo"
            audio={mimoResult.audio}
            durationMs={0}
            spokenText={mimoResult.finalText ?? previewText}
            saveState={saveStates.mimo}
            onSave={() =>
              void save(
                'mimo',
                mimoResult.audio,
                mimoResult.format === 'wav' ? 'wav' : 'mp3',
                mimoResult.finalText ?? previewText,
                0,
                baseName,
              )
            }
            onGo={(voiceId) => navigate('studio', { provider, kind: 'design', id: voiceId })}
          />
        )}

        {candidates.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs text-faint">Fish 返回了 {candidates.length} 个候选，挑最满意的一个保存。</p>
            <div className="grid gap-4 md:grid-cols-2">
              {candidates.map((candidate, index) => (
                <ResultCard
                  key={candidate.id}
                  title={`候选 ${index + 1}`}
                  provider="fish"
                  audio={candidate.audio}
                  durationMs={candidate.durationMs}
                  spokenText={candidate.text}
                  saveState={saveStates[candidate.id]}
                  onSave={() => void save(candidate.id, candidate.audio, 'wav', candidate.text, candidate.durationMs, `${baseName} ${index + 1}`)}
                  onGo={(voiceId) => navigate('studio', { provider, kind: 'design', id: voiceId })}
                />
              ))}
            </div>
          </div>
        )}

        {!busy && !hasResults && (
          <Card className="space-y-2 p-4">
            <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
              <Lightbulb className="size-4 text-warning" aria-hidden />
              怎样写好音色描述
            </p>
            <ul className="space-y-1.5 text-xs leading-relaxed text-muted">
              {DESIGN_PITFALLS.map((item) => (
                <li key={item}>· {item}</li>
              ))}
            </ul>
          </Card>
        )}
      </section>
    </div>
  );
}

function ResultCard({
  title,
  provider,
  audio,
  durationMs,
  spokenText,
  saveState,
  onSave,
  onGo,
}: {
  title: string;
  provider: ProviderId;
  audio: Blob;
  durationMs: number;
  spokenText: string;
  saveState: SaveState | undefined;
  onSave: () => void;
  onGo: (voiceId: string) => void;
}) {
  const savedVoiceId = saveState?.voiceId;
  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ProviderBadge provider={provider} />
          <span className="text-sm font-medium text-ink">{title}</span>
        </div>
        {durationMs > 0 && <span className="text-xs tabular-nums text-faint">{formatDuration(durationMs)}</span>}
      </div>
      <AudioPlayer src={audio} />
      <p className="text-xs leading-relaxed break-words text-faint">朗读内容：{spokenText}</p>
      <div className="flex items-center gap-2">
        {savedVoiceId ? (
          <>
            <Badge tone="success">已保存到音色库</Badge>
            <Button size="sm" icon={<ArrowRight className="size-3.5" aria-hidden />} onClick={() => onGo(savedVoiceId)}>
              去工作台使用
            </Button>
          </>
        ) : (
          <Button size="sm" variant="primary" icon={<Save className="size-3.5" aria-hidden />} loading={saveState?.saving} onClick={onSave}>
            保存为音色
          </Button>
        )}
      </div>
    </Card>
  );
}
