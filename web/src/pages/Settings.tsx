import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Activity, Database, Download, Eye, EyeOff, KeyRound, Trash2, Upload } from 'lucide-react';
import { useAccessStatus } from '../api/access';
import { useEngineConfig } from '../api/config';
import { downloadBlob } from '../audio/download';
import { ConfirmDialog } from '../components/Dialog';
import { ErrorBar } from '../components/ErrorBar';
import { PROVIDER_LABELS, ProviderBadge } from '../components/ProviderBadge';
import { useToast } from '../components/Toast';
import { Alert, Badge, Button, Card, Field, Input, Segmented, Select, Toggle } from '../components/ui';
import { describeError } from '../lib/errors';
import { fileStamp, formatBytes } from '../lib/format';
import { setTheme, THEME_ICONS, THEME_META, THEME_ORDER, useAsyncTask, useTheme } from '../lib/hooks';
import { getProvider } from '../providers';
import { FISH_MODELS, FISH_MP3_BITRATES, FORMAT_LABELS } from '../providers/presets';
import type { AudioFormat, Mp3Bitrate, ProviderId } from '../providers/types';
import { exportBackup, importBackup } from '../storage/backup';
import { getStorageUsage, type StorageUsage } from '../storage/db';
import { clearHistory, useHistory } from '../storage/history';
import { updateSettings, useSettings } from '../storage/settings';
import { clearVoices, useVoices } from '../storage/voices';

const APP_VERSION = '2.0.0';

interface ConfirmState {
  title: string;
  message: ReactNode;
  confirmLabel: string;
  action: () => Promise<void>;
}

export function SettingsPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <h2 className="text-base font-semibold text-ink">设置</h2>
        <p className="mt-1 text-sm text-faint">引擎、访问码、默认参数和本地数据。密钥只在服务端，这里能改的都是这台浏览器自己的偏好。</p>
      </header>

      <Section
        title="引擎"
        description="两家的密钥保存在 Cloudflare Worker 的环境变量里，浏览器接触不到。这里只能查看配置状态并测试连通性。"
      >
        <div className="grid gap-4 md:grid-cols-2">
          <EngineCard provider="fish" />
          <EngineCard provider="mimo" />
        </div>
      </Section>

      <AccessSection />

      <Section title="默认参数" description="新打开创作台时的初始选项，随时可以在页面里临时修改。">
        <DefaultsSection />
      </Section>

      <Section title="外观">
        <ThemeSection />
      </Section>

      <Section
        title="本地数据"
        description="音色、素材库和它们的音频都保存在这台浏览器的 IndexedDB 里，不会上传到任何服务器。清除浏览器数据会一并丢失，建议定期导出备份。"
      >
        <StorageSection />
      </Section>

      <Section title="关于">
        <div className="space-y-1.5 text-xs leading-relaxed text-muted">
          <p>Air1 v{APP_VERSION} · 同时接入 Fish Audio 与小米 MiMo，部署在 Cloudflare Workers。</p>
          <p>
            引擎文档：
            <a
              href="https://docs.fish.audio/developer-guide/getting-started/quickstart"
              target="_blank"
              rel="noreferrer"
              className="text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
            >
              Fish Audio 快速开始
            </a>
            {' · '}
            <a
              href="https://mimo.mi.com/docs/zh-CN/quick-start/usage-guide/audio/speech-synthesis-v2.5"
              target="_blank"
              rel="noreferrer"
              className="text-ink underline decoration-line-strong underline-offset-2 hover:decoration-ink"
            >
              MiMo 语音合成
            </a>
          </p>
        </div>
      </Section>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card className="p-5">
      <SectionHeading title={title} description={description} />
      {children}
    </Card>
  );
}

function SectionHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-4">
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {description && <p className="mt-1 text-xs leading-relaxed text-faint">{description}</p>}
    </div>
  );
}

const secretName = (name: string): ReactNode => (
  <code className="rounded bg-surface px-1 py-0.5">{name}</code>
);

// ------------------------------------------------------------------ 引擎

function EngineCard({ provider }: { provider: ProviderId }) {
  const config = useEngineConfig().config;
  const adapter = getProvider(provider);
  const test = useAsyncTask<string>();
  const configured = Boolean(config?.providers?.[provider]?.configured);

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface-2 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ProviderBadge provider={provider} />
          <span className="text-sm font-medium text-ink">{PROVIDER_LABELS[provider]}</span>
        </div>
        <Badge tone={configured ? 'success' : 'warning'}>{configured ? '已配置密钥' : '未配置密钥'}</Badge>
      </div>
      <p className="text-xs leading-relaxed text-muted">
        {provider === 'mimo'
          ? 'OpenAI 兼容接口。三个 TTS 模型分别对应预置音色、音色设计、音色克隆。'
          : '原生 REST 接口。/v1/tts 负责合成，/v1/voice-design 负责音色设计，/model 负责克隆模型管理。'}
      </p>
      <Button
        icon={<Activity className="size-4" aria-hidden />}
        loading={test.status === 'running'}
        disabled={!configured || test.status === 'running'}
        onClick={() => void test.run(() => adapter.testConnection())}
      >
        测试连接
      </Button>
      {test.status === 'done' && test.data && <Alert tone="success">{test.data}</Alert>}
      {test.status === 'error' && <ErrorBar error={test.error} />}
      {!configured && (
        <Alert tone="warning" title="还没有配置密钥">
          线上：在 Cloudflare 控制台 Worker → Settings → Variables and Secrets 里添加{' '}
          {secretName(provider === 'mimo' ? 'MIMO_API_KEY' : 'FISH_API_KEY')}（选择 Secret 类型）。本地：写入项目根目录的{' '}
          {secretName('.dev.vars')}。
        </Alert>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 访问码

function AccessSection() {
  const config = useEngineConfig().config;
  const access = useAccessStatus();
  const saved = useSettings().accessCode;
  const toast = useToast();
  const [code, setCode] = useState(saved);
  const [visible, setVisible] = useState(false);

  if (!config?.accessRequired) {
    return (
      <Card className="p-5">
        <Alert tone="info" title="未启用访问码">
          Worker 没有设置 {secretName('ACCESS_CODE')}，任何能打开这个网址的人都可以使用内置的引擎额度。要限制访问，请在
          Cloudflare 控制台为 Worker 添加这个 Secret。
        </Alert>
      </Card>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!code.trim()) return;
    updateSettings({ accessCode: code.trim() });
    toast.info('访问码已更新，正在重新校验。');
  };

  return (
    <Card className="p-5">
      <SectionHeading
        title="访问码"
        description="访问码只保存在当前浏览器里，每次请求通过请求头带给 Worker 校验，不会转发给引擎。"
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <KeyRound className="size-4 text-faint" aria-hidden />
        {access.state === 'ok' ? (
          <Badge tone="success">访问码有效</Badge>
        ) : access.state === 'unknown' ? (
          <span className="text-xs text-muted">正在校验…</span>
        ) : (
          <>
            <Badge tone="danger">访问码无效</Badge>
            {access.error && <span className="text-xs break-words text-danger">{access.error}</span>}
          </>
        )}
      </div>
      <form onSubmit={submit} className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-64 flex-1">
          <Input
            type={visible ? 'text' : 'password'}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder="输入新的访问码"
            autoComplete="off"
            spellCheck={false}
            className="pr-10"
          />
          <button
            type="button"
            aria-label={visible ? '隐藏访问码' : '显示访问码'}
            onClick={() => setVisible((value) => !value)}
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1 text-faint hover:text-ink"
          >
            {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
          </button>
        </div>
        <Button type="submit" variant="primary" disabled={!code.trim() || code.trim() === saved}>
          保存
        </Button>
        <Button
          variant="ghost"
          className="hover:text-danger"
          disabled={!saved}
          onClick={() => {
            setCode('');
            updateSettings({ accessCode: '' });
          }}
        >
          清除并锁定
        </Button>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------ 默认参数

const DEFAULT_FORMATS: AudioFormat[] = ['mp3', 'wav'];
const CUSTOM_OPTION = '__custom__';

function DefaultsSection() {
  const settings = useSettings();
  const [modelDraft, setModelDraft] = useState(settings.fishModel);

  useEffect(() => {
    setModelDraft(settings.fishModel);
  }, [settings.fishModel]);

  // 模型 ID 失焦或回车时才写入设置，避免逐字输入的过程中被默认值覆盖
  const commitModel = () => {
    const value = modelDraft.trim();
    if (value) updateSettings({ fishModel: value });
    else setModelDraft(settings.fishModel);
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="默认引擎">
          <Segmented
            fill
            value={settings.defaultProvider}
            onChange={(value) => updateSettings({ defaultProvider: value })}
            options={[
              { value: 'fish', label: 'Fish Audio' },
              { value: 'mimo', label: 'MiMo' },
            ]}
          />
        </Field>
        <Field label="默认格式" hint="Opus 和 PCM 只有 Fish 支持，所以默认格式只提供两家都能输出的两种。">
          <Select
            value={settings.defaultFormat}
            onChange={(event) => updateSettings({ defaultFormat: event.target.value as AudioFormat })}
          >
            {DEFAULT_FORMATS.map((format) => (
              <option key={format} value={format}>
                {FORMAT_LABELS[format]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="MP3 码率（Fish）">
          <Select
            value={String(settings.mp3Bitrate)}
            onChange={(event) => updateSettings({ mp3Bitrate: Number(event.target.value) as Mp3Bitrate })}
          >
            {FISH_MP3_BITRATES.map((rate) => (
              <option key={rate} value={String(rate)}>
                {rate} kbps
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Fish 默认模型" hint="也可以直接输入模型 ID，Fish 发布新模型后不必等前端更新。">
          <Select
            value={FISH_MODELS.some((item) => item.id === settings.fishModel) ? settings.fishModel : CUSTOM_OPTION}
            onChange={(event) => {
              if (event.target.value !== CUSTOM_OPTION) updateSettings({ fishModel: event.target.value });
            }}
          >
            {FISH_MODELS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
            <option value={CUSTOM_OPTION}>自定义…</option>
          </Select>
          <Input
            value={modelDraft}
            onChange={(event) => setModelDraft(event.target.value)}
            onBlur={commitModel}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
            placeholder="模型 ID，例如 s3-pro-free"
            aria-label="Fish 模型 ID"
            className="mt-2 font-mono"
            spellCheck={false}
          />
        </Field>
      </div>
      <Toggle
        checked={settings.autoSaveHistory}
        onChange={(value) => updateSettings({ autoSaveHistory: value })}
        label="生成成功后自动保存到素材库"
        description="音频连同参数保存在这台浏览器里；关掉后，生成的音频只在当前页面可以下载。"
      />
    </div>
  );
}

// ------------------------------------------------------------------ 外观

function ThemeSection() {
  const theme = useTheme();
  return (
    <div className="space-y-2.5">
      <Segmented
        fill
        value={theme}
        onChange={setTheme}
        options={THEME_ORDER.map((option) => {
          const Icon = THEME_ICONS[option];
          return {
            value: option,
            label: (
              <span className="inline-flex items-center gap-1.5">
                <Icon className="size-4" aria-hidden />
                {THEME_META[option].label}
              </span>
            ),
          };
        })}
      />
      <p className="text-xs leading-relaxed text-faint">
        纸张是米白纸面配墨色文字，墨水反过来，都只有黑白灰，像电子书的两种底色。写作区用宋体，正文读起来像书页。选择只记在这台浏览器里，没选过时默认是墨水。
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ 本地数据

function StorageSection() {
  const history = useHistory();
  const voices = useVoices();
  const toast = useToast();
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [working, setWorking] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const importRef = useRef<HTMLInputElement | null>(null);
  const importMode = useRef<'merge' | 'replace'>('merge');

  useEffect(() => {
    void getStorageUsage().then(setUsage);
  }, [history.entries.length, voices.voices.length, history.loaded, voices.loaded]);

  /** 执行一个数据操作：统一管理忙碌状态、错误提示和确认框关闭。 */
  const run = async (task: () => Promise<void>) => {
    setWorking(true);
    try {
      await task();
    } catch (err) {
      toast.error(describeError(err).detail);
    } finally {
      setWorking(false);
      setConfirm(null);
    }
  };

  const exportAll = () =>
    run(async () => {
      const archive = await exportBackup();
      downloadBlob(archive, `air1-backup-${fileStamp()}.zip`);
      toast.success('备份已导出。');
    });

  const startImport = (mode: 'merge' | 'replace') => {
    importMode.current = mode;
    importRef.current?.click();
  };

  const onImportFile = (file: File | null) => {
    if (!file) return;
    void run(async () => {
      const summary = await importBackup(file, importMode.current);
      toast.success(`导入完成：${summary.voices} 个音色，${summary.history} 条音频。`);
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-line bg-surface-2 px-4 py-3 text-sm">
        <Database className="size-4 text-faint" aria-hidden />
          <span className="text-ink">
            {voices.voices.length} 个音色 · {history.entries.length} 条音频
          </span>
        {usage && <span className="text-xs text-faint">本站数据占用 {formatBytes(usage.usageBytes)}</span>}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button icon={<Download className="size-4" aria-hidden />} disabled={working} onClick={() => void exportAll()}>
          导出备份
        </Button>
        <Button icon={<Upload className="size-4" aria-hidden />} disabled={working} onClick={() => startImport('merge')}>
          导入备份（合并）
        </Button>
        <Button
          icon={<Upload className="size-4" aria-hidden />}
          disabled={working || (voices.voices.length === 0 && history.entries.length === 0)}
          onClick={() =>
            setConfirm({
              title: '用备份覆盖现有数据',
              message: '当前的音色和历史记录会先被全部清空，再写入备份里的内容。这个操作无法撤销，建议先导出一份当前数据。',
              confirmLabel: '选择备份文件',
              action: async () => {
                startImport('replace');
              },
            })
          }
        >
          导入备份（覆盖）
        </Button>
        <input
          ref={importRef}
          type="file"
          hidden
          accept=".zip,application/zip"
          onChange={(event) => {
            onImportFile(event.target.files?.[0] ?? null);
            event.target.value = '';
          }}
        />
      </div>

      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        <Button
          variant="danger"
          icon={<Trash2 className="size-4" aria-hidden />}
          disabled={working || history.entries.length === 0}
          onClick={() =>
            setConfirm({
              title: '清空素材库',
              message: `将删除全部 ${history.entries.length} 条记录及其音频，无法恢复。音色不受影响。`,
              confirmLabel: '全部清空',
              action: async () => {
                await clearHistory();
                toast.success('素材库已清空。');
              },
            })
          }
        >
          清空素材库
        </Button>
        <Button
          variant="danger"
          icon={<Trash2 className="size-4" aria-hidden />}
          disabled={working || voices.voices.length === 0}
          onClick={() =>
            setConfirm({
              title: '删除全部音色',
              message: `将删除本地保存的 ${voices.voices.length} 个音色及其样本音频，无法恢复。已经在 Fish 上创建的模型不会被删除。`,
              confirmLabel: '全部删除',
              action: async () => {
                await clearVoices();
                toast.success('音色已全部删除。');
              },
            })
          }
        >
          删除全部音色
        </Button>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm?.title ?? ''}
        message={confirm?.message}
        confirmLabel={confirm?.confirmLabel}
        busy={working}
        danger
        onConfirm={() => {
          if (confirm) void run(confirm.action);
        }}
        onClose={() => setConfirm(null)}
      />
    </div>
  );
}
