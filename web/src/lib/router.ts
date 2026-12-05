import { useSyncExternalStore } from 'react';

export const PAGES = [
  { id: 'studio', label: '创作台' },
  { id: 'voices', label: '音色中心' },
  { id: 'history', label: '音频库' },
  { id: 'settings', label: '设置' },
] as const;

export type PageId = (typeof PAGES)[number]['id'];

/** 改版前的页面地址（音色克隆、音色设计各自是独立页面），仍然要能打开，现在都归到音色中心的分页里。 */
const LEGACY_PAGES: Record<string, PageId> = { clone: 'voices', design: 'voices' };

export interface Route {
  page: PageId;
  params: URLSearchParams;
}

function parse(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const params = new URLSearchParams(query);
  const known = PAGES.find((item) => item.id === path)?.id;
  const legacy = LEGACY_PAGES[path];
  if (!known && legacy) params.set('tab', path);
  const page = known ?? legacy ?? 'studio';
  return { page, params };
}

// useSyncExternalStore 要求 hash 没变时返回同一个对象，所以按 hash 缓存解析结果
let cachedHash: string | null = null;
let cachedRoute: Route = { page: 'studio', params: new URLSearchParams() };

function getSnapshot(): Route {
  const hash = window.location.hash;
  if (hash !== cachedHash) {
    cachedHash = hash;
    cachedRoute = parse(hash);
  }
  return cachedRoute;
}

function subscribe(callback: () => void): () => void {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export type RouteParams = Record<string, string | number | undefined | null>;

/** 站内跳转。参数放在 hash 的 query 里，刷新后仍然可还原。 */
export function navigate(page: PageId, params: RouteParams = {}): void {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const prefix = `#/${page}`;
  const query = search.size ? `?${search.toString()}` : '';
  // 目标与当前地址完全相同时 hash 不会变化，页面也就收不到通知。补一个时间戳让这次跳转一定生效。
  if (search.size && window.location.hash === `${prefix}${query}`) search.set('_', String(Date.now()));
  window.location.hash = `${prefix}${search.size ? `?${search.toString()}` : ''}`;
}

export function pageLabel(page: PageId): string {
  return PAGES.find((item) => item.id === page)?.label ?? page;
}

/*
 * 跨页面的一次性交接数据（例如从历史记录页把参数带到工作台）。
 * 放在 hash 里会太长，放 sessionStorage 则刷新后仍然拿得到、读完即清。
 */
const STASH_KEY = 'tsw.stash';

export function stashForNavigation(payload: unknown): void {
  try {
    sessionStorage.setItem(STASH_KEY, JSON.stringify(payload));
  } catch {
    // 隐私模式下可能写不进去，此时交接数据丢失，目标页面会走默认值
  }
}

export function takeStashed<T>(): T | null {
  try {
    const raw = sessionStorage.getItem(STASH_KEY);
    if (raw === null) return null;
    sessionStorage.removeItem(STASH_KEY);
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
