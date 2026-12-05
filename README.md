# TTS 工作台

同时接入 **小米 MiMo** 与 **Fish Audio** 的在线语音合成工作台，部署在 Cloudflare Workers 上。

- **文本转语音**：选引擎、选音色，生成 MP3 / WAV（Fish 另支持 Opus / PCM），在线试听并下载
- **音色克隆**：上传音频样本得到自己的音色，两家引擎通用
- **音色设计**：用文字描述生成新音色
- **风格控制**：自然语言指令 + 标签快捷插入
- **音色库**：MiMo 预置、我的音色、Fish 模型、Fish 公开音色库
- **历史记录**：自动保存，可回听、下载、复用参数

密钥只保存在 Worker 的环境变量里，浏览器接触不到；可选的访问码用于限制谁能使用。

## 快速开始

```bash
npm install
cp .dev.vars.example .dev.vars    # 填入两家的 API Key
npm run dev                       # http://localhost:5173
```

## 部署

推送到的 GitHub 仓库接入 Cloudflare Workers Builds 即可自动构建部署：

- 根目录 `/`
- 构建命令 `npm run build`
- 部署命令 `npx wrangler deploy`

然后在 Worker 的 Settings → Variables and Secrets 里添加 `MIMO_API_KEY`、`FISH_API_KEY`，以及可选的 `ACCESS_CODE`。

## 文档

架构、接口、本地代理、部署步骤、验证状态与排错，全部在 **[HANDOFF.md](./HANDOFF.md)**。
