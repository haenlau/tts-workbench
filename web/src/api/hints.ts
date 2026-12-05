import type { ProviderId } from '../../../shared/api/contract';

/** 工作台代理层自己产生的错误码（响应体形如 { error: { code, message } }）。 */
const CODE_HINTS: Record<string, string> = {
  ACCESS_REQUIRED: '请先填写访问码。',
  ACCESS_DENIED: '访问码不正确，请重新填写。',
  NOT_CONFIGURED:
    '该引擎还没有配置密钥。线上请在 Cloudflare 控制台为 Worker 添加对应的 Secret；本地开发请写入 .dev.vars。',
  UPSTREAM_UNREACHABLE: '无法连接引擎服务器：请检查接入地址（BASE_URL）是否正确，以及当前网络能否直达。',
  NOT_FOUND: '请求的接口不在代理白名单内。',
  METHOD_NOT_ALLOWED: '请求方法不被支持。',
  PAYLOAD_TOO_LARGE: '请求体过大，请缩短文本或换用更小的音频样本。',
  NETWORK: '无法连接工作台服务，请检查网络后重试。',
};

/** 引擎返回的 HTTP 状态码。 */
const STATUS_HINTS: Record<number, string> = {
  400: '请求参数有误，请检查音色、模型与文本内容。',
  401: '引擎拒绝了密钥：请检查该引擎的 API Key 是否正确、是否过期。',
  402: '账户余额不足，请前往引擎控制台充值。',
  403: '引擎拒绝了访问：可能是地区限制，或 Key 被风控。',
  404: '资源不存在：请检查音色 / 模型 ID。',
  413: '请求体过大。',
  421: '内容被引擎的安全策略过滤，请调整文本。',
  422: '请求参数校验未通过，请对照提示修改。',
  429: '请求过于频繁或并发超限，请稍后重试。',
};

/** 给用户的一句处理建议。原始报错原样展示，这里只补充“该怎么办”。 */
export function hintFor(status: number, code: string, provider: ProviderId | null): string {
  if (CODE_HINTS[code]) return CODE_HINTS[code];
  if (status === 402 && provider === 'fish') {
    return 'Fish 账户没有该模型的额度：新账户可先充值，或改用免费模型 s3-pro-free。';
  }
  if (STATUS_HINTS[status]) return STATUS_HINTS[status];
  if (status >= 500) return '引擎服务暂时不可用，请稍后重试。';
  return '';
}
