---
version: 1
slug: "website-index-html"
primary_target: "website/index.html"
related_targets: []
---

# Surface brief: 官网首页（website/）

- Scope: `website/index.html` 静态单页官网；中文；面向陌生 OpenSpec/SDD 开发者，促成获取 Windows 版。
- Mode: Persuade
- Audience: 使用 AI 辅助 OpenSpec/SDD 工作流的单人开发者；Windows 桌面；先判断这是不是为自己做的工具。
- Job: 用一扇可操作的应用窗口证明「舒适阅读 / 专注 / 远程文档 / 翻译」，说清边界，导向站内下载区。
- Proof: 仓库真实规格与产品约束；界面演示使用合成的 OpenSpec 风格文档，页面明确标注。
- Constraints: 无公开下载地址 → 站内下载区 + 占位链接；无真实截图 → HTML 高保真复刻；不虚构评价、案例或基准；视觉世界沿用 DESIGN.md，不新增 token。
- Open decisions: 正式下载 URL 上线前替换（HTML 注释标出锚点）。

## Direction contract

**THESIS:** 首页就是这张阅读桌：一扇可操作的应用窗口先证明舒适阅读、翻译与远程文档，再解释边界；拒绝「标题 + 截图 + 等宽功能卡」，也拒绝以查找为主角的演示。

**OWN-WORLD:** 暖米纸与纸面白，松烟墨字；墨玉只用于可操作与焦点，琥珀只用于注意，朱砂只用于错误；JetBrains Mono + HarmonyOS Sans SC 的工程笔记嗓音；纸面 2px 圆角 + 3px 墨玉顶线，控件 7px，发丝线分层，只有纸面与窗口有阴影。

**STORY:** 访客先看到一扇真正在工作的阅读窗口：宽度切换会改变行宽，原文/译文可切换，远程工作区在目录树里；随后理解专注、远程、翻译三件事都发生在同一张纸上，阅读的舒适由纸面本身承担，并接受产品明确说出的边界；最后点「获取 Windows 版」到站内下载区。

**FIRST VIEWPORT:** 58px 顶栏；居中的产品名（44px 等宽）+ 一句定位 + 一行三件事；墨玉主按钮「下载 Windows 版」与版本/平台元信息居中；下方 1240px 应用窗口（目录树 + 文档头 + 阅读纸面 + 译文进度）在 900px 处被折线裁切。主操作首次可见且可点。

**FORM:** 打开的应用（open-window）；grounded list #2，dealt card 3，page option 2；seed:5e7057033b0beec3。用户 steer：重点不是查找，而是翻译 / 舒适的阅读 / 聚焦阅读 / 远程文档。

**FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"
