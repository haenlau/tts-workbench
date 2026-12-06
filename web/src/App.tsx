import { useEffect, useRef } from 'react';
import { LibraryBig, Mic, Settings, SquarePen, type LucideIcon } from 'lucide-react';
import { setAccessState, useAccessStatus } from './api/access';
import { loadEngineConfig, useEngineConfig, verifyAccess } from './api/config';
import { AccessScreen } from './components/AccessScreen';
import { AmbientBackdrop } from './components/AmbientBackdrop';
import { Dock } from './components/Dock';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/Toast';
import { GlassButton } from './components/liquid-glass/glass-button';
import { GlassCard } from './components/liquid-glass/glass-card';
import { Button, FLOAT_GLASS_OPTICS, SHELL_GLASS_OPTICS, Spinner } from './components/ui';
import { cn } from './lib/cn';
import { setTheme, THEME_ICONS, THEME_META, useTheme, type Theme } from './lib/hooks';
import { pageLabel, type PageId, useRoute } from './lib/router';
import { HistoryPage } from './pages/History';
import { SettingsPage } from './pages/Settings';
import { StudioPage } from './pages/Studio';
import { VoicesPage } from './pages/Voices';
import { useSettings } from './storage/settings';

const NAV: Array<{ id: PageId; label: string; icon: LucideIcon }> = [
  { id: 'studio', label: '创作台', icon: SquarePen },
  { id: 'voices', label: '音色库', icon: Mic },
  { id: 'history', label: '素材库', icon: LibraryBig },
  { id: 'settings', label: '设置', icon: Settings },
];

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AmbientBackdrop />
        <Shell />
      </ToastProvider>
    </ErrorBoundary>
  );
}

/**
 * 品牌标记：🎧 emoji 垫在深色圆角底板上。和浏览器标签页、手机主屏幕上的图标是同一张图
 * （public/favicon.svg），版本号要和 index.html 里的保持一致。
 */
const BRAND_ICON = '/favicon.svg?v=3';

function BrandMark({ className }: { className?: string }) {
  return <img src={BRAND_ICON} alt="" aria-hidden draggable={false} className={cn('shrink-0', className)} />;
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
      <BrandMark className="size-14" />
      <p className="type-brand text-xl text-ink">Air1</p>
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
      <GlassCard
        tint={0.54}
        blur={7}
        optics={FLOAT_GLASS_OPTICS}
        className="w-full max-w-md rounded-[28px] p-6 text-ink"
      >
        <h1 className="type-section-title text-lg text-ink">无法连接到工作台服务</h1>
        <p className="mt-2 text-sm leading-relaxed break-words text-muted">
          读取 /api/config 失败{message ? `：${message}` : '。'}
        </p>
        <p className="mt-2 text-xs leading-relaxed text-faint">
          本地开发请确认开发服务器正在运行；线上请确认 Worker 已部署并且 /api 路由可访问。
        </p>
        <Button variant="primary" className="mt-4" onClick={onRetry}>
          重试
        </Button>
      </GlassCard>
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
    <div className="relative flex h-full flex-col lg:flex-row lg:gap-3 lg:p-3">
      <Sidebar page={route.page} />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <TopBar page={route.page} />
        {/* 创作台自己管理滚动（写作区和右侧面板各滚各的），其它页面在这里统一滚动 */}
        <main
          className={cn(
            'min-h-0 flex-1',
            isStudio ? 'overflow-y-auto xl:overflow-hidden' : 'overflow-y-auto',
          )}
        >
          {isStudio ? (
            <ErrorBoundary key="studio">
              <StudioPage />
            </ErrorBoundary>
          ) : (
            <div className="mx-auto w-full max-w-[1440px] px-4 py-5 sm:px-7 sm:py-6">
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

/**
 * 侧边栏最底下的一行：左边是引擎状态，右边是外观开关。
 */
function SidebarFooter() {
  return (
    <div className="flex h-12 shrink-0 items-center gap-2 border-t border-line px-4">
      <EngineStatus />
      <ThemeToggle />
    </div>
  );
}

const STATUS_DOT = {
  idle: 'bg-faint',
  ok: 'bg-success',
  warn: 'bg-warning',
  bad: 'bg-danger',
} as const;

function StatusDot({ tone }: { tone: keyof typeof STATUS_DOT }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center" aria-hidden>
      <span className={cn('size-1.5 rounded-full', STATUS_DOT[tone])} />
    </span>
  );
}

const STATUS_ROW = 'flex h-9 min-w-0 flex-1 items-center gap-2';

function EngineStatus() {
  const config = useEngineConfig().config;
  const mimo = Boolean(config?.providers?.mimo?.configured);
  const fish = Boolean(config?.providers?.fish?.configured);
  const ready = Number(mimo) + Number(fish);
  const missing = [fish ? null : 'Fish Audio 未配置密钥', mimo ? null : 'MiMo 未配置密钥']
    .filter((item) => item !== null)
    .join('；');

  if (!config) {
    return (
      <div role="status" className={STATUS_ROW}>
        <StatusDot tone="idle" />
        <span className="truncate text-xs text-muted">正在检查引擎…</span>
      </div>
    );
  }

  if (ready === 2) {
    return (
      <div role="status" title="两家引擎都已配置密钥。连通性测试在设置页" className={STATUS_ROW}>
        <StatusDot tone="ok" />
        <span className="truncate text-xs text-muted">引擎 2/2 就绪</span>
      </div>
    );
  }

  return (
    <div role="status" className={STATUS_ROW}>
      <StatusDot tone={ready === 1 ? 'warn' : 'bad'} />
      <a
        href="#/settings"
        title={`${missing}。到设置页查看`}
        className="-ml-1.5 min-w-0 truncate rounded-md px-1.5 py-1 text-xs text-ink transition-colors hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none"
      >
        引擎 {ready}/2 就绪 · 去设置
      </a>
    </div>
  );
}

/**
 * 外观开关：液态玻璃图标按钮，在墨水（深色玻璃）和纸张（浅色玻璃）之间切换。
 */
function ThemeToggle({ className }: { className?: string }) {
  const theme = useTheme();
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const Icon = THEME_ICONS[theme];
  const label = `切换到${THEME_META[next].label}外观`;
  return (
    <GlassButton
      material="clear"
      size="sm"
      pull={false}
      aria-label={label}
      title={label}
      onClick={() => setTheme(next)}
      className={cn('size-8! px-0! text-ink', className)}
    >
      <Icon className="size-4" aria-hidden />
    </GlassButton>
  );
}

function Sidebar({ page }: { page: PageId }) {
  return (
    <GlassCard
      tint={0.6}
      blur={7}
      optics={SHELL_GLASS_OPTICS}
      className="hidden w-56 shrink-0 flex-col rounded-[26px] text-ink lg:flex"
    >
      <aside className="flex h-full flex-col">
        <a href="#/studio" className="flex items-center gap-3 px-5 py-5">
          <BrandMark className="size-8" />
          <span className="min-w-0">
            <span className="type-brand block text-[19px] leading-none text-ink">Air1</span>
            <span className="type-eyebrow mt-1 block text-faint">AI 声音工作台</span>
          </span>
        </a>

        <nav className="flex flex-1 flex-col gap-2 px-3.5" aria-label="主导航">
          {NAV.map((item) => {
            const active = page === item.id;
            return (
              <GlassButton
                key={item.id}
                asChild
                material={active ? 'tinted' : 'clear'}
                size="md"
                pull={false}
                className={cn(
                  'w-full justify-start rounded-2xl px-3.5! font-medium!',
                  active
                    ? 'bg-cta text-on-cta'
                    : 'text-muted hover:text-ink',
                )}
              >
                <a href={`#/${item.id}`} aria-current={active ? 'page' : undefined}>
                  <span className="inline-flex items-center gap-2.5">
                    <item.icon className="size-4 shrink-0" aria-hidden />
                    {item.label}
                  </span>
                </a>
              </GlassButton>
            );
          })}
        </nav>

        <SidebarFooter />
      </aside>
    </GlassCard>
  );
}

/** 窄屏下侧边栏隐藏，改为悬浮玻璃顶栏：品牌、当前页面、外观开关，下面是横向导航。 */
function TopBar({ page }: { page: PageId }) {
  return (
    <div className="shrink-0 px-2.5 pt-2.5 lg:hidden">
      <GlassCard
        tint={0.62}
        blur={7}
        optics={SHELL_GLASS_OPTICS}
        className="rounded-[22px] text-ink"
      >
        <header>
          <div className="flex items-center gap-2.5 px-4 py-2.5">
            <a href="#/studio" className="flex items-center gap-2" aria-label="Air1 首页">
              <BrandMark className="size-7" />
              <span className="type-brand text-[17px] leading-none text-ink">Air1</span>
            </a>
            <span className="text-xs text-faint" aria-hidden>
              /
            </span>
            <span className="type-section-title text-sm text-muted">{pageLabel(page)}</span>
            <ThemeToggle className="ml-auto" />
          </div>
          <nav className="grid grid-cols-4 gap-1 px-2.5 pb-2.5" aria-label="主导航">
            {NAV.map((item) => {
              const active = page === item.id;
              return (
                <a
                  key={item.id}
                  href={`#/${item.id}`}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'inline-flex items-center justify-center gap-1 rounded-full px-1.5 py-1.5 text-xs whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:outline-none sm:gap-1.5 sm:px-3 sm:text-sm',
                    active
                      ? 'bg-cta font-medium text-on-cta shadow-sm'
                      : 'text-muted hover:bg-surface-2 hover:text-ink',
                  )}
                >
                  <item.icon className="size-3.5 shrink-0 sm:size-4" aria-hidden />
                  {item.label}
                </a>
              );
            })}
          </nav>
        </header>
      </GlassCard>
    </div>
  );
}
