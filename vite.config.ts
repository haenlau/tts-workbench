import { existsSync, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
// 这三个文件构成 Vite 配置的引用链。Vite 计划改用原生加载器，所以链路上的导入都显式带 .ts 扩展名。
import { handleApi, type ApiEnv } from './shared/api/core.ts';

const API_ENV_KEYS: (keyof ApiEnv)[] = ['MIMO_API_KEY', 'FISH_API_KEY', 'MIMO_BASE_URL', 'FISH_BASE_URL', 'ACCESS_CODE'];

/**
 * 读取 .dev.vars（dotenv 风格）。`wrangler dev` 读的也是这个文件，
 * 所以本地只需要维护一份密钥，两种开发方式行为一致。
 */
function loadDevVars(): ApiEnv {
  const file = fileURLToPath(new URL('.dev.vars', import.meta.url));
  if (!existsSync(file)) return {};
  const env: Record<string, string> = {};
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, '');
    let value = line.slice(eq + 1).trim();
    if (/^(".*"|'.*')$/.test(value)) value = value.slice(1, -1);
    env[key] = value;
  }
  return env as ApiEnv;
}

/** 真实环境变量优先于 .dev.vars，方便临时覆盖单个值。 */
function mergeEnv(devVars: ApiEnv): ApiEnv {
  const env: ApiEnv = { ...devVars };
  for (const key of API_ENV_KEYS) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
}

/**
 * 本地开发时在 Vite 里直接跑同一份 /api 处理逻辑（Node），不经过 workerd。
 * 原因：本机访问 api.fish.audio 需要走系统代理，而 workerd 的出站请求不走代理；
 * Node 24 的 fetch 支持 NODE_USE_ENV_PROXY，由 scripts/dev.mjs 负责开启。
 */
function localApiPlugin(): Plugin {
  let env: ApiEnv = {};
  return {
    name: 'tts-local-api',
    configResolved() {
      env = mergeEnv(loadDevVars());
    },
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const target = req.url ?? '';
        if (!(target === '/api' || target.startsWith('/api/'))) return next();
        try {
          const method = (req.method ?? 'GET').toUpperCase();
          const headers = new Headers();
          for (const [name, value] of Object.entries(req.headers)) {
            if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value);
          }
          const hasBody = method !== 'GET' && method !== 'HEAD';
          const request = new Request(`http://local${target}`, {
            method,
            headers,
            body: hasBody ? (Readable.toWeb(req) as unknown as ReadableStream) : undefined,
            duplex: 'half',
          } as RequestInit);

          const response = await handleApi(request, env);

          res.statusCode = response.status;
          response.headers.forEach((value, name) => res.setHeader(name, value));
          if (response.body) {
            const nodeStream = Readable.fromWeb(response.body as unknown as Parameters<typeof Readable.fromWeb>[0]);
            nodeStream.pipe(res);
          } else {
            res.end();
          }
        } catch (err) {
          next(err);
        }
      });
    },
  };
}

export default defineConfig({
  root: fileURLToPath(new URL('./web', import.meta.url)),
  plugins: [react(), tailwindcss(), localApiPlugin()],
  server: {
    port: 5173,
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
