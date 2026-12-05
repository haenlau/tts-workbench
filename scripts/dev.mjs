#!/usr/bin/env node
/**
 * 本地开发启动器。
 *
 * 做一件事：探测本机代理，然后以 NODE_USE_ENV_PROXY=1 拉起 Vite。
 * 代理逻辑本身在 vite.config.ts 的 localApiPlugin 里（与线上 Worker 共用 shared/api/core.ts），
 * 但 Node 只在进程启动时读取 NODE_USE_ENV_PROXY，所以必须由这里先设好再 spawn。
 *
 *   npm run dev                      自动探测（环境变量 HTTPS_PROXY 优先，否则读 Windows 系统代理）
 *   TTS_DEV_NO_PROXY=1 npm run dev   明确不走代理
 *   HTTPS_PROXY=http://127.0.0.1:7890 npm run dev   指定代理
 */
import { spawn, execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);

function detectProxy() {
  const explicit = process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy;
  if (explicit) return { url: explicit, source: '环境变量' };
  if (process.platform !== 'win32') return null;
  try {
    const output = execSync('reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (!/ProxyEnable\s+REG_DWORD\s+0x1/.test(output)) return null;
    const server = /ProxyServer\s+REG_SZ\s+(\S+)/.exec(output)?.[1];
    if (!server) return null;
    // 可能是 "127.0.0.1:10808"，也可能是 "http=host:port;https=host:port"
    const parts = Object.fromEntries(
      server.split(';').map((item) => {
        const [key, value] = item.split('=');
        return value ? [key, value] : ['all', key];
      }),
    );
    const target = parts.https || parts.all || parts.http;
    return { url: target.includes('://') ? target : `http://${target}`, source: 'Windows 系统代理' };
  } catch {
    return null;
  }
}

const proxy = process.env.TTS_DEV_NO_PROXY === '1' ? null : detectProxy();
const env = { ...process.env };
if (proxy) {
  env.NODE_USE_ENV_PROXY ||= '1';
  env.HTTPS_PROXY ||= proxy.url;
  env.HTTP_PROXY ||= proxy.url;
  env.NO_PROXY ||= 'localhost,127.0.0.1,::1';
  console.log(`[dev] 出站请求经代理 ${proxy.url}（来自${proxy.source}）。设置 TTS_DEV_NO_PROXY=1 可禁用。`);
} else {
  console.log('[dev] 不使用代理。若 api.fish.audio 无法访问，请开启系统代理或设置 HTTPS_PROXY。');
}

// Vite 的 package.json 没有 export "./bin/vite.js"，只能从包目录按 bin 字段定位可执行文件。
const vitePackageDir = path.dirname(require.resolve('vite/package.json'));
const vitePackage = JSON.parse(readFileSync(path.join(vitePackageDir, 'package.json'), 'utf8'));
const viteBin = path.join(vitePackageDir, typeof vitePackage.bin === 'string' ? vitePackage.bin : vitePackage.bin.vite);
const root = fileURLToPath(new URL('..', import.meta.url));
const child = spawn(process.execPath, [viteBin, ...process.argv.slice(2)], { stdio: 'inherit', env, cwd: root });
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
