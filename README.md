# Mania Replay

本地预览 osu!stable 的原生 osu!mania 回放。浏览器负责解包、判定计算和渲染，页面可作为静态文件托管。

## 本地运行

在装有 Node.js 22.12+ 的环境中，从项目目录运行以下命令。

```powershell
npm.cmd ci
npm.cmd run samples
npm.cmd run dev
```

打开 `http://127.0.0.1:4173/`，在首页展开「工作区样例」，选择 **GHOST [x1.3]**、**13th Dan – Yoru** 或 **Shuu no Hazama [Invisible Rain]**，再点播放。`samples` 会按回放 MD5 验证谱面，并保存在 `.local-samples/`。它可以重复运行，已有正确版本时会直接复用。开发页面会读取 `public/default-skin/` 的默认皮肤和 `tests/Replays/` 或 `tests/` 中的样例回放。

载入回放后直接进入 16:9 舞台。鼠标靠近右边缘会展开设置，也可以点击边缘按钮打开。播放速度支持 0.05× 至 3×，步长 0.05×。「下落速度」显示回放流速换算出的 stable 通配数值，可以拖动滑条或输入 1–40，预览和导出共用该设置。「净画面」或 H 隐藏控制栏，按 H 或点击画面恢复。空格播放或暂停，左右方向键跳转 5 秒。点击「成绩」可随时查看结算，播完也会自动显示结算。在结算页按 R 可切换「回放记录」与「引擎重算」。

HD 和 FI 的渐隐区域随连击增长。含 FL 的回放可在右侧勾选「FL 完整视野」，也可点击 HUD 的 FL 图标，放开视野并保留阴影。含 DT、NC 或 HT 的回放可在同处切回谱面原速，也可点击对应图标。切回原速时，播放栏的倍速会回到 1×，音符在屏幕上的移动也随播放速率变化。导出默认沿用这两个模组选项，可在导出窗口单独调整。[Hidden](https://osu.ppy.sh/wiki/en/Gameplay/Game_modifier/Hidden) · [Fade In](https://osu.ppy.sh/wiki/en/Gameplay/Game_modifier/Fade_In) · [Flashlight](https://osu.ppy.sh/wiki/en/Gameplay/Game_modifier/Flashlight)

## 导入自己的回放

- 选择或拖入 `.osr`。页面用回放内的谱面 MD5 查找公开谱面集，通过浏览器允许跨域访问的镜像尝试获取 `.osz`，验证后缓存于当前浏览器。
- 在线找不到匹配版本时，可以导入录制回放时所用的 `.osz`，或手动填写谱面集 ID。`.osz` 可与 `.osr` 一次拖入，也可先单独导入。
- 皮肤支持 `.osk` 或含 `skin.ini` 的 `.zip`。可以在首页提前导入。开启「记住皮肤」时，浏览器通过 IndexedDB 保存当前皮肤的原始压缩包，下次打开同一站点自动恢复。关闭记忆或恢复默认皮肤会清除保存的压缩包。支持常用 mania 列宽、位置、轨道、受击动画、长押素材、计数贴图和 `@2x` 贴图。

回放、皮肤和本地谱面文件在浏览器里处理。在线查找会向镜像发送谱面的 MD5 或谱面集 ID。

设置中的「音乐音量」和「音效音量」可分别用滑条或输入 0–100 的百分比调节，预览和导出使用同样的音量设置。导出时也可以分别勾选音乐和音效。音符指定文件名时从谱面包播放该文件。常规音效按音符和时间点的采样组、编号及音量解析，优先使用满足编号条件的谱面音效，再回退到当前皮肤和默认皮肤。编号 0 跳过谱面音效。命中时播放对应音符的音效，空按时播放同一轨道下一个待击音符的音效。原生 mania 的长押在头部按下时触发音效。还支持谱面中按时间播放的 `Sample` 音频事件。

DT 和 HT 变速时保持音乐音高。NC 的音乐音高随实际播放速率变化，切回 1× 时恢复原音高，鼓点仍跟着谱面播放。NC 鼓点读取当前皮肤的 `nightcore-*` 音效，缺少的音效使用默认皮肤，受「音效音量」控制。[Nightcore](https://osu.ppy.sh/wiki/en/Gameplay/Game_modifier/Nightcore) · [皮肤音效](https://osu.ppy.sh/wiki/en/Skinning/Sounds#nightcore-mod) · [导出使用的保音高算法](https://researchportal.vub.be/en/publications/an-overlap-add-technique-based-on-waveform-similarity-wsola-for-h/)

## 静态构建与检查

```powershell
npm.cmd test
npm.cmd run build
```

`dist/` 包含使用相对资源路径的静态站点，可作为 GitHub Pages 的构建产物。谱面缓存和样例回放仅供本地开发；默认皮肤与字体随 `public/` 一起发布。通过 `npm.cmd run preview` 可以检查构建版本。

## 当前还原范围

舞台和结算按 1920×1080 的 stable 参考图布置，再统一缩放到当前窗口。开发预览与构建产物统一读取 `public/default-skin/` 的皮肤和 `public/fonts/` 的 Aller 字体。皮肤还提供生命条、Ranking 标题、结算底板、等级、生命曲线底图、Watch Replay 和游标。自定义皮肤缺少某个素材时尝试使用本地默认皮肤，自带动画优先于回退贴图。轨道优先使用 WebGL，并提供 Canvas 2D 回退。

Score V2 和 Mirror 徽标随默认皮肤发布，素材取自 osu! Wiki 的 stable 图标。结算的位置、逻辑分辨率、数字间距及皮肤回退参考了 danser-go，mania 的判定顺序和坐标也对照了工作区里的 lazer Legacy Ranking。danser-go 克隆在 `.local-samples/danser-go/`，仅供阅读。[Score V2 徽标](https://osu.ppy.sh/wiki/en/Gameplay/Game_modifier/ScoreV2) · [Mirror 徽标](https://osu.ppy.sh/wiki/en/Gameplay/Game_modifier/Mirror)

预览 HUD 和默认结算使用按键帧与谱面重算的分数、判定、准确率和连击。切换「回放记录」可查看 `.osr` 文件头的原始成绩。生命值曲线来自 `.osr` 的记录。

播放栏的「导出视频」支持 480p–4K、24–240 FPS、编码预设、截取区间、片尾结算和音乐。视频用硬件 WebCodecs 编码，绘制使用 WebGL。支持文件选择器的浏览器可直接写入磁盘。调试面板（D）显示最近 5 秒的 1% Low 和最长帧，便于比较预览卡顿。

回放滚动支持 stable 的开头反向 SV 和谱面里的瞬间位移。游戏原生键位和 Mirror 可播放，改键数和 Random 暂不可用。当前范围仍是原生 stable 回放，lazer 回放、storyboard 图形和背景视频留待后续实现。

## 判定与计分验证

两份工作区回放均用 MD5 匹配的原谱独立重算。回放头部的计数、连击和总分只用于验收。表中判定顺序为 MAX、300、200、100、50、MISS。

| 回放         | stable 记录与网页重算     | 六项判定                            |
| ------------ | ------------------------- | ----------------------------------- |
| GHOST [x1.3] | 832,891 · 95.91% · 782×   | 2,900 / 1,548 / 274 / 63 / 7 / 59   |
| Yoru         | 900,640 · 97.60% · 1,985× | 11,349 / 5,512 / 643 / 55 / 34 / 47 |

- `src/stable-judgement.js` 按原始帧顺序处理判定，包括按键状态未变化的帧。ScoreV1 将长押头尾误差合成一个判定，按住产生的 100 ms tick 只加入连击。ScoreV2 分别判头和尾，断按清空连击，tick 不进入该模式的连击。
- `src/stable-score.js` 按判定事件顺序计分。ScoreV1 使用基础分、奖励系数和贯穿整局的连击。ScoreV2 的 20 万奖励分按连击的对数加权，MAX 和 300 同为 300 分。80 万准确率分使用 `acc ** (2 + 2 * acc)`，并乘已判定数占比。ScoreV1 的准确率将 MAX 按 300 计，ScoreV2 将其按 305 计。
- GHOST 的 4,851 个物件与 Mania Replay Master 原生运行逐一对齐，发现 12 个判定不同，其中 1 个为长押。按键状态机保留每次判定、断按与 tick。GHOST 的重算轨迹有 217 个 tick 和 1 次通过长押体触发的断连击。
- GHOST 用本机 lazer 2026.1117.0 的 `ReplayPlayer` 和 Classic 模组运行，得到 805,532 分、95.09%、779×。4,665 个普通音符有 55 个判定不同。186 条长押每条产生头、尾判定，所以两者判定计数的分母不同。
- 网页与 Mania Replay Analyzer 的离线引擎对照时，GHOST 的 4,851 个和 Yoru 的 17,640 个计分事件在物件、档位、时间和提交顺序上均一致。ScoreV2 的 combo 奖励权重、公式和最终取整另外与本机 stable 的计分代码核对。

上述验证覆盖本工作区的两个 stable 回放。即时 HUD 按回放时间计算滚动显示，结算使用实际判定累计值。Yoru 的 4.330 秒处，网页显示 5,975 分、98.47%、123×，参考截图显示 5,966 分、98.47%、123×。

每到 100 的倍数连击，星星从轨道两侧喷出。皮肤可以提供 `comboburst-mania.png` 或编号系列，并通过 `ComboBurstStyle` 设置角色出现的一侧。长押和断连击分别读取 `ColourHold` 和 `ColourBreak`。连击、判定、星星和误差条的动画按回放时间取样，拖动后可以重现对应的画面。

## 参考

- [osu! 回放文件格式](<https://osu.ppy.sh/wiki/en/Client/File_formats/osr_(file_format)>)
- [osu! 谱面文件格式](<https://osu.ppy.sh/wiki/en/Client/File_formats/osu_(file_format)>)
- [osu!mania 判定规则](https://osu.ppy.sh/wiki/en/Gameplay/Judgement/osu!mania)
- [osu!mania ScoreV1](https://osu.ppy.sh/wiki/en/Gameplay/Score/ScoreV1/osu!mania)
- [osu! 准确率计算](https://osu.ppy.sh/wiki/en/Gameplay/Accuracy)
- [osu!mania 皮肤规范](https://osu.ppy.sh/wiki/en/Skinning/osu!mania)
- [osu!mania 连击里程碑](https://osu.ppy.sh/wiki/en/Gameplay/Combo_milestone)
- [osu! 皮肤配置](https://osu.ppy.sh/wiki/en/Skinning/skin.ini#mania)
- [Mania Replay Master](https://github.com/Mania-Visualization-Project/Mania-Replay-Master)
- [Mania Replay Analyzer 判定报告](https://github.com/uuUlazis/osumania-replay-analyzer/blob/e09e1ec/judgement-report.md)
- [lazer mania 旧回放测试用例](https://github.com/ppy/osu/blob/master/osu.Game.Rulesets.Mania.Tests/TestSceneLegacyReplayPlayback.cs)
- [danser-go 结算布局](https://github.com/Wieku/danser-go/blob/7cd9032/app/states/components/overlays/play/ranking.go)
- [danser-go 皮肤读取](https://github.com/Wieku/danser-go/blob/7cd9032/app/skin/skin.go)
