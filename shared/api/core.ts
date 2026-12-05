/**
 * /api/* 的全部处理逻辑。
 *
 * 只依赖 Web 标准 API（Request / Response / fetch / crypto），所以同一份代码既跑在
 * Cloudflare Worker 里（线上），也跑在 Vite 开发服务器里（本地联调）。
 *
 * 职责只有三件事：访问码校验、路径白名单、把请求流式转发给上游并注入密钥。
 * 请求体和响应体一律不解析——Worker 免费版每次请求只有 10ms CPU，而 MiMo 的克隆
 * 请求体可以到十几 MB。上游返回的非 2xx 原样透传，由前端展示真实错误。
 */
import { ACCESS_CODE_HEADER, type ApiConfig, type ProviderId } from './contract.ts';

export interface ApiEnv {
  MIMO_API_KEY?: string;
  FISH_API_KEY?: string;
  MIMO_BASE_URL?: string;
  FISH_BASE_URL?: string;
  /** 可选。设置后所有 /api 请求（除 /api/config）都必须带正确的 X-Access-Code 头。 */
  ACCESS_CODE?: string;
}

const DEFAULT_BASE_URL: Record<ProviderId, string> = {
  mimo: 'https://api.xiaomimimo.com/v1',
  fish: 'https://api.fish.audio',
};

const KEY_ENV_NAME: Record<ProviderId, string> = {
  mimo: 'MIMO_API_KEY',
  fish: 'FISH_API_KEY',
};

/** 路径白名单：每条 = 引擎 + 允许的方法 + 去掉 /api/<provider> 前缀后的路径。 */
const MODEL_ID = '[A-Za-z0-9_-]{1,128}';
const ROUTES: { provider: ProviderId; methods: string[]; test: RegExp }[] = [
  { provider: 'mimo', methods: ['POST'], test: /^\/chat\/completions$/ },
  { provider: 'mimo', methods: ['GET'], test: /^\/models$/ },
  { provider: 'fish', methods: ['POST'], test: /^\/v1\/tts$/ },
  { provider: 'fish', methods: ['POST'], test: /^\/v1\/voice-design$/ },
  { provider: 'fish', methods: ['GET', 'POST'], test: /^\/model$/ },
  { provider: 'fish', methods: ['GET', 'PATCH', 'DELETE'], test: new RegExp(`^/model/${MODEL_ID}$`) },
  { provider: 'fish', methods: ['GET'], test: /^\/wallet\/self\/api-credit$/ },
];

/** 转发给浏览器的上游响应头；其余一律丢弃，避免泄露上游内部信息。 */
const FORWARDED_RESPONSE_HEADERS = [
  'content-type',
  'content-length',
  'content-disposition',
  'retry-after',
  'x-fish-trace-id',
];

const MAX_BODY_BYTES = 64 * 1024 * 1024;

function json(status: number, body: unknown, extra?: HeadersInit): Response {
  const headers = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  if (extra) new Headers(extra).forEach((value, name) => headers.set(name, value));
  return new Response(JSON.stringify(body), { status, headers });
}

function fail(status: number, code: string, message: string, extra?: Record<string, unknown>, headers?: HeadersInit): Response {
  return json(status, { error: { code, message, ...extra } }, headers);
}

function getConfig(env: ApiEnv): ApiConfig {
  return {
    accessRequired: Boolean(env.ACCESS_CODE),
    providers: {
      mimo: { configured: Boolean(env.MIMO_API_KEY) },
      fish: { configured: Boolean(env.FISH_API_KEY) },
    },
  };
}

async function digest(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** 通过返回 null，否则返回应直接下发的错误响应。 */
async function checkAccess(request: Request, env: ApiEnv): Promise<Response | null> {
  if (!env.ACCESS_CODE) return null;
  const given = request.headers.get(ACCESS_CODE_HEADER) ?? '';
  const ok = equalBytes(await digest(given), await digest(env.ACCESS_CODE));
  if (!given) return fail(401, 'ACCESS_REQUIRED', '本工作台需要访问码，请在设置中填写。');
  if (!ok) return fail(403, 'ACCESS_DENIED', '访问码不正确。');
  return null;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function describeError(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  // Node 的网络错误把真正原因放在 cause 里（如 ECONNREFUSED、证书错误）
  const cause = 'cause' in err ? (err.cause as Error | undefined) : undefined;
  return cause?.message ? `${err.message}（${cause.message}）` : err.message;
}

export async function handleApi(request: Request, env: ApiEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // 这两个端点只需要回答“要不要访问码”，不涉及密钥，因此不设防。
  if (path === '/api/config') {
    return method === 'GET' ? json(200, getConfig(env)) : fail(405, 'METHOD_NOT_ALLOWED', '只支持 GET。', undefined, { Allow: 'GET' });
  }
  if (path === '/api/access') {
    if (method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED', '只支持 GET。', undefined, { Allow: 'GET' });
    return (await checkAccess(request, env)) ?? json(200, { ok: true });
  }

  const denied = await checkAccess(request, env);
  if (denied) return denied;

  const routeMatch = /^\/api\/(mimo|fish)(\/.*)?$/.exec(path);
  if (!routeMatch) return fail(404, 'NOT_FOUND', `接口不存在：${method} ${path}`);

  const provider = routeMatch[1] as ProviderId;
  const rest = routeMatch[2] ?? '/';
  const route = ROUTES.find((r) => r.provider === provider && r.test.test(rest));
  if (!route) return fail(404, 'NOT_FOUND', `接口不在白名单内：${method} ${path}`);
  if (!route.methods.includes(method)) {
    return fail(405, 'METHOD_NOT_ALLOWED', `${path} 不支持 ${method}。`, undefined, { Allow: route.methods.join(', ') });
  }

  const key = provider === 'mimo' ? env.MIMO_API_KEY : env.FISH_API_KEY;
  if (!key) return fail(503, 'NOT_CONFIGURED', `引擎 ${provider} 尚未配置 API Key（环境变量 ${KEY_ENV_NAME[provider]}）。`);

  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (declaredLength > MAX_BODY_BYTES) return fail(413, 'PAYLOAD_TOO_LARGE', `请求体超过 ${MAX_BODY_BYTES / 1024 / 1024}MB 上限。`);

  const base = trimTrailingSlash(env[provider === 'mimo' ? 'MIMO_BASE_URL' : 'FISH_BASE_URL'] || DEFAULT_BASE_URL[provider]);
  const upstreamUrl = base + rest + url.search;

  // 只带上上游需要的头；浏览器发来的 Authorization / Cookie 一律丢弃，密钥只在这里注入。
  const headers = new Headers({ authorization: `Bearer ${key}` });
  const contentType = request.headers.get('content-type');
  if (contentType) headers.set('content-type', contentType);
  const accept = request.headers.get('accept');
  if (accept) headers.set('accept', accept);
  const modelHeader = request.headers.get('model');
  if (provider === 'fish' && modelHeader) headers.set('model', modelHeader);

  const hasBody = method !== 'GET' && method !== 'HEAD';
  let upstream: Response;
  try {
    upstream = await fetch(upstreamUrl, {
      method,
      headers,
      body: hasBody ? request.body : undefined,
      duplex: 'half',
      redirect: 'manual',
    } as RequestInit);
  } catch (err) {
    return fail(502, 'UPSTREAM_UNREACHABLE', `无法连接上游 ${new URL(upstreamUrl).host}：${describeError(err)}`, {
      provider,
      upstreamStatus: null,
    });
  }

  const responseHeaders = new Headers();
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }
  // 上游的错误响应不要被任何一层缓存。
  if (upstream.status >= 400) responseHeaders.set('cache-control', 'no-store');

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}
