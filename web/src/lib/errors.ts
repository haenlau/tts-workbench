import { ApiError } from '../api/client';
import { ProviderError } from '../providers/types';

export interface ErrorView {
  title: string;
  detail: string;
  hint?: string;
  status?: number;
  raw?: string;
}

/** 把任意异常整理成可直接展示的三段：标题、引擎原话、给用户的处理建议。 */
export function describeError(error: unknown): ErrorView {
  if (error instanceof ApiError) {
    return {
      title: error.status > 0 ? `请求失败 · HTTP ${error.status}` : '连接失败',
      detail: error.message,
      hint: error.hint,
      status: error.status,
      raw: error.raw,
    };
  }
  if (error instanceof ProviderError) {
    return { title: '引擎返回异常', detail: error.message };
  }
  if (error instanceof Error) {
    return { title: '出错了', detail: error.message };
  }
  return { title: '出错了', detail: String(error) };
}
