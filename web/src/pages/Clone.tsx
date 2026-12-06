import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Download, Fingerprint, Server, Upload, X } from 'lucide-react';
import { downloadBlob } from '../audio/download';
import { analyzeBlob, probeAudio, renderWav } from '../audio/decode';
import type { Playable } from '../audio/player';
import { sniffAudio } from '../audio/wav';
import { Audition } from '../components/Audition';
import { ErrorBar } from '../components/ErrorBar';
import { useToast } from '../components/Toast';
import { TrackRow } from '../components/TrackRow';
import { Badge, Button, Card, Field, IconButton, Input, Spinner, Textarea } from '../components/ui';
import { previewTrackId } from '../components/voicePreview';
import { cn } from '../lib/cn';
import { formatBytes, formatDuration, safeFileName, uid } from '../lib/format';
import { navigate } from '../lib/router';
import { createModelFromVoice } from '../providers/fish';
import type { VoiceRef } from '../providers/types';
import type { LocalVoice } from '../storage/db';
import { patchVoice, putVoice } from '../storage/voices';

/** MiMo 对克隆样本的要求：base64 之后不超过 10 MB，换算回原始字节约 7.5 MB。 */
const MIMO_RAW_LIMIT = (10 * 1024 * 1024 * 3) / 4;

interface DraftClip {
  id: string;
  file: File;
  durationMs: number | null;
  sampleRate: number;
  status: 'probing' | 'ok' | 'error';
  error?: string;
}

interface SavedVoice {
  voice: LocalVoice;
  audio: Blob;
}

/** 音色库“我的克隆”里的克隆面板：上传样本 → 填写信息 → 保存到我的音色。 */
export function ClonePanel() {
  const [drafts, setDrafts] = useState<DraftClip[]>([]);
  const [dragging, setDragging] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [transcript, setTranscript] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<SavedVoice | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const probing = useRef(new Set<string>());

  const addFiles = (list: FileList | null) => {
    if (!list) return;
    const isAudio = (file: File) =>
      file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|opus|flac|webm)$/i.test(file.name);
    const accepted = Array.from(list).filter(isAudio);
    if (accepted.length !== list.length) setError(new Error('已忽略不是音频的文件。'));
    if (!accepted.length) return;
    setSaved(null);
    setDrafts((previous) => [
      ...previous,
      ...accepted.map((file) => ({
        id: uid(),
        file,
        durationMs: null,
        sampleRate: 0,
        status: 'probing' as const,
      })),
    ]);
  };

  // 读取每段样本的时长和采样率。每个片段只探测一次。
  useEffect(() => {
    for (const clip of drafts) {
      if (clip.status !== 'probing' || probing.current.has(clip.id)) continue;
      probing.current.add(clip.id);
      const clipId = clip.id;
      const update = (changes: Partial<DraftClip>) =>
        setDrafts((previous) => previous.map((item) => (item.id === clipId ? { ...item, ...changes } : item)));
      probeAudio(clip.file).then(
        (info) => update({ status: 'ok', durationMs: info.durationMs, sampleRate: info.sampleRate }),
        (reason: unknown) =>
          update({
            status: 'error',
            error: reason instanceof Error ? reason.message : String(reason),
          }),
      );
    }
  }, [drafts]);

  const ready = drafts.filter((clip) => clip.status === 'ok');
  const probingAny = drafts.some((clip) => clip.status === 'probing');
  const totalMs = ready.reduce((sum, clip) => sum + (clip.durationMs ?? 0), 0);

  // 估算大小用：只有一段、且扩展名是 MP3 / WAV 时按保留原文件计算。真正是否保留以保存时读到的文件头为准。
  const keepOriginal = ready.length === 1 && /\.(mp3|wav)$/i.test(ready[0].file.name);
  const estimatedBytes = keepOriginal
    ? ready[0].file.size
    : ready.reduce((sum, clip) => sum + ((clip.durationMs ?? 0) / 1000) * Math.min(44100, Math.max(16000, clip.sampleRate || 44100)) * 2, 0) + 44;
  const overMimoLimit = estimatedBytes > MIMO_RAW_LIMIT;

  const handleSave = useCallback(async () => {
    const voiceName = name.trim();
    if (!ready.length) {
      setError(new Error('请先添加至少一段能读取的音频样本。'));
      return;
    }
    if (!voiceName) {
      setError(new Error('请给这个音色起一个名字。'));
      return;
    }

    setSaving(true);
    setError(null);
    try {
      let audio: Blob | null = null;
      let audioFormat: 'mp3' | 'wav' = 'wav';
      // MiMo 只接受 MP3 / WAV，所以这两种格式原样保存；其它格式（或多段样本）合并成单声道 WAV
      if (ready.length === 1) {
        const family = sniffAudio(new Uint8Array(await ready[0].file.arrayBuffer()));
        if (family === 'mp3' || family === 'wav') {
          audio = ready[0].file;
          audioFormat = family;
        }
      }
      let durationMs = ready.length === 1 ? ready[0].durationMs : null;
      if (!audio) {
        // 多段样本之间留 300ms 静音，避免首尾相接时听起来黏在一起
        audio = await renderWav(ready.map((clip) => clip.file), { gapMs: ready.length > 1 ? 300 : 0 });
        audioFormat = 'wav';
        durationMs = null;
      }
      if (durationMs === null) durationMs = (await probeAudio(audio)).durationMs;
      const now = Date.now();
      const voice: LocalVoice = {
        id: uid(),
        name: voiceName,
        kind: 'sample',
        description: description.trim(),
        transcript: transcript.trim(),
        durationMs,
        audioFormat,
        sizeBytes: audio.size,
        createdAt: now,
        updatedAt: now,
      };
      await putVoice(voice, audio);
      setSaved({ voice, audio });
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  }, [ready, name, description, transcript]);

  const reset = () => {
    setDrafts([]);
    setName('');
    setDescription('');
    setTranscript('');
    setSaved(null);
    setError(null);
  };

  if (saved) {
    return <SavedPanel saved={saved} onReset={reset} />;
  }

  return (
    <div className="space-y-4">
      <Card glass className="space-y-3 rounded-[24px] p-4 sm:p-5">
        <div>
          <h3 className="type-section-title text-[16px] text-ink">克隆一个新音色</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-faint">上传一段干净的人声，保存后就能在两家引擎上使用。</p>
        </div>
        <div
          role="button"
          tabIndex={0}
          aria-label="添加音频样本"
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            addFiles(event.dataTransfer.files);
          }}
          className={cn(
            'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-8 text-center transition-colors',
            'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
            dragging ? 'border-accent bg-accent-soft' : 'border-line-strong hover:bg-surface-2',
          )}
        >
          <Upload className="size-6 text-faint" aria-hidden />
          <p className="text-sm font-medium text-ink">点击选择，或把音频文件拖到这里</p>
          <p className="max-w-md text-xs leading-relaxed text-faint">
            支持 MP3 / WAV / M4A / OGG / FLAC，可以一次选多段。建议单段 10 秒以上，安静、只有一个人说话。
          </p>
          <input
            ref={inputRef}
            type="file"
            multiple
            hidden
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.opus,.flac"
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = '';
            }}
          />
        </div>

        {drafts.length > 0 && (
          <ul className="space-y-2">
            {drafts.map((clip, index) => (
              <li
                key={clip.id}
                className="flex items-center gap-3 rounded-lg border border-line bg-surface-2 px-3 py-2"
              >
                <span className="w-6 shrink-0 text-center text-xs tabular-nums text-faint">{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">{clip.file.name}</span>
                  <span className="block text-xs text-faint">
                    {clip.status === 'probing' && '正在读取…'}
                    {clip.status === 'ok' && `${formatDuration(clip.durationMs ?? 0)} · ${clip.sampleRate / 1000} kHz`}
                    {clip.status === 'error' && `无法读取：${clip.error}`}
                  </span>
                </span>
                <button
                  type="button"
                  aria-label="移除"
                  title="移除"
                  onClick={() => setDrafts((previous) => previous.filter((item) => item.id !== clip.id))}
                  className="rounded-md p-1 text-faint hover:bg-surface hover:text-danger"
                >
                  <X className="size-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card glass className="space-y-4 rounded-[24px] p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-ink">音色信息</h3>
        <Field label="名称" hint="给这个音色起个容易认出的名字。">
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="例如：我的声音" maxLength={60} />
        </Field>
        <Field label="备注">
          <Input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="可选" maxLength={200} />
        </Field>
        <Field
          label="样本里说的话"
          hint="可选。提供给 Fish 建模能提升发音准确度；多段样本请按顺序写在一起。"
        >
          <Textarea rows={4} value={transcript} onChange={(event) => setTranscript(event.target.value)} placeholder="把样本里的文字逐字写在这里…" />
        </Field>

        {ready.length > 0 && (
          <div className="space-y-1.5 rounded-lg bg-surface-2 px-3 py-2.5 text-xs text-muted">
            <p>
              有效样本 {ready.length} 段，共 {formatDuration(totalMs)}
              {totalMs > 0 && totalMs < 10000 && <span className="text-warning">（偏短，建议 10 秒以上）</span>}
            </p>
            <p>
              保存为 {keepOriginal ? '原始格式' : '单声道 WAV'}，约 {formatBytes(estimatedBytes)}
              {overMimoLimit && <span className="text-warning">，超过 MiMo 的 10 MB 上限，将不能用于 MiMo</span>}
            </p>
          </div>
        )}
        {probingAny && (
          <p className="flex items-center gap-1.5 text-xs text-faint">
            <Spinner />
            正在读取音频信息…
          </p>
        )}

        <Button
          variant="primary"
          size="lg"
          className="w-full"
          loading={saving}
          disabled={probingAny || drafts.length === 0}
          icon={<Fingerprint className="size-4" aria-hidden />}
          onClick={() => void handleSave()}
        >
          保存到我的音色
        </Button>
        {error !== null && !saving && <ErrorBar error={error} />}
      </Card>

      <Card className="space-y-2 p-4">
        <h3 className="text-sm font-semibold text-ink">样本要求</h3>
        <ul className="space-y-1.5 text-xs leading-relaxed text-muted">
          <li>· 干净的单人语音，没有背景音乐、混响或多人同时说话；1–2 分钟的清晰语音效果最好。</li>
          <li>· MiMo 每次合成都随请求携带样本，base64 后不能超过 10 MB，过长的样本请先裁剪。</li>
          <li>· 非 MP3 / WAV 的文件、或多段样本，保存时会自动合并为一条单声道 WAV。</li>
        </ul>
      </Card>
    </div>
  );
}

/** 保存成功后的后续操作：试听样本、试听克隆效果、创建 Fish 模型、带去工作台。 */
function SavedPanel({ saved, onReset }: { saved: SavedVoice; onReset: () => void }) {
  const toast = useToast();
  const [fishModelId, setFishModelId] = useState(saved.voice.fishModelId);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [track, setTrack] = useState<Playable | null>(null);

  const voiceRef: VoiceRef = { kind: 'sample', id: saved.voice.id, name: saved.voice.name, fishModelId };
  const filename = `${safeFileName(saved.voice.name)}.${saved.voice.audioFormat}`;

  // 试听用的轨道和音色选择器里的是同一条（同一个 ID），波形在这里先算好
  useEffect(() => {
    let cancelled = false;
    const { id, name, audioFormat, durationMs } = saved.voice;
    void analyzeBlob(saved.audio).then((analysis) => {
      if (cancelled) return;
      setTrack({
        id: previewTrackId({ kind: 'sample', id, name }),
        title: name,
        subtitle: '音色样本',
        blob: saved.audio,
        format: audioFormat,
        filename: `${safeFileName(name)}.${audioFormat}`,
        durationMs: analysis?.durationMs ?? durationMs,
        peaks: analysis?.peaks,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [saved]);

  const createModel = async () => {
    setCreating(true);
    setError(null);
    try {
      const model = await createModelFromVoice(saved.voice);
      await patchVoice(saved.voice.id, { fishModelId: model._id });
      setFishModelId(model._id);
      toast.success(`已创建 Fish 模型「${model.title}」`);
    } catch (err) {
      setError(err);
    } finally {
      setCreating(false);
    }
  };

  return (
    <Card className="space-y-4 p-4">
      <div>
        <Badge tone="success">已保存到我的音色</Badge>
        <h3 className="mt-2 text-base font-semibold text-ink">{saved.voice.name}</h3>
        <p className="mt-1 text-xs text-faint">
          克隆音色 · {formatDuration(saved.voice.durationMs)} · {saved.voice.audioFormat.toUpperCase()} ·{' '}
          {formatBytes(saved.voice.sizeBytes)}
        </p>
      </div>

      {track ? (
        <TrackRow
          track={track}
          extra={
            <IconButton label="下载样本" onClick={() => downloadBlob(saved.audio, filename)}>
              <Download className="size-4" aria-hidden />
            </IconButton>
          }
        />
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-faint">
          <Spinner />
          正在读取样本…
        </p>
      )}

      <div>
        <h4 className="mb-2 text-xs font-medium text-muted">试听克隆效果</h4>
        <Audition voice={voiceRef} />
      </div>

      <div className="space-y-3 border-t border-line pt-4">
        <h4 className="text-xs font-medium text-muted">后续操作</h4>
        <p className="text-xs leading-relaxed text-faint">
          现在就可以去创作台用这个音色合成。第一次在 Fish 上使用时会自动创建模型，也可以在这里先建好。
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<ArrowRight className="size-4" aria-hidden />} onClick={() => navigate('studio', { provider: 'fish', kind: 'sample', id: saved.voice.id })}>
            用 Fish 合成
          </Button>
          <Button icon={<ArrowRight className="size-4" aria-hidden />} onClick={() => navigate('studio', { provider: 'mimo', kind: 'sample', id: saved.voice.id })}>
            用 MiMo 合成
          </Button>
        </div>
        {fishModelId ? (
          <p className="text-xs text-success">Fish 模型已创建，可直接使用。</p>
        ) : (
          <Button icon={<Server className="size-4" aria-hidden />} loading={creating} onClick={() => void createModel()}>
            立即创建 Fish 模型
          </Button>
        )}
        {error !== null && !creating && <ErrorBar error={error} />}
      </div>

      <Button variant="ghost" icon={<Fingerprint className="size-4" aria-hidden />} onClick={onReset}>
        继续克隆下一个
      </Button>
    </Card>
  );
}
