import { ACCESS_CODE_HEADER, type ApiConfig, type ProviderId } from '../../../shared/api/contract';
import { isAbortError } from '../lib/format';
import { getSettings } from '../storage/settings';
import { setAccessState } from './access';
import { hintFor } from './hints';

export type { ApiConfig, ProviderId };

/** 错误响应体最多读这么多字符，避免网关返回整页 HTML 时撑爆界面。 */
const MAX_ERROR_CHARS = 8192;

export class ApiError extends Error {
  /** HTTP 状态码；0 表示请求根本没发出去（网络错误）。 */
  readonly status: number;
  /** 错误码：引擎给的（如 invalid_key），或代理层的（如 NOT_CONFIGURED）。 */
  readonly code: string;
  readonly provider: ProviderId | null;
  /** 引擎返回的原始响应体，供排查用。 */
  readonly raw: string;
  /** 给用户的处理建议。 */
  readonly hint: string;

  constructor(init: {
    status: number;
    code: string;
    message: string;
    provider: ProviderId | null;
    raw: string;
    hint: string;
  }) {
    super(init.message);
    this.name = 'ApiError';
    this.status = init.status;
    this.code = init.code;
    this.provider = init.provider;
    this.raw = init.raw;
    this.hint = init.hint;
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  headers?: HeadersInit;
  /** 普通对象会自动序列化成 JSON；FormData（上传文件）原样发送。 */
  body?: Record<string, unknown> | FormData;
  signal?: AbortSignal;
  /** 响应体每收到一块就回调一次，用于显示“已接收 x KB”。 */
  onProgress?: (receivedBytes: number, totalBytes: number | null) => void;
}

function providerOf(path: string): ProviderId | null {
  if (path.startsWith('/mimo/')) return 'mimo';
  if (path.startsWith('/fish/')) return 'fish';
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function text(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  return String(value);
}

/**
 * 把非 2xx 响应整理成 ApiError。两家的错误体形状不同：
 *   Fish  { status, message, reason? }
 *   MiMo  { error: { message, code, type } }
 *   代理  { error: { code, message } }
 *   校验  [{ loc, msg }, ...]
 */
async function toApiError(response: Response, provider: ProviderId | null): Promise<ApiError> {
  const body = await response.text().catch(() => '');
  const raw = body.length > MAX_ERROR_CHARS ? `${body.slice(0, MAX_ERROR_CHARS)}…（已截断）` : body;

  let message = '';
  let code = '';
  try {
    const parsed: unknown = JSON.parse(body);
    if (isRecord(parsed) && isRecord(parsed.error)) {
      message = text(parsed.error.message);
      code = text(parsed.error.code);
    } else if (isRecord(parsed) && 'message' in parsed) {
      message = text(parsed.message);
      code = text(parsed.status);
    } else if (Array.isArray(parsed)) {
      const messages = parsed.map((item) => {
        if (!isRecord(item)) return String(item);
        const location = Array.isArray(item.loc) ? item.loc.filter((part) => part !== 'body').join('.') : '';
        return location ? `${location}: ${text(item.msg)}` : text(item.msg);
      });
      message = messages.filter(Boolean).join('；');
      code = 'VALIDATION';
    }
  } catch {
    // 不是 JSON（例如网关直接返回的 HTML / 纯文本），下面用原文
  }
  if (!message) {
    message = body.trim() ? body.trim().slice(0, 500) : `${response.status} ${response.statusText}`.trim();
  }

  const status = response.status || (/^\d{3}$/.test(code) ? Number(code) : 0);
  return new ApiError({
    status,
    code: code || String(status),
    message,
    provider,
    raw,
    hint: hintFor(status, code, provider),
  });
}

/** 给响应体套一层计数，调用方照常读 body，进度通过回调吐出来。 */
function trackProgress(response: Response, onProgress: NonNullable<RequestOptions['onProgress']>): Response {
  const declared = Number(response.headers.get('content-length') ?? '');
  const total = Number.isFinite(declared) && declared > 0 ? declared : null;
  let received = 0;
  if (!response.body) return response;
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        onProgress(received, total);
        controller.enqueue(chunk);
      },
    }),
  );
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/** 所有 /api 请求的唯一出口：带上访问码、解析错误、按需上报进度。非 2xx 一律抛 ApiError。 */
export async function request(path: string, options: RequestOptions = {}): Promise<Response> {
  const headers = new Headers(options.headers);
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  }
  const accessCode = getSettings().accessCode;
  if (accessCode) headers.set(ACCESS_CODE_HEADER, accessCode);

  const provider = providerOf(path);
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: options.method ?? 'GET',
      headers,
      body,
      signal: options.signal,
    });
  } catch (error) {
    // 用户主动取消不是错误，原样抛出由调用方识别
    if (isAbortError(error)) throw error;
    throw new ApiError({
      status: 0,
      code: 'NETWORK',
      message: error instanceof Error ? error.message : String(error),
      provider,
      raw: '',
      hint: hintFor(0, 'NETWORK', provider),
    });
  }

  if (!response.ok) {
    const error = await toApiError(response, provider);
    if (error.code === 'ACCESS_REQUIRED' || error.code === 'ACCESS_DENIED') setAccessState('invalid');
    throw error;
  }
  return options.onProgress ? trackProgress(response, options.onProgress) : response;
}

export async function apiJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await request(path, options);
  return (await response.json()) as T;
}

export async function apiBlob(
  path: string,
  options: RequestOptions = {},
): Promise<{ blob: Blob; contentType: string }> {
  const response = await request(path, options);
  const blob = await response.blob();
  return { blob, contentType: response.headers.get('content-type') ?? '' };
}
