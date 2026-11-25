# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

浏览器端 osu!stable osu!mania 回放播放器。浏览器负责解包 `.osr`、按 stable 规则重算判定与分数、渲染舞台，并可用硬件 WebCodecs 导出视频。构建产物是纯静态站点（`dist/`，相对路径，可作 GitHub Pages）。UI 文案与错误信息均为简体中文，新增文案保持一致。

## 常用命令

需要 Node.js 22.12+。README 在 Windows 上统一用 `npm.cmd`。

```powershell
npm.cmd ci              # 安装依赖
npm.cmd run samples     # 下载并 MD5 校验两份样例 .osz 到 .local-samples/（可重复运行，已有正确版本时复用）
npm.cmd run dev         # 开发服务器 http://127.0.0.1:4173/（strictPort）
npm.cmd test            # node --test checks/*.test.mjs
npm.cmd run build       # 构建静态站点到 dist/（es2015 目标、相对资源路径）
npm.cmd run preview     # 预览构建产物
npm.cmd run format      # prettier 全部源文件
```

单个测试：`node --test --test-name-pattern "GHOST" checks/replay.test.mjs`。判定类测试依赖 `.local-samples/*.osz`（先跑 `samples`），文件缺失时跳过。

## 架构

加载数据流（[src/main.js](src/main.js) 的 `selectReplay → findMap → installModel`）：

```
.osr（readReplay + LZMA worker 解压 → parseFrames）──┐
.osz（unzip + MD5 匹配，或在线按 hash 查 setId 下载）─┴→ simulate() → 事件流 → ReplayRenderer.render(time, state)
```

- **核心管线与 DOM 分离**：`format.js`（.osr 二进制解析）、`beatmap.js`（.osz/.osu 解析 + `makeScrollMap` 滚动映射）、`stable-judgement.js`、`stable-score.js`、`replay-effects.js` 均无 DOM 依赖，可直接在 Node 运行——`checks/` 测试因此能重算整局。新增纯逻辑应保持这条边界。
- **判定引擎**（`stable-judgement.js`）：逐帧按键状态机复刻 stable mania（改编自 Mania Replay Analyzer），包含按键未变化的帧、长押 100 ms tick、断按、ScoreV2 长押选择。`judgement.js` 的 `simulate()` 把音符+帧转成判定事件流，其 `at(time)` 用 `upperBound` 二分采样任意时刻状态——拖动进度条与播放得到完全相同的结果。判定/计分公式刻意复刻 stable 的怪癖（`fround` 语义、ScoreV1 bonus 重填、`roundToEven`、ScoreV2 对数权重），改动会破坏 `checks/` 中与 stable 记录比对的自验 fixture，不要随意"修正"。
- **渲染**（`renderer.js`）：固定逻辑分辨率 480 高（`WIDTH=(480*16)/9`），舞台按 1920×1080 stable 参考图布置后统一缩放。`ReplayRenderer` 每帧只调一次 `render(time, state)`，所有动画按回放时间取样。绘制后端共享同一套 `draw(image, x, y, w, h, opacity, additive, flip, transform)` API：WebGL（`graphics.js` 的 WebGLSurface）→ Canvas 2D 回退（CanvasSurface）；`sprite-batch.js` 是 WebGL 的批量基类。预览与导出统一使用 WebGL。
- **回放时钟**（`clock.js`）：优先用 `<audio>` 元素时钟保证音画同步，音频不可用时回退 `performance.now` 单调时钟。
- **皮肤**（`skin.js` + `skin-display.js`）：解析 skin.ini 与素材，缺失素材回退内置皮肤；`skin-display.js` 负责 DOM 上的皮肤数字/徽章渲染。
- **视频导出**（`video-export.js`）：离屏 canvas 逐帧重放渲染 + mediabunny 硬件 WebCodecs 编码，MP4/WebM，可含音频与片尾结算。
- **本地样例仅限 dev**：`vite.config.js` 的 `localSamples` 插件在 dev 服务器提供 `/__local/*`（`tests/` 里的 .osr、`.local-samples/` 里的 .osz）。`main.js` 以 `import.meta.env.DEV` 判断是否加载样例，构建产物不含这些内容。默认皮肤与 Aller 字体位于 `public/default-skin/`、`public/fonts/`，dev 与构建产物共用。

## 关键约定

- **模组是位标志**：`mods & (1 << bit)`（位序见 `format.js` 的 `MODS`/`SCORE_V2`），贯穿解析、判定、计分、渲染。改动位序即破坏回放兼容。
- **回放时间是唯一时间基准**：判定、连击、血量、动画全部由回放时间导出；血量在 `.osr` life 采样点之间线性插值。
- **ES2015 运行时目标**：避免依赖新语法/新 API；代码中已有专为 ES2015 拆分的 64 位读取、手写的 Promise.any 语义。
- **文件大小上限**（在 `load.js`/`main.js`）：谱面包 256 MiB、皮肤压缩包 128 MiB、解压后帧数据 64 MiB。
- **参考材料只读**：`.local-samples/`（danser-go 克隆、lazer SDK、Mania Replay Master 等）与 `references/osu-src/` 是判定/布局对照用参考，不要改动。

## 验证

`checks/replay.test.mjs` 用两份工作区回放（`tests/*.osr`：GHOST 无 mod、Yoru ScoreV2）对照 stable 记录的分数、连击、准确率与六项判定（顺序 MAX, 300, 200, 100, 50, MISS）。改动解析、判定或计分后跑全量 `npm.cmd test`；README 的「判定与计分验证」表记录了对照来源（stable、lazer、Mania Replay Master、Analyzer）。浏览器行为用 `npm.cmd run dev` 加载样例回放人工验证。
