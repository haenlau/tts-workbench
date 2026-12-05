import { useEffect, useRef } from 'react';
import { AudioWaveform, Fingerprint, History, Library, Moon, Settings, Sparkles, Sun } from 'lucide-react';
import { setAccessState, useAccessStatus } from './api/access';
import { loadEngineConfig, useEngineConfig, verifyAccess } from './api/config';
import { AccessScreen } from './components/AccessScreen';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { Button, Spinner } from './components/ui';
import { cn } from './lib/cn';
import { setTheme, useTheme } from './lib/hooks';
import { pageLabel, type PageId, useRoute } from './lib/router';
import { ClonePage } from './pages/Clone';
import { DesignPage } from './pages/Design';
import { HistoryPage } from './pages/History';
import { SettingsPage } from './pages/Settings';
import { StudioPage } from './pages/Studio';
import { VoicesPage } from './pages/Voices';
import type { ProviderId } from './providers/types';
import { useSettings } from './storage/settings';

type NavIcon = typeof AudioWaveform;

const NAV: Array<{ id: PageId; label: string; icon: NavIcon }> = [
  { id: 'studio', label: '合成工作台', icon: AudioWaveform },
  { id: 'voices', label: '音色库', icon: Library },
  { id: 'clone', label: '音色克隆', icon: Fingerprint },
  { id: 'design', label: '音色设计', icon: Sparkles },
  { id: 'history', label: '历史记录', icon: History },
  { id: 'settings', label: '设置', icon: Settings },
];

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </ErrorBoundary>
  );
}

/**
 * 启动流程：读取 /api/config → 需要访问码时校验已保存的访问码 → 放行到工作台。
 * 这些条件判断涉及提前返回，所以工作台本身拆在 Workbench 组件里，保证 Hook 的调用顺序稳定。
 */
function Shell() {
  const engine = useEngineConfig();
  const access = useAccessStatus();
  const accessCode = useSettings().accessCode;
  const config = engine.config;
  const unlockedRef = useRef(false);

  useEffect(() => {
    // 失败原因已经记在 engine.error 里并由界面展示，这里不需要再处理
    void loadEngineConfig().catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!config) return;
    if (!config.accessRequired) {
      setAccessState('ok');
      return;
    }
    if (!accessCode) {
      setAccessState('invalid');
      return;
    }
    let cancelled = false;
    setAccessState('unknown');
    verifyAccess(accessCode)
      .then((ok) => {
        if (!cancelled) setAccessState(ok ? 'ok' : 'invalid');
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setAccessState('invalid', `无法校验访问码：${error instanceof Error ? error.message : String(error)}`);
      });
    return () => {
      cancelled = true;
    };
  }, [config, accessCode]);

  useEffect(() => {
    if (config && (access.state === 'ok' || !config.accessRequired)) unlockedRef.current = true;
  }, [config, access.state]);

  if (!config) {
    // 还没拿到配置：只有确实失败过才显示错误页，否则一律显示启动画面（首次渲染时加载尚未开始）
    if (engine.error) {
      return <BootError message={engine.error} onRetry={() => void loadEngineConfig().catch(() => undefined)} />;
    }
    return <Splash />;
  }

  // 已经进入过工作台后，修改访问码触发的重新校验不打断当前页面；只有校验失败才回到访问码页
  const gated =
    config.accessRequired &&
    !(access.state === 'ok' || (unlockedRef.current && access.state === 'unknown'));
  if (gated) {
    return (
      <div className="h-full">
        <AccessScreen
          verifying={access.state === 'unknown'}
          invalid={access.state === 'invalid' && Boolean(accessCode)}
          message={access.error}
        />
      </div>
    );
  }

  return <Workbench />;
}

function Splash() {
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 p-6">
      <span className="flex size-12 items-center justify-center rounded-2xl bg-accent text-on-accent">
        <AudioWaveform className="size-6" aria-hidden />
      </span>
      <p className="flex items-center gap-2 text-sm text-muted">
        <Spinner />
        正在启动…
      </p>
    </div>
  );
}

function BootError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-xl">
        <h1 className="text-base font-semibold text-ink">无法连接到工作台服务</h1>
        <p className="mt-2 text-sm leading-relaxed break-words text-muted">
          读取 /api/config 失败{message ? `：${message}` : '。'}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-faint">
          本地开发请确认开发服务器正在运行；线上请确认 Worker 已部署并且 /api 路由可访问。
        </p>
        <Button variant="primary" className="mt-4" onClick={onRetry}>
          重试
        </Button>
      </div>
    </div>
  );
}

function renderPage(page: PageId) {
  switch (page) {
    case 'voices':
      return <VoicesPage />;
    case 'clone':
      return <ClonePage />;
    case 'design':
      return <DesignPage />;
    case 'history':
      return <HistoryPage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <StudioPage />;
  }
}

function Workbench() {
  const route = useRoute();
  return (
    <div className="flex h-full">
      <Sidebar page={route.page} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar page={route.page} />
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1600px] px-4 py-5 pb-24 sm:px-6 lg:px-8">
            {/* key 绑定页面：某页崩溃后切走再切回，会得到一个干净的边界 */}
            <ErrorBoundary key={route.page}>{renderPage(route.page)}</ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  );
}

function EngineChip({ provider, configured }: { provider: ProviderId; configured: boolean }) {
  return (
    <span
      title={configured ? `${provider === 'mimo' ? 'MiMo' : 'Fish Audio'} 已配置密钥` : '尚未配置密钥'}
      className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-xs text-muted"
    >
      <span className={cn('size-1.5 rounded-full', configured ? 'bg-success' : 'bg-faint')} aria-hidden />
      {provider === 'mimo' ? 'MiMo' : 'Fish'}
    </span>
  );
}

function Sidebar({ page }: { page: PageId }) {
  const config = useEngineConfig().config;
  const theme = useTheme();

  return (
    <aside className="hidden w-56 shrink-0 flex-col border-r border-line bg-surface lg:flex">
      <a href="#/studio" className="flex items-center gap-2.5 px-5 py-5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent">
          <AudioWaveform className="size-5" aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-ink">TTS 工作台</span>
          <span className="block truncate text-xs text-faint">MiMo · Fish Audio</span>
        </span>
      </a>

      <nav className="flex-1 space-y-1 px-3" aria-label="主导航">
        {NAV.map((item) => (
          <a
            key={item.id}
            href={`#/${item.id}`}
            aria-current={page === item.id ? 'page' : undefined}
            className={cn(
              'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors',
              'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
              page === item.id ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-surface-2 hover:text-ink',
            )}
          >
            <item.icon className="size-4 shrink-0" aria-hidden />
            {item.label}
          </a>
        ))}
      </nav>

      <div className="space-y-3 border-t border-line px-4 py-4">
        <ul className="space-y-1.5">
          {(['mimo', 'fish'] as const).map((provider) => {
            const configured = Boolean(config?.providers?.[provider]?.configured);
            return (
              <li key={provider} className="flex items-center gap-2 text-xs">
                <span className={cn('size-2 rounded-full', configured ? 'bg-success' : 'bg-faint')} aria-hidden />
                <span className="text-muted">{provider === 'mimo' ? 'MiMo' : 'Fish Audio'}</span>
                <span className="ml-auto text-faint">{configured ? '已配置' : '未配置'}</span>
              </li>
            );
          })}
        </ul>
        <button
          type="button"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:bg-surface-2 hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
        >
          {theme === 'dark' ? <Sun className="size-4" aria-hidden /> : <Moon className="size-4" aria-hidden />}
          {theme === 'dark' ? '切换到浅色' : '切换到深色'}
        </button>
      </div>
    </aside>
  );
}

function TopBar({ page }: { page: PageId }) {
  const config = useEngineConfig().config;
  const mimoReady = Boolean(config?.providers?.mimo?.configured);
  const fishReady = Boolean(config?.providers?.fish?.configured);

  return (
    <header className="border-b border-line bg-surface">
      <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <a href="#/studio" className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-accent text-on-accent lg:hidden" aria-label="TTS 工作台首页">
          <AudioWaveform className="size-4" aria-hidden />
        </a>
        <h1 className="text-base font-semibold text-ink">{pageLabel(page)}</h1>
        <div className="ml-auto flex items-center gap-2">
          <EngineChip provider="mimo" configured={mimoReady} />
          <EngineChip provider="fish" configured={fishReady} />
        </div>
      </div>

      {/* 窄屏下侧边栏隐藏，改为顶部横向导航 */}
      <nav className="flex gap-1 overflow-x-auto px-3 pb-2 lg:hidden" aria-label="主导航">
        {NAV.map((item) => (
          <a
            key={item.id}
            href={`#/${item.id}`}
            aria-current={page === item.id ? 'page' : undefined}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm whitespace-nowrap transition-colors',
              'focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
              page === item.id ? 'bg-accent-soft font-medium text-accent' : 'text-muted hover:bg-surface-2 hover:text-ink',
            )}
          >
            <item.icon className="size-4" aria-hidden />
            {item.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
