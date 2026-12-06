# Air1 · 交接手册

> 这份手册是项目的权威文档。接手任何相关工作先读它。
> 最后更新：2026-12-06（外观改成「墨水 / 纸张」；「音色中心」改名「音色库」、「音频库」改名「素材库」。上一轮同日：交互逻辑修复）

## 1. 这是什么

**Air1** 是一个同时接入 **小米 MiMo** 与 **Fish Audio** 的在线语音合成工作台，部署在 Cloudflare Workers 上。仓库名和 Worker 名沿用 `tts-workbench`。

界面是四个入口：

| 入口 | 地址 | 说明 |
|---|---|---|
| 创作台 | `#/studio` | 写作区 + 悬浮操作栏 + 右侧「声音配置」面板；每次生成留下一轨 Take |
| 音色库 | `#/voices` | 三个分页：发现音色（`tab=discover`，`sub=presets` / `public`）、我的克隆（`tab=clone`）、AI 设计（`tab=design`） |
| 素材库 | `#/history` | 自动保存的生成记录，可搜索、星标、回听、复用参数 |
| 设置 | `#/settings` | 引擎、访问码、默认参数、外观、本地数据 |

能力范围是两家引擎能力的交集：

| 能力 | 说明 |
|---|---|
| 文本转语音 | 选引擎、选音色、输入文本，生成音频，在线试听并下载 |
| 音色克隆 | 上传音频样本得到自己的音色，两家引擎都能用 |
| 音色设计 | 用文字描述生成新音色 |
| 风格控制 | 自然语言指令 + 标签快捷插入（两家语法不同，界面按引擎切换） |
| 双引擎 A/B | 同一句文案同时用 MiMo 和 Fish 各合成一轨，方便对比；只在音色两家都能用、且两家都配了密钥时可用 |
| 全局播放器 | 固定在底部，切换页面不断音；上一轨 / 下一轨、拖动波形、倍速、音量、导出 |

输出格式：MP3 / WAV 两家都支持；Fish 额外支持 Opus、PCM。

旧地址 `#/clone`、`#/design` 仍然能打开，会跳到音色库对应的分页。localStorage 的键名（`tsw.settings`、`tsw.theme`、`tsw.stash`）和 IndexedDB 的结构沿用改版前的，老数据不用迁移。

### Fish 优先（2026-12-05 定的）

- **默认引擎是 Fish Audio。** 界面里凡是两家引擎并排出现的地方（创作台的引擎开关、设置页的引擎卡片和默认引擎、素材库筛选、试听按钮、音色选择弹窗的分组）都把 Fish 放在前面。想用 MiMo：在创作台右侧切一下，或者到设置页把默认引擎改回去。
- **设置带版本号了**（存在 `tsw.settings` 里的 `v` 字段，现在是 2）。第 1 版的设置只要改过任何一项，就会把当时的默认值 MiMo 一并存下来，分不出是不是用户自己选的，所以从旧版升上来时一律回到新的默认引擎，确实想要 MiMo 的要在设置页重选一次。以后再改默认值，照这个办法把 `SCHEMA_VERSION` 加一并处理旧数据，不要直接改 `DEFAULT_SETTINGS` 了事。
- **每个引擎各自记住上次用的音色**（`lastVoices.mimo` / `lastVoices.fish`）。打开创作台恢复默认引擎的那一个；切换引擎时当前音色用不了，也先换回这个引擎上次用的。Fish 没有内置的默认音色，没有这一条的话每次打开都是「请先选择音色」。恢复的是本地音色时会先确认它还在。
- **Fish 公开音色库按语言分组展示**：中文 → 日语 → 英语 → 其他语言，各组各自翻页。原因见第 8 节：接口默认按热度排，不按语言分别取的话中文音色根本露不出来。
- **网站图标和 logo 是 🎧 emoji**，见下面的「换图标」。

### 和设计稿不一样的地方

改版参考的是一份「声境 Studio」效果图，落地时按两家引擎的实际情况做了取舍，不是逐像素复刻：

- **没有多角色对话模式**：MiMo 没有对应能力，两家引擎的交集里没有它。
- **没有 Fish 的 Temperature / Top-P 滑块**：Fish 文档写明这两个参数对 S3 Pro 没有效果，而默认模型就是 `s3-pro-free`，放两个不起作用的滑块只会误导。
- **没有 MiMo 的「情感张力」滑块**：MiMo 没有这个参数，只有三档语速，由适配器转换成一句文字指令附加到风格里。
- **导出只有「按原格式下载」和「导出为 WAV」**：浏览器没有 MP3 编码器，WAV 转 MP3 做不了。
- **配色和设计稿不同**：设计稿是带琥珀色强调的深色界面，2026-12-06 换成了黑白灰的「墨水 / 纸张」。

### 外观：墨水和纸张（2026-12-06 定的）

两套外观只有黑白灰，要的是 Kindle 那种电子书的感觉。名字、图标、取色集中在这几处：`styles.css`（全部取值）、`lib/hooks.ts`（`THEME_META` 名字与说明、`THEME_ICONS` 图标、`THEME_ORDER` 顺序）。

- **「纸张」是米白纸面配墨色文字**（`light`），**「墨水」反过来**，墨黑底配纸色文字（`dark`）。默认墨水。存法没变：localStorage 的 `tsw.theme`，值还是 `light` / `dark`，界面上显示的名字只写在 `THEME_META`。想改成默认纸张，要同时改 `lib/hooks.ts` 的 `useTheme` 和 `index.html` 里那段首屏脚本。
- **强调色就是墨色**：`--accent`、`--cta` 都等于 `--ink`。选中、播放进度、开关、星标靠「实心」和「描边」区分，不靠颜色。原来的琥珀、珊瑚、冰蓝全部去掉了，链接也不再靠颜色识别，改成墨色加一条淡下划线（`underline decoration-line-strong hover:decoration-ink`）。
- **两家引擎不带颜色，靠形状分**：Fish 是实心墨点、实心标签（`--fish` / `--fish-soft` / `--on-fish`），MiMo 是空心墨圈、描边标签（`--mimo`，`--mimo-soft` 是透明的）。取色在 `components/ui.tsx` 的 `PROVIDER_BADGE_CLASS`，圆点在 `ProviderBadge.tsx` 的 `ProviderDot`。所有标签（`Badge`）都带一条 1 像素的边，不然描边的 MiMo 标签会比别的高出两像素。不要给某一家单独配颜色。
- **带颜色的只有状态**：`--danger` 朱红（像盖在纸上的印章）、`--success` 淡绿、`--warning` 赭石，都压得很暗、只占很小的面积。出错必须一眼看出来，所以没有把它也做成灰色。
- **写作区用衬线体**（`font-serif` → `--font-serif`），其它地方都是无衬线，和 Kindle 的分法一样（正文 Bookerly，界面 Ember）。不下载字体，按系统里有的挑：Kindle 的 Bookerly → 西文 Georgia → 各平台的宋体。Windows 上通常落到中易宋体（SimSun），字号小了会发虚，所以衬线体只用在写作区这一处（18px），不要往小字上用。
- **纸纹**：`--grain` 是一段内嵌的 SVG（`feTurbulence` 噪点），铺在页面底、侧边栏和卡片（`bg-surface`）上；输入框、悬停底色这些 `bg-surface-2 / 3` 是干净的。墨水主题里 `--grain: none`。想调浓淡，改两个 `feColorMatrix` 末尾的 `±0.28`（两处一起改）；不想要就把 `:root` 里的 `--grain` 也设成 `none`。滤镜区域必须写成 `0 0 100% 100%`，否则无缝平铺的周期不等于图片大小，每 240 像素会出现一条接缝。
- **声纹球是墨球**：`VoiceOrb.tsx` 从五档墨色（`--wash-0` 最淡 … `--wash-4` 最浓）里取三档做径向渐变，哪个音色用哪三档由名字决定。墨水主题里五档整个反过来，球在墨黑底上才看得见。
- **投影**：Tailwind 的 `shadow-sm / lg / xl / 2xl` 换成了墨色的淡影（`--elevation`），界面其它地方是平的。不要再写 `shadow-[…]` 这种自带 rgba 的投影。
- **加颜色一律加语义名**：`:root` 和 `.dark` 各写一个值，再在 `@theme inline` 里登记成 `--color-*`。组件里不出现具体色值。

## 2. 目录结构

```
tts-workbench/
├── package.json            单一根配置，CI 一条命令即可构建
├── wrangler.jsonc          Worker 配置：入口、静态资源目录、默认接入地址
├── vite.config.ts          前端构建 + 本地开发用的 /api 中间件
├── tsconfig.json
├── .dev.vars.example       密钥模板；复制为 .dev.vars 后填写（.dev.vars 不入库）
├── THIRD_PARTY_NOTICES.md  第三方素材声明（目前只有 logo 用的 Fluent Emoji，MIT）
├── shared/api/
│   ├── contract.ts         前后端共用的常量与类型
│   └── core.ts             /api 的全部处理逻辑（Worker 与本地开发共用同一份）
├── worker/index.ts         Worker 入口：/api → core，其余 → 静态资源
├── scripts/dev.mjs         本地开发启动器（探测系统代理后拉起 Vite）
└── web/
    ├── index.html         首屏前按 localStorage 决定 dark 类，避免主题闪烁；网站图标的 <link> 也在这里
    ├── public/            favicon.svg（🎧 emoji，和界面里的 logo 是同一张图）及由它渲染的三个 PNG
    └── src/
        ├── App.tsx         启动流程、访问码门、外壳（侧边栏 / 顶栏 / 底部播放器）
        ├── api/            请求封装、错误解析、引擎配置、访问码状态
        ├── audio/          WAV 解析与封装、解码与波形分析、全局播放器、下载命名
        ├── components/     基础 UI、Dock（底部播放器）、Waveform、VoiceOrb、对话框、提示、错误条、试听
        ├── lib/            工具函数、路由、通用 Hook
        ├── pages/          Studio · VoicePicker · Voices · Clone · Design · History · Settings
        ├── studio/         创作台的状态（模块级，跨页面保留；文案和参数另存一份草稿）
        ├── providers/      引擎适配层：types · presets · mimo · fish
        └── storage/        IndexedDB（音色、素材库）、设置、备份导入导出
```

### 前端几块的分工

| 文件 | 职责 |
|---|---|
| `audio/player.ts` | 全局播放器的全部状态与操作。整个应用只有**一个** `<audio>` 元素，状态放在模块级，组件通过 `useSyncExternalStore` 订阅 |
| `audio/tracks.ts` | 把素材库记录包成可播放的轨道；轮到它时才去 IndexedDB 取音频 |
| `audio/decode.ts` | `analyzeBlob` 解码一次取时长和波形（按 Blob 缓存）；`renderWav` 拼接并输出 WAV |
| `components/Dock.tsx` | 底部播放器：上一轨 / 播放 / 下一轨、波形、时间、倍速、音量、导出 |
| `components/Waveform.tsx` | 波形。只有「正在播放的那一条」订阅进度并可以拖动，列表里其它波形是静态缩略图 |
| `components/voicePreview.ts` | `useVoicePreview`：试听一个音色，结果交给全局播放器 |
| `studio/store.ts` | 创作台的全部状态和规则：文案、参数、Takes、进行中的合成、恢复上次音色、A/B。规则见下面的「创作台的几条规则」 |
| `pages/Studio.tsx` | 创作台的界面。自己只留「这次显示」的状态（分页、弹窗开合），其余都读 `studio/store.ts` |
| `pages/VoicePicker.tsx` | 创作台里的音色选择弹窗，按来源分组，可以搜索 |
| `styles.css` | 「墨水 / 纸张」两套取值、纸纹、书宋体、投影。组件只用语义名（`bg-surface`、`text-ink`、`bg-cta`…），两套值都在这里。规则见第 1 节「外观」 |

**播放器的几条约定，改它之前先看：**

- 状态分两份：`usePlayer()` 是元状态（当前轨道、是否在放、队列、倍速），`usePlayerClock()` 是进度，播放时约 30 帧/秒刷新。这样进度更新只会重绘正在播放的那条波形，不会带着整个页面重渲染。
- 队列按 `id` 去重，上限 60 条。「上一轨 / 下一轨」只在队列里移动：创作台传 Takes 列表、素材库传当前筛选出的列表。
- **同一个 `id` 可能带上新的音频**（每次试听都是重新合成的）。对象 URL 缓存记住的是「id + Blob」，Blob 变了就重新生成；`playTrack` 会把队列里同一条换成这次传入的版本。
- `playTrack` 之后立刻把 `playing` 置为 true，`play()` 被拒绝时再改回错误状态；每次播放带一个会话号，上一次播放遗留的落空不作数。
- 新增一处「点一下出声」的地方，直接调 `playTrack(track, queue?)`；要「已在播放则暂停」就先比 `player.currentId` 再 `togglePlay()`。不要另起 `<audio>`。
- **要不要传 `queue`，想清楚再定。** 传了，这一段就成了列表的一员，上一轨 / 下一轨在列表里移动；不传就是单独播放，它不进任何列表，上一轨 / 下一轨不可用（试听、克隆效果、设计候选都是这样）。队列是看不见的，让各种来源的音频混进去，「下一轨」就没有人说得清会放什么。单独播放会替换掉原来的列表；想回到某个列表，在那个列表里点一下任意一条。

**创作台的几条规则（都在 `studio/store.ts`），改之前先看：**

- **状态是全局的。** 文案、参数、Takes、进行中的合成都在模块级，离开创作台再回来还在，合成到一半去别的页面也继续。界面组件只留「这次显示」的状态。以后给创作台加东西，凡是“离开页面不该丢”的，放进 store，不要写进组件的 `useState`。
- **文案和参数有草稿**（localStorage `tsw.studio.draft`，改动后 400ms 落盘，关页面前再写一次），刷新不丢。Takes 带着音频，只在本次会话里保留，最多 100 轨。`tsw.stash` 那套一次性交接数据是另一回事，不要混用。
- **合成中不能再发起。** 按钮、快捷键、A/B、失败后的「重新生成」最后都走 `run()`，那里有一道统一的门槛。放行的后果是把正在进行的那一次悄悄取消再重来，界面上还看不出来。
- **A/B 哪家先返回，哪家的 Take 就先上屏**，不等另一家；先回来的那一轨自动播放（PCM 除外，它放不了）。Take 的编号按发起顺序分配，所以 Fish 那一轨固定在列表上面，和返回先后无关。
- **语速只有一个**（`speed`，0.5–2 的连续值）。Fish 直接用；MiMo 面板上的慢 / 正常 / 快是它落在哪一档，选某一档就是把它设成 0.8 / 1 / 1.25。这样 A/B 时两家说的是同一个语速。风格指令没有这种换算，两家拿到的是同一段文字。
- **输出格式每个引擎各记各的**（`formats.mimo` / `formats.fish`）。A/B 时两家用同一种：优先 Fish 的选择，MiMo 不支持（Opus / PCM）就用 MiMo 那边的。
- **地址栏里的 `provider` / `kind` / `id` 是一次性的。** 用完立刻用 `history.replaceState` 从地址栏拿掉（只改当前这条历史记录）。不拿掉的话，之后换了引擎、换了音色，一刷新又被改回去。要让创作台“带着某个音色打开”，从别的页面 `navigate('studio', { provider, kind, id })` 就行，不要指望刷新。
- **每个引擎各自记住上次用的音色**（设置的 `lastVoices`）。打开创作台恢复默认引擎的那一个；切引擎时当前音色用不了，先换回这个引擎上次用的。换掉音色、默认引擎没有密钥而自动切走，都要在面板里写明原因（`notice`），不能只是一闪而过的提示。
- **失败后的按钮叫「重新生成」不叫「重试」。** 它用的是此刻面板上的内容：报错以后用户多半已经照着提示改过文案了，原样重发只会再失败一次。
- **Take 要能分辨。** 每一轨记着自己那段文案和参数（`summary`：语速、模型、格式、风格），列表里显示出来；换了文案的地方有一条分隔线。以后加参数，记得加进 `describeTake`。

**换网站图标（logo 和 favicon 是同一张图）：**

1. 素材用 [Microsoft Fluent Emoji](https://github.com/microsoft/fluentui-emoji) 的扁平版 SVG（MIT），或者任何别的 SVG；用了别家的素材就往 `THIRD_PARTY_NOTICES.md` 里加一条。
2. 照 `web/public/favicon.svg` 的样子把素材包进一层 `<svg>`，垫一块深色圆角底板（耳机是白色的，不垫底板在浅色标签栏和「纸张」外观里看不见）。**根节点上的 `fill="none"` 不能删**：素材里有路径没有自带填充，靠它才不可见，漏了会在图案中间多出一块黑色。
3. 用浏览器把这张 SVG 分别按 192 / 180 / 32 像素渲染成 `icon-192.png`、`apple-touch-icon.png`、`favicon-32.png`（Safari 不认 SVG 图标，手机加到主屏幕也要用 PNG）。
4. `web/index.html` 里四个 `<link>` 和 `web/src/App.tsx` 里的 `BRAND_ICON` 各带一个 `?v=`，一起加一。浏览器对网站图标缓存得很凶，不加的话你自己都看不到新图标。

## 3. 架构

```
浏览器（React 19 + Vite + TypeScript + Tailwind v4）
   │  同源请求 /api/*，带 X-Access-Code 请求头
   ▼
Cloudflare Worker（worker/index.ts → shared/api/core.ts）
   ├─ GET /api/config    是否需要访问码、哪些引擎已配置（绝不返回密钥）
   ├─ GET /api/access    校验访问码
   ├─ /api/mimo/*        白名单路径 → MIMO_BASE_URL，注入 Authorization
   ├─ /api/fish/*        白名单路径 → FISH_BASE_URL，注入 Authorization
   └─ 其余路径           静态资源 web/dist（前端路由做 SPA 回退）
```

### 请求链路

| 方法 | 路径 | 上游 |
|---|---|---|
| GET | `/api/config` | 无 |
| GET | `/api/access` | 无 |
| POST | `/api/mimo/chat/completions` | `MIMO_BASE_URL` + `/chat/completions` |
| GET | `/api/mimo/models` | `MIMO_BASE_URL` + `/models`（测试连接） |
| POST | `/api/fish/v1/tts` | `FISH_BASE_URL` + `/v1/tts` |
| POST | `/api/fish/v1/voice-design` | `FISH_BASE_URL` + `/v1/voice-design` |
| GET / POST | `/api/fish/model` | `FISH_BASE_URL` + `/model` |
| GET / PATCH / DELETE | `/api/fish/model/:id` | `FISH_BASE_URL` + `/model/:id` |
| GET | `/api/fish/wallet/self/api-credit` | 余额查询 |

### 三条硬约定

1. **密钥只存在于 Worker 的环境变量里。** 浏览器永远拿不到；浏览器发来的 `Authorization`、`Cookie` 会被丢弃，密钥只在代理层注入。
2. **代理层不解析请求体和响应体。** Worker 免费版每次请求只有 10ms CPU，而 MiMo 克隆请求体可达十几 MB，所以一律流式透传。
3. **错误原样透传。** 上游的非 2xx 状态码和响应体不改写，前端把引擎原话显示出来并附一句处理建议。不做静默回退——例如 Fish 对无法识别的模型名会悄悄回退到付费模型，这种事不替用户做决定。

### 路径白名单

加新接口时只改 `shared/api/core.ts` 里的 `ROUTES` 一张表。白名单之外一律 404，防止 Worker 被当成开放代理。

## 4. 本地开发

### 环境要求

- Node.js ≥ 22.12（项目 `.nvmrc` 为 24）
- npm

### 第一次启动

```bash
npm install
cp .dev.vars.example .dev.vars    # 然后填入两家的 Key
npm run dev                       # 打开 http://localhost:5173
```

### 关于代理（重要）

`api.fish.audio` 在部分网络下 DNS 被污染，直连会超时。因此本地开发**不经过 workerd**，而是让 Vite 开发服务器直接运行 `shared/api/core.ts` 里的同一份代理逻辑（Node 进程），出站请求走代理：

- `scripts/dev.mjs` 会自动探测代理：优先读环境变量 `HTTPS_PROXY`，否则读 Windows 系统代理设置。
- 代理通过 Node 的 `NODE_USE_ENV_PROXY` 生效，这个变量只在进程启动时读取，所以启动器是先设好再拉起 Vite。
- 不想走代理：`TTS_DEV_NO_PROXY=1 npm run dev`。
- 指定代理：`HTTPS_PROXY=http://127.0.0.1:7890 npm run dev`。

线上 Worker 在 Cloudflare 网络内直连两家引擎，不需要任何代理。

### 其它命令

| 命令 | 作用 |
|---|---|
| `npm run dev` | 本地开发（带热更新） |
| `npm run typecheck` | 仅做类型检查 |
| `npm run build` | 类型检查 + 生产构建，输出到 `web/dist` |
| `npm run dev:worker` | 构建后用 `wrangler dev` 本地跑真正的 Worker 运行时 |
| `npm run deploy` | 构建并部署（需要 `CLOUDFLARE_API_TOKEN`） |

`wrangler dev` 跑在 workerd 里，出站请求不走系统代理，所以在这种网络下访问不了 Fish；它只用于验证 Worker 运行时本身的行为。

## 5. 环境变量

| 变量 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `MIMO_API_KEY` | Secret | 是 | MiMo 的 API Key |
| `FISH_API_KEY` | Secret | 是 | Fish Audio 的 API Key |
| `MIMO_BASE_URL` | 变量 | 否 | 默认 `https://api.xiaomimimo.com/v1` |
| `FISH_BASE_URL` | 变量 | 否 | 默认 `https://api.fish.audio` |
| `ACCESS_CODE` | Secret | 否 | 设置后只有持有访问码的人能使用 |

- **MiMo 的 Base URL 要带 `/v1`**，代理会在后面拼接 `/chat/completions`。
- **Fish 走原生 REST 接口**，不是 OpenAI 兼容接口。如果把 `FISH_BASE_URL` 指向只透传 OpenAI 兼容接口的中转站，音色设计和模型管理会不可用。
- 两个 Base URL 已写在 `wrangler.jsonc` 的 `vars` 里，可在控制台直接改。
- 密钥**不要**写进 `wrangler.jsonc`，用 `wrangler secret put NAME` 或控制台录入。

## 6. 部署

### 方式 A：GitHub + Workers Builds（推荐，推送即部署）

1. 把仓库推到 GitHub。
2. Cloudflare 控制台 → Workers & Pages → 创建应用 → 选择 GitHub 仓库。
3. 构建设置：根目录 `/`，构建命令 `npm run build`，部署命令 `npx wrangler deploy`，生产分支 `main`。
4. 打开 Worker → Settings → Variables and Secrets，添加 `MIMO_API_KEY`、`FISH_API_KEY`（选 Secret 类型），以及可选的 `ACCESS_CODE`。
5. 之后每次 `git push` 到 `main` 自动构建部署。

注意：控制台里 Worker 的名字必须与 `wrangler.jsonc` 的 `name`（`tts-workbench`）一致，否则构建失败。免费版每月 3000 构建分钟，每次构建约 1 分钟。

### 方式 B：本机直接部署

```bash
CLOUDFLARE_API_TOKEN=... npm run deploy
```

Token 需要「Edit Cloudflare Workers」权限。本机不要运行 `wrangler login`，授权回调会卡死。

### 自定义域名

Worker → Settings → Domains & Routes → 添加自定义域（域名需已托管在同一个 Cloudflare 账号）。

## 7. 数据存储

全部数据只存在用户的浏览器里，没有任何服务端存储：

| 数据 | 位置 | 内容 |
|---|---|---|
| 音色元数据 | IndexedDB `voices` | 名称、描述、样本文本、Fish 模型 ID |
| 音色样本音频 | IndexedDB `voiceAudio` | 原始音频 Blob |
| 素材库元数据 | IndexedDB `history` | 引擎、音色、文本、参数、是否星标（`favorite`） |
| 素材库音频 | IndexedDB `historyAudio` | 音频 Blob |
| 设置与访问码 | localStorage `tsw.settings` | 默认参数、访问码、各引擎上次用的音色；带版本号 `v`（见第 1 节） |
| 外观 | localStorage `tsw.theme` | 只有值恰好是 `light` 才用「纸张」，其余情况一律「墨水」 |
| 创作台草稿 | localStorage `tsw.studio.draft` | 文案、风格、语速、格式等参数；带版本号 `v`。Takes 和“合成中”不在这里，只在内存里 |

- 音频与元数据分开存：列表加载时只读元数据，不占内存。轮到某条音频播放时才去取 Blob。
- 素材库最多保留 300 条，超出自动清理最旧的。
- 设置页提供导出 / 导入备份（ZIP，文件名 `air1-backup-<时间>.zip`；清单里的 `app` 字段仍是 `tts-workbench`，不要改，导入要靠它识别）。

## 8. 两家引擎的接口要点

### 小米 MiMo

- OpenAI 兼容的 `POST /chat/completions`。
- **要合成的文本放在 `assistant` 消息里**；`user` 消息可选，放风格指令。
- 三个模型：`mimo-v2.5-tts`（预置音色）、`mimo-v2.5-tts-voicedesign`（`user` 消息必填，内容即音色描述）、`mimo-v2.5-tts-voiceclone`（`audio.voice` 传 `data:<mime>;base64,...`）。
- 克隆样本只接受 MP3 / WAV，base64 之后不超过 10 MB。
- 输出格式 `mp3` / `wav` / `pcm` / `pcm16`。
- 限流：每个模型 100 RPM / 10M TPM。
- 错误体是 OpenAI 风格：`{ error: { message, code, type } }`。

### Fish Audio

- TTS：`POST /v1/tts`，模型通过请求头 `model` 指定。**默认模型 `s3-pro-free`**。
- 音色设计：`POST /v1/voice-design`，请求头 `model: voice-design-1`；会拒绝任何未定义的字段；候选音频是 WAV（base64）；`reference_text` 上限按接口参考页取 150 字符；按请求计费（$0.01），与候选数量无关。
- 克隆：`POST /model`（multipart），得到持久模型后用 `reference_id` 引用。官方说明持久模型比每次内联样本音质更好、延迟更低。
- **公开音色库的列表（`GET /model`，不带 Key 也能查）**，2026-12-05 实测：
  - 不带条件时按热度排，前 100 个里英语 44、西语 24、俄语 10、阿拉伯语 10、日语 5、**中文只有 3 个**；换 `sort_by=task_count` 也差不多。所以「中文优先」不能靠给已加载的结果排序。
  - `language` 参数按语言筛选，一次只能传一种（`language=zh,en` 返回空），可以和 `title` 叠加。每种语言各有独立的 1000 条窗口（`language=zh` 翻到第 10 页才结束），中文音色至少有 1000 个。
  - `languages` 字段是语言代码数组，如 `["zh"]`，少数音色会多种语言（`["en","ja","zh"]`）。
  - `page_size` 最大 100（更大的没试）。工作台里仍然是每页 20 条。
  - 没有办法查「排除某几种语言」：「其他语言」那一组只能不带条件去取，再按归属筛掉前三组的。
  - 分组和归属规则都在 `providers/fish.ts`（`PUBLIC_LANGUAGE_GROUPS`、`publicGroupOf`）：按 中文 → 日语 → 英语 的优先级认音色会的语言，会多种语言的只出现在最靠前的那一组。
- 风格：S2 / S3 系列用 `[方括号]` 写自然语言提示；S1 用 `(圆括号)`。
- 错误体：`{ status, message, reason? }`。

### 工作台里的统一抽象

一个「音色引用」有四种来源：`preset`（仅 MiMo）、`sample`（本地克隆样本）、`design`（设计音色）、`fish-model`（仅 Fish）。

本地音色（`sample` / `design`）在两家引擎上都能用：

- **MiMo**：样本 → 内联 base64 随请求发送；设计音色 → 用保存的文字描述。
- **Fish**：用样本自动创建持久模型并记住 ID。设计音色用的是设计产出的那段试听音频。关联的模型被删除后会自动重建一次。

要新增第三家引擎：在 `web/src/providers/` 下加一个适配器，在 `providers/index.ts` 注册，再在 `core.ts` 的 `ROUTES` 里加白名单。

## 9. 验证状态

**做过的：**

- 通读两家官方文档，并用不带密钥的请求实测了错误体结构、CORS 预检、模型列表外形。
- 2026-12-05 Air1 改版（全局播放器、创作台重排、音色库、素材库、新配色）：类型检查通过；生产构建通过；通读了一遍改动做逻辑自查，并核对了构建产物里用到的样式类都已生成。
- 2026-12-05 第二次调整（默认引擎改 Fish、公开音色库按语言分组、emoji 图标）：类型检查通过；生产构建通过。公开库的 `language` 参数、分页窗口、语言分布是不带 Key 直接请求接口实测的（数据见第 8 节）。三个 PNG 图标是实际渲染出来并逐像素核对过的（透明圆角、底板颜色、图案中间没有多余的黑块）。
- 2026-12-06 交互逻辑修复（创作台状态全局化并加草稿、Take 带参数、快捷键保护、A/B 先回先上屏、地址栏参数一次性、清空加确认、风格预设可取消、单独播放不混进队列、格式按引擎各记、默认引擎没密钥时自动切）：类型检查通过；生产构建通过；新代码通读做了一遍逻辑自查，核对了新用到的样式类都已生成。**这是改动最大的一轮，创作台的页面组件基本重写过**，联调时请把它当成没跑过的新代码对待。
- 2026-12-06 外观改成「墨水 / 纸张」、两处改名（音色库、素材库）：类型检查通过；生产构建通过。用脚本算了两套取值的文字对比度（正文 15:1 上下，最淡的辅助文字 3.5:1 以上，三种状态色 5.5:1 以上，都不低于原来的配色）；核对了构建产物里 55 个用到主题颜色的样式类全部生成，纸纹那段内嵌 SVG 压缩前后逐字一致。**两套外观的实际观感没有在浏览器里看过**，纸纹的浓淡、宋体在各平台的样子都要你打开确认。
- Worker 脚本本地打包（`wrangler deploy --dry-run`）通过。

**没有做过的：**

- 没有在浏览器里实际运行过界面，改版前和改版后都没有（按要求不跑冒烟 / 回归）。分组后的公开音色库、恢复上次音色、emoji 图标在浏览器标签页里的实际观感，2026-12-06 这轮改过的创作台流程（草稿恢复、合成到一半切页再回来、A/B、各种确认弹窗），以及同一天换的「墨水 / 纸张」两套外观，都需要你打开看一眼。
- 没有发起过任何带真实密钥的合成请求。

因此下面这些点属于「按文档实现、尚未实测」，联调时请优先关注：

| 事项 | 现状 | 如果不符 |
|---|---|---|
| 全局播放器在各浏览器里的表现 | 点「生成」后等合成返回才自动播放，属于没有用户手势的程序化播放；Chrome / Firefox 在用户点过页面后允许 | Safari 如果拒绝自动播放，底部播放器会显示「浏览器无法开始播放」，手动点播放即可；要更稳就在 Safari 上不自动播放 |
| 底部播放器和创作台布局 | 宽 ≥ 1280px 时写作区和右侧面板并排、各滚各的；更窄时上下堆叠 | 以实际截图为准调整 `App.tsx` / `Studio.tsx` 里的 `xl:` 断点 |
| Fish `s3-pro-free` 是否被识别为免费模型 | 作为默认模型 | 余额为 0 时若返回 402，说明被回退到了付费模型，改 `providers/presets.ts` 的 `DEFAULT_FISH_MODEL` |
| MiMo `format: mp3` 的实际输出 | 按 `audio/mpeg` 处理 | 下载后检查文件头；不是 MP3 的话在 `providers/mimo.ts` 调整 |
| MiMo 单次合成的长度上限 | 文档未写；超限时按 `finish_reason = length` 报错 | 实测后在创作台调整长文本提示阈值（目前是 1000 字） |
| Fish Opus 输出的容器格式 | 按文件头自动判断（Ogg / WebM） | 浏览器放不了时播放器会报错，界面提示下载后播放 |
| Fish 公开音色的示例音频地址 | 直接播放官方 R2 地址 | 网络不可达时只有「试听」不可用，「用于合成」不受影响 |
| 音色设计的候选 `audio_base64` | 按 WAV 处理 | 文档明确写的是 WAV 字节 |

## 10. 已知限制

- **长文本**：Fish 由服务端自动分段。MiMo 单次上限未知，超限会明确报错而不是给半截音频；暂未做自动分段与合并。
- **流式**：MiMo 在整段音频生成完毕后一次性返回，长文本等待较久，界面显示已等待时间；Fish 边生成边返回，界面显示已接收字节数。暂不支持边生成边播放。
- **PCM** 只能下载，浏览器无法试听。选了 PCM 的那一轨不会自动播放（放了也放不了），列表里标着「需下载后使用」，行尾有下载按钮。
- **导出只有两种**：按原格式下载，以及把非 WAV 的音频导出成单声道 16 位 WAV。没有 MP3 编码器，做不了 WAV → MP3。
- **A/B 对比有前提**：音色必须是克隆或设计出来的（两家都能用），并且两家都配置了密钥；不满足时按钮置灰，悬停能看到原因。两家用同一段风格指令，语速和输出格式按同一档换算；风格指令本身没有换算，MiMo 吃自然语言、Fish 吃方括号提示，同一段文字在两家的效果本来就不完全等价。
- **播放队列只在本次会话里**：刷新页面后队列清空，素材库里的记录仍然在，点一下就能接着播。只有带列表的播放（Takes、素材库）才有上一轨 / 下一轨，试听这类单独播放没有。
- **Takes 只在本次会话里**，最多 100 轨。开着自动保存时音频都在素材库里；关掉的话刷新就没了。
- **访问控制只有单一访问码**，没有多用户账号；所有知道访问码的人共用站主的额度。
- **数据不跨设备**：换浏览器或清除站点数据会丢失，需要用设置页的备份功能迁移。

## 11. 二期候选

流式边生成边播放 · 长文本自动分段与合并 · 本地转码（FLAC / AAC / M4A）· Fish 独有能力（多角色对话、字幕时间轴、语音转写、Audio Infill）· 访客自带 Key · 云端同步 · 更多引擎

## 12. 排错

| 现象 | 原因与处理 |
|---|---|
| 合成中按 Ctrl / ⌘ + Enter 没反应 | 正常：合成中不再发起新的，否则会把正在进行的那一次悄悄取消。等它结束，或者点「取消」 |
| 刷新页面后文案、风格、语速都还在 | 正常：创作台存了草稿（`tsw.studio.draft`）。不想要了点右上角「清空文案」；要彻底重置就删掉这个 localStorage 键 |
| 一打开创作台，引擎不是设置里的默认引擎 | 默认引擎没配密钥而另一家配了，自动切了过去，面板顶部有一条说明。把密钥配上，或者到设置页改默认引擎 |
| 刷新后地址栏里带的音色没了，换回了上次用的音色 | 正常：地址栏里的音色参数是一次性的，用完就清，免得刷新时把后来换的音色改回去 |
| 试听之后「上一轨 / 下一轨」是灰的 | 正常：试听是单独播放，不进任何列表。在 Takes 或素材库里点一条，就能在列表里前后切换 |
| 合成中切到别的页面，回来后「合成中」还在，或者 Takes 已经多了一轨 | 正常：合成就该继续，状态是全局的。离开期间生成的音频不会自动播放，免得打断你在别处听的东西 |
| 升级后一打开就是 Fish，或者「默认引擎」自己变了 | 这次的改动：默认引擎从 MiMo 换成了 Fish，旧设置升级时一律回到新默认值。想用 MiMo，到设置页把默认引擎改回去，或者只在创作台里临时切 |
| 打开创作台提示「请先选择音色」 | Fish 没有内置的默认音色。挑一个音色生成一次，以后这个引擎就会记住它 |
| 公开音色库里「其他语言」很少 | 正常：那一组是不带语言条件取回来再筛的，一页里大约一半属于前三组。多点几次「加载更多其他音色」 |
| 浏览器标签页还是旧图标 | 浏览器缓存。硬刷新（Ctrl+F5），还不行就关掉标签页重开；再不行按第 2 节「换网站图标」把 `?v=` 加一 |
| 打开页面提示「需要访问码」 | Worker 设置了 `ACCESS_CODE`。向站主索取，或在控制台删掉这个 Secret |
| 提示「引擎尚未配置密钥」 | 对应的 `*_API_KEY` 没有配置。本地检查 `.dev.vars`，线上检查控制台的 Secrets |
| Fish 请求 402 | 该模型没有额度。新账户先用免费模型 `s3-pro-free`，或去 Fish 充值 |
| MiMo 请求 421 | 内容被安全策略过滤，调整文本 |
| 429 | 触发限流。MiMo 每模型 100 RPM；Fish 按并发限制 |
| 本地开发 Fish 请求超时，MiMo 正常 | 代理没生效。确认系统代理已开启，或用 `HTTPS_PROXY=... npm run dev` 指定 |
| 界面上某个音色的 Fish 模型报 404 | 模型已在别处删除。工作台会自动重建一次；仍不行就到「音色库 → 我的克隆 → 我的音色 → 编辑」里解除关联 |
| 底部播放器提示「浏览器无法开始播放」 | 多半是浏览器的自动播放策略拦住了合成完成后的自动播放。手动点一次播放即可；看提示括号里的原话确认 |
| 底部播放器提示「这段音频已经找不到了」 | 用上一轨 / 下一轨切到的那条素材库记录，它的音频文件已不在 IndexedDB 里。到素材库删掉这条记录 |
| 重新试听同一个音色，放出来的还是旧声音 | 不应该发生：对象 URL 缓存按「id + Blob」判断，试听结果按音色记住最近一次。如果改过 `audio/player.ts` 的 `sourceOf`，先检查这一处 |
| 页面是墨黑的，想换成纸色的 | 侧边栏左下角（窄屏在顶栏右侧）有两个外观按钮：一滴墨是「墨水」，一张纸是「纸张」。没有选择过时默认墨水 |
| 纸纹看不见，或者觉得太重 | 每块屏幕不一样，纸纹本来就压得很淡。调 `web/src/styles.css` 里两个 `feColorMatrix` 末尾的 `±0.28`（两处一起改）；完全不想要就把 `:root` 里的 `--grain` 也设成 `none` |
| 写作区的字变成了宋体，觉得太细 | 正常：「纸张」「墨水」两套外观下，写作区都用系统里的宋体（Windows 上一般是中易宋体，笔画比较细）。不想要就把 `pages/Studio.tsx` 里写作区 `textarea` 上的 `font-serif` 去掉，或者改 `styles.css` 的 `--font-serif` |
| 分不清哪个是 Fish、哪个是 MiMo | 界面不带颜色，靠形状：实心的小圆点和实心标签是 Fish，空心的圆圈和描边标签是 MiMo |
| 点击「错误条」里的「查看原始响应」 | 能看到引擎返回的原始内容，排查时把它一并贴出来 |
