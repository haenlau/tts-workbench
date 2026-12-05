import { useEffect, useRef } from 'react';
import { LibraryBig, Mic, Moon, Settings, SquarePen, Sun, type LucideIcon } from 'lucide-react';
import { setAccessState, useAccessStatus } from './api/access';
import { loadEngineConfig, useEngineConfig, verifyAccess } from './api/config';
import { AccessScreen } from './components/AccessScreen';
import { Dock } from './components/Dock';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { Button, Spinner } from './components/ui';
import { cn } from './lib/cn';
import { setTheme, useTheme } from './lib/hooks';
import { pageLabel, type PageId, useRoute } from './lib/router';
import { HistoryPage } from './pages/History';
import { SettingsPage } from './pages/Settings';
import { StudioPage } from './pages/Studio';
import { VoicesPage } from './pages/Voices';
import { useSettings } from './storage/settings';

const NAV: Array<{ id: PageId; label: string; icon: LucideIcon }> = [
  { id: 'studio', label: '创作台', icon: SquarePen },
  { id: 'voices', label: '音色中心', icon: Mic },
  { id: 'history', label: '音频库', icon: LibraryBig },
  { id: 'settings', label: '设置', icon: Settings },
];

const THEME_OPTIONS: Array<{ value: 'light' | 'dark'; label: string; icon: LucideIcon }> = [
  { value: 'light', label: '浅色模式', icon: Sun },
  { value: 'dark', label: '深色模式', icon: Moon },
];

const NAV_LINK =
  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none';

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <Shell />
      </ToastProvider>
    </ErrorBoundary>
  );
}

/** 品牌标记：琥珀到珊瑚渐变方块里的一组声波柱。 */
function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-accent to-mimo text-white',
        className,
      )}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
        <path d="M4 12h.01M8 8v8M12 5v14M16 9v6M20 12h.01" />
      </svg>
    </span>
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
      <BrandMark className="size-12" />
      <p className="text-sm font-semibold text-ink">Air1</p>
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
  const isStudio = route.page === 'studio';

  return (
    <div className="flex h-full">
      <Sidebar page={route.page} />
      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar page={route.page} />
        {/* 创作台自己管理滚动（写作区和右侧面板各滚各的），其它页面在这里统一滚动 */}
        <main className={cn('min-h-0 flex-1', isStudio ? 'overflow-y-auto xl:overflow-hidden' : 'overflow-y-auto')}>
          {isStudio ? (
            <ErrorBoundary key="studio">
              <StudioPage />
            </ErrorBoundary>
          ) : (
            <div className="mx-auto w-full max-w-[1440px] px-5 py-6 sm:px-8">
              {/* key 绑定页面：某页崩溃后切走再切回，会得到一个干净的边界 */}
              <ErrorBoundary key={route.page}>{renderPage(route.page)}</ErrorBoundary>
            </div>
          )}
        </main>
        {/* 播放器挂在外壳上而不是某个页面里，所以切换页面不会打断声音 */}
        <Dock />
      </div>
    </div>
  );
}

/** 左下角的状态：两家引擎各配置了密钥算“就绪”。真正的连通性测试在设置页。 */
function ApiStatus() {
  const config = useEngineConfig().config;
  const mimo = Boolean(config?.providers?.mimo?.configured);
  const fish = Boolean(config?.providers?.fish?.configured);
  const ready = Number(mimo) + Number(fish);
  const summary = !config
    ? 'API 连接中…'
    : ready === 2
      ? 'API 就绪 · 2/2'
      : ready === 1
        ? 'API 就绪 · 1/2'
        : 'API 未配置 · 0/2';
  const missing = [mimo ? null : 'MiMo 未配置密钥', fish ? null : 'Fish Audio 未配置密钥']
    .filter((item) => item !== null)
    .join('；');

  return (
    <div
      title={missing || '两家引擎都已配置密钥'}
      className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-xs"
    >
      <span className="flex items-center gap-2 text-muted">
        <span
          className={cn('size-1.5 rounded-full', !config ? 'bg-faint' : ready === 2 ? 'bg-success' : ready === 1 ? 'bg-warning' : 'bg-danger')}
          aria-hidden
        />
        {summary}
      </span>
      <span className="text-[11px] text-faint">MiMo · Fish</span>
    </div>
  );
}

function ThemeSwitch({ className }: { className?: string }) {
  const theme = useTheme();
  return (
    <div className={cn('flex items-center gap-1', className)} role="group" aria-label="外观">
      {THEME_OPTIONS.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-label={option.label}
          aria-pressed={theme === option.value}
          onClick={() => setTheme(option.value)}
          className={cn(
            'flex size-8 items-center justify-center rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
            theme === option.value ? 'bg-surface-3 text-ink' : 'text-faint hover:bg-surface-2 hover:text-ink',
          )}
        >
          <option.icon className="size-4" aria-hidden />
        </button>
      ))}
    </div>
  );
}

function Sidebar({ page }: { page: PageId }) {
  return (
    <aside className="hidden w-52 shrink-0 flex-col border-r border-line bg-sidebar lg:flex">
      <a href="#/studio" className="flex items-center gap-2.5 px-5 py-5">
        <BrandMark className="size-8" />
        <span className="min-w-0">
          <span className="block text-sm font-semibold tracking-tight text-ink">Air1</span>
          <span className="block text-[11px] text-faint">AI 声音工作台</span>
        </span>
      </a>

      <nav className="flex-1 space-y-1 px-3" aria-label="主导航">
        {NAV.map((item) => (
          <a
            key={item.id}
            href={`#/${item.id}`}
            aria-current={page === item.id ? 'page' : undefined}
            className={cn(
              NAV_LINK,
              page === item.id ? 'bg-surface-2 font-medium text-ink' : 'text-muted hover:bg-surface-2 hover:text-ink',
            )}
          >
            <item.icon className="size-4 shrink-0" aria-hidden />
            {item.label}
          </a>
        ))}
      </nav>

      <div className="space-y-2 border-t border-line p-3">
        <ApiStatus />
        <ThemeSwitch className="justify-center" />
      </div>
    </aside>
  );
}

/** 窄屏下侧边栏隐藏，改为顶部一行：品牌、当前页面、主题，下面是横向导航。 */
function TopBar({ page }: { page: PageId }) {
  return (
    <header className="shrink-0 border-b border-line bg-sidebar lg:hidden">
      <div className="flex items-center gap-3 px-4 py-2">
        <a href="#/studio" className="flex items-center gap-2" aria-label="Air1 首页">
          <BrandMark className="size-7" />
          <span className="text-sm font-semibold text-ink">Air1</span>
        </a>
        <span className="text-xs text-faint" aria-hidden>
          /
        </span>
        <span className="text-sm text-muted">{pageLabel(page)}</span>
        <ThemeSwitch className="ml-auto" />
      </div>
      <nav className="flex gap-1 overflow-x-auto px-3 pb-2" aria-label="主导航">
        {NAV.map((item) => (
          <a
            key={item.id}
            href={`#/${item.id}`}
            aria-current={page === item.id ? 'page' : undefined}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none',
              page === item.id ? 'bg-surface-2 font-medium text-ink' : 'text-muted hover:bg-surface-2 hover:text-ink',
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
