/**
 * 前后端共用的接口契约：常量与类型，不含任何运行时代码。
 * 浏览器端只需要这里的内容；代理逻辑在 core.ts 里，只在 Worker / 本地开发服务器运行。
 */
export const ACCESS_CODE_HEADER = 'X-Access-Code';

export type ProviderId = 'mimo' | 'fish';

/** GET /api/config 的响应。只回答“要不要访问码、哪些引擎配好了密钥”，绝不包含密钥本身。 */
export interface ApiConfig {
  accessRequired: boolean;
  providers: Record<ProviderId, { configured: boolean }>;
}
