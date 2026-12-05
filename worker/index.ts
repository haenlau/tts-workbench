import { handleApi, type ApiEnv } from '../shared/api/core.ts';

/** ASSETS 是 wrangler.jsonc 里 assets.binding 绑定的静态资源 Fetcher。 */
export interface Env extends ApiEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) return handleApi(request, env);
    return env.ASSETS.fetch(request);
  },
};
