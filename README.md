# Air1 · AI 声音工作台

同时接入 **小米 MiMo** 与 **Fish Audio** 的在线语音合成工作台，部署在 Cloudflare Workers 上。仓库名沿用 `tts-workbench`。

## 四个入口

- **创作台**：宽幅写作区 + 悬浮操作栏 + 右侧「声音配置」面板。默认引擎是 **Fish Audio**，每个引擎各自记住你上次用的音色；文案和参数自动存草稿，切页、刷新都不丢，合成到一半离开也会继续。MiMo 是导演风格指令加三档语速，Fish 是风格提示、模型和连续语速。每次生成的音频作为一轨「Take」留在列表里，每轨都标着对应的文案和参数，方便反复调参对比、星标、下载。
- **音色库**：发现音色（Fish 公开音色库按 中文 → 日语 → 英语 → 其他语言 分组展示，另有 MiMo 预置）、我的克隆、AI 设计。克隆和设计出来的音色两家引擎通用。
- **素材库**：每次生成自动保存在浏览器里，可搜索、筛选、星标、回听、下载、把参数带回创作台。
- **设置**：引擎连接测试、访问码、默认参数、外观、本地数据备份。

全站只有一个播放器，固定在底部，切换页面不会打断声音。在 Takes 或素材库里播放时可以上一轨 / 下一轨、拖动波形跳转，支持倍速、音量，以及按原格式下载或导出为 WAV。

界面只有黑白灰，像一台电子书：**墨水**是墨黑底配纸色文字，**纸张**是米白纸面配墨色文字，在侧边栏左下角或设置页切换，默认墨水。两家引擎靠形状区分（Fish 实心，MiMo 描边），只有出错、成功、提醒这类状态才带一点颜色。写作区用宋体，正文读起来像书页。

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

密钥只保存在 Worker 的环境变量里，浏览器接触不到；可选的访问码用于限制谁能使用。音色、素材库和设置全部存在浏览器本地，没有服务端存储。

网站图标和界面里的 logo 是 🎧 emoji，图案取自 Microsoft Fluent Emoji（MIT 许可，见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)）。

## 文档

架构、接口、本地代理、部署步骤、验证状态与排错，全部在 **[HANDOFF.md](./HANDOFF.md)**。
