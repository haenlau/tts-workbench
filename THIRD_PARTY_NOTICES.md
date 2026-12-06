# 第三方素材声明

## Microsoft Fluent Emoji：🎧 耳机

- **用途**：Air1 的网站 logo 和浏览器图标。`web/public/favicon.svg`，以及由它渲染出来的 `favicon-32.png`、`icon-192.png`、`apple-touch-icon.png`。
- **来源**：<https://github.com/microsoft/fluentui-emoji>，文件 `assets/Headphone/Color/headphone_color.svg`。
- **改动**：在原图外面包了一层 `<svg>`，垫了一块深色圆角底板，并把图案缩小居中；耳机本身的路径没有改。
- **许可**：MIT，全文如下。

```
MIT License

Copyright (c) Microsoft Corporation.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Liquid Glass UI

- **用途**：Air1 的 WebGL2 液态玻璃组件与渲染引擎，位于 `web/src/components/liquid-glass/`。
- **来源**：<https://github.com/bilalgursen/liquid-glass>（<https://liquidglass.onemorethink.dev/>），通过官方 registry (`liquid-glass.json`) 原样复制。
- **改动**：无。引擎与组件源码均原样保留，仅通过 props、className 与外层布局定制。
- **许可**：MIT，全文如下（同时保存在 `web/src/components/liquid-glass/LICENSE`）。

```
MIT License

Copyright (c) 2026 Bilal Abdullah Gürşen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
