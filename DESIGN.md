---
name: OpenSpecMarkdownReader
description: 专注 OpenSpec/SDD 文档审阅的桌面阅读桌：暖纸、墨玉主线与琥珀荧光笔。
colors:
  pine-soot-ink: "#1b1d1f"
  pine-soot-soft: "#4b5054"
  pine-soot-muted: "#7a7e80"
  rice-paper: "#f6f4ee"
  paper-surface: "#fffefb"
  rice-paper-muted: "#efede6"
  rice-paper-raised: "#e8e5dc"
  hairline: "#e0ddd4"
  hairline-strong: "#c9c5b9"
  ink-jade: "#0f766e"
  ink-jade-strong: "#0b5c55"
  ink-jade-soft: "#e2f0ed"
  amber-highlighter: "#a9641b"
  amber-highlighter-soft: "#f9e8cb"
  amber-highlighter-strong: "#efc56b"
  cinnabar: "#a33a30"
  cinnabar-soft: "#f8e4e0"
  on-ink-jade: "#f7f6f2"
typography:
  ui:
    fontFamily: "OSMR JetBrains Mono, OSMR HarmonyOS Sans SC, Segoe UI, Microsoft YaHei UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
  reading:
    fontFamily: "OSMR JetBrains Mono, OSMR HarmonyOS Sans SC, Segoe UI, Microsoft YaHei UI, system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.8
  preview-body:
    fontFamily: "OSMR JetBrains Mono, OSMR HarmonyOS Sans SC, Segoe UI, Microsoft YaHei UI, system-ui, sans-serif"
    fontSize: "15.5px"
    fontWeight: 400
    lineHeight: 1.8
  reading-h1:
    fontFamily: "OSMR JetBrains Mono, OSMR HarmonyOS Sans SC, Segoe UI, Microsoft YaHei UI, system-ui, sans-serif"
    fontSize: "33px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  reading-h2:
    fontFamily: "OSMR JetBrains Mono, OSMR HarmonyOS Sans SC, Segoe UI, Microsoft YaHei UI, system-ui, sans-serif"
    fontSize: "24.65px"
    fontWeight: 600
    lineHeight: 1.3
  reading-h3:
    fontFamily: "OSMR JetBrains Mono, OSMR HarmonyOS Sans SC, Segoe UI, Microsoft YaHei UI, system-ui, sans-serif"
    fontSize: "20.4px"
    fontWeight: 600
    lineHeight: 1.3
  code-block:
    fontFamily: "OSMR JetBrains Mono, OSMR HarmonyOS Sans SC, monospace"
    fontSize: "13.6px"
    fontWeight: 400
    lineHeight: 1.65
  label-caps:
    fontFamily: "OSMR JetBrains Mono, OSMR HarmonyOS Sans SC, Segoe UI, Microsoft YaHei UI, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 650
    letterSpacing: "0.16em"
  document-title:
    fontFamily: "OSMR JetBrains Mono, OSMR HarmonyOS Sans SC, Segoe UI, Microsoft YaHei UI, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 600
rounded:
  mark: "2px"
  sheet: "2px"
  code: "3px"
  small: "5px"
  default: "7px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "22px"
components:
  button:
    backgroundColor: "{colors.paper-surface}"
    textColor: "{colors.pine-soot-ink}"
    rounded: "{rounded.default}"
    height: "32px"
    padding: "0 13px"
    typography: "{typography.ui}"
  button-primary:
    backgroundColor: "{colors.ink-jade}"
    textColor: "{colors.on-ink-jade}"
    rounded: "{rounded.default}"
    height: "32px"
    padding: "0 13px"
  button-primary-hover:
    backgroundColor: "{colors.ink-jade-strong}"
    textColor: "{colors.on-ink-jade}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.pine-soot-soft}"
    rounded: "{rounded.default}"
    height: "32px"
    padding: "0 13px"
  button-danger:
    backgroundColor: "transparent"
    textColor: "{colors.cinnabar}"
    rounded: "{rounded.default}"
    height: "32px"
    padding: "0 13px"
  icon-button:
    size: "28px"
    rounded: "{rounded.small}"
    textColor: "{colors.pine-soot-soft}"
  find-input:
    backgroundColor: "{colors.paper-surface}"
    textColor: "{colors.pine-soot-ink}"
    rounded: "{rounded.default}"
    height: "32px"
    padding: "0 10px"
  reading-sheet:
    backgroundColor: "{colors.paper-surface}"
    rounded: "{rounded.sheet}"
    padding: "44px 58px 64px"
    width: "min(820px, calc(100% - 56px))"
  mode-badge:
    backgroundColor: "{colors.ink-jade-soft}"
    textColor: "{colors.ink-jade-strong}"
    rounded: "{rounded.pill}"
    padding: "3px 9px"
---

# Design System: OpenSpecMarkdownReader

## Overview

**Creative North Star: 「田野笔记的阅读桌」(The Field-Journal Reading Desk)**

OpenSpecMarkdownReader 不是仪表盘，而是一张审阅案头。暖米纸色的底、松烟墨色的字、每张阅读纸面顶部的墨玉主线，以及只用于提示与高亮的琥珀荧光笔，共同构成“在纸上读、在纸上记”的工作感。界面框架退到纸面之后：目录树、工具栏与状态提示用发丝线与低饱和色阶表达层级，不与正文争夺注意力。

系统只有两种“材质”：平铺的界面框架，与轻微抬升的阅读纸面。纸面承担全部长阅读：17px 正文、1.8 行高、默认 820px 行宽上限；只有用户显式选择「较宽」或「全宽」时才放宽到 1120px 或占满内容区。YAML 源码沿用同一张纸面，固定全宽，不引入第二套阅读容器。

已确认的视觉拒绝（来自 `openspec/specs/visual-style/spec.md`）：大面积纯白/纯黑/高饱和填充；用于普通文本、列表项与静态元素的装饰性阴影；标题彩色底纹；大面积强调色装饰；会造成闪烁或阅读中断的瞬态反馈；系统开启“减少动态效果”后仍明显的动画。

**Key Characteristics:**

- 阅读纸面是唯一的强视觉焦点；界面框架低饱和、低干扰。
- 墨玉只表示交互与选中；琥珀只表示编辑、未保存、查找与提示；朱砂只表示错误与危险。
- 纸面轻抬（柔和双层阴影 + 3px 墨玉顶线），界面框架平铺（1px 发丝线 + 色阶）。
- 圆角克制：纸面 2px、控件 7px、胶囊 999px。
- 动效短促（90–120ms），减少动态效果下近乎瞬时。
- 中英文混排由内嵌的 OSMR 字体保证离线一致。

## Colors

调色板是一张暖纸与两笔克制的高亮：中性色承担全部结构，墨玉承担交互，琥珀承担提示，朱砂只在错误时出现。

### Primary — 墨玉 Ink Jade

- **墨玉 Ink Jade** (#0f766e；深色主题 #4fb3a8)：主按钮、链接、键盘焦点、阅读纸面顶部主线、选中行与查找输入聚焦。墨玉是界面里唯一“可操作”的色相。
- **墨玉深 Ink Jade Strong** (#0b5c55；深色主题 #6bc8bd)：选中行文字、链接与 accent 文字 hover、墨玉浅底上的文字。
- **墨玉浅 Ink Jade Soft** (#e2f0ed；深色主题 #1c2f2d)：选中行背景、只读徽标背景、扫描状态、编辑器活动行。

**The Jade Means “Act Here” Rule.** 墨玉只出现在可交互、已选中或键盘焦点上；不得用于大面积背景、标题装饰或纯装饰图形。

### Notice — 琥珀荧光 Amber Highlighter

- **琥珀荧光 Amber Highlighter** (#a9641b；深色主题 #e0a963)：编辑中/未保存徽标、查找高亮、警告与文件扫描提示。
- **琥珀浅 Amber Soft** (#f9e8cb；深色主题 #3a2f1e)：提示条与徽标背景、查找高亮底色。
- **琥珀强 Amber Strong** (#efc56b；深色主题 #8a6427)：当前查找命中的实色标记。

**The Amber Means “Pay Attention” Rule.** 琥珀是荧光笔，不是品牌色：只标记“正在编辑、未保存、命中、需注意”，并始终配合文字或图标，不只靠颜色传达。

### Danger — 朱砂 Cinnabar

- **朱砂 Cinnabar** (#a33a30；深色主题 #e08278)：错误条、危险操作按钮、冲突提示。
- **朱砂浅 Cinnabar Soft** (#f8e4e0；深色主题 #3a2321)：错误背景。

### Neutral — 纸与墨

- **米纸 Rice Paper** (#f6f4ee；深色主题 #17191a)：应用画布与顶栏。
- **纸面 Paper Surface** (#fffefb；深色主题 #1f2224)：阅读纸面、弹窗、字体浮层与分段选中项。
- **米纸凹层 Rice Paper Muted** (#efede6；深色主题 #24282a)：侧栏、编辑器行号槽、代码块、标签 hover。
- **米纸凸层 Rice Paper Raised** (#e8e5dc；深色主题 #2c3133)：目录树行 hover、toast 与菜单表面。
- **松烟墨 Pine Soot Ink** (#1b1d1f；深色主题 #e9e6de)：正文与主要界面文字。
- **松烟墨柔 Pine Soot Soft** (#4b5054；深色主题 #b8b6ae)：次级文字、图标。
- **松烟墨弱 Pine Soot Muted** (#7a7e80；深色主题 #8e8c85)：辅助文字、路径、元数据。
- **发丝线 Hairline** (#e0ddd4；深色主题 #33383a) 与 **发丝线强 Hairline Strong** (#c9c5b9；深色主题 #4a5052)：边框、分隔线、控件描边。
- **书页反白 On Ink Jade** (#f7f6f2)：墨玉底上的文字。

**The Theme-Only-Overrides-Tokens Rule.** 主题块（`prefers-color-scheme` 与手动 `:root[data-theme="light"|"dark"]`）只允许覆盖 `--ink*`、`--paper*`、`--surface*`、`--line*`、`--jade*`、`--amber*`、`--danger*` 以及 `--shadow`、`--shadow-control` 这些 token；组件规则不得在主题块中重写。语义角色（`--role-primary`、`--role-notice`、`--role-danger`）与色相的对应关系跨主题固定，手动主题块的色值必须与对应基础主题一致。

## Typography

**Reading / UI / Label-Mono Fonts:** 阅读与界面默认使用内嵌的 **OSMR JetBrains Mono**（拉丁）+ **OSMR HarmonyOS Sans SC**（中文），回退到 Segoe UI / Microsoft YaHei / system-ui；设置面板与恢复控件固定使用 `--font-ui-safe`（Segoe UI / Microsoft YaHei UI），避免用户选择的字体影响可读性。代码块与行内代码始终等宽（OSMR JetBrains Mono；用户选择的拉丁字体不是等宽时同样回退）。

**The Mono Is the Reading Voice Rule.** 等宽拉丁是阅读正面的既定声音，不是历史遗留：默认拉丁字体固定为 JetBrains Mono，与「田野笔记」的工程笔记气质一致。除非先产出可对比试样并更新本节，不要把正文改为比例书卷体，也不要在注释里留下与实现相反的书卷体描述。

### Hierarchy

- **Reading Body**（400，17px，行高 1.8，默认行宽 ≤820px）：Markdown 正文。文字是纸面上唯一的主角；段间距 1.05em，列表缩进 1.5em。
- **Preview Body**（400，15.5px，行高 1.8）：编辑分栏中的 Markdown 预览；沿用阅读字体，比分栏编辑器（13.5px）略大、比整页正文（17px）略小。
- **Reading H1**（600，1.95em ≈33px，行高 1.3，底部 1px 发丝线）：文档内一级标题；不加彩色底纹。
- **Reading H2 / H3 / H4**（600，1.45em / 1.2em / 1.05em，行高 1.3）：层级递减，标题上间距 1.7em、下间距 0.55em。
- **Document Title**（600，19px）：阅读纸面上方的文件名；路径为 11px 等宽弱化文字。
- **UI Body**（400，14px）：应用根字号；控件标签 13px，元数据 12px。
- **Micro Label**（650，11px，字距 0.14–0.16em，全大写）：侧栏标题、面板标签。
- **Code**（400，块级 0.8em ≈13.6px / 行高 1.65；行内 0.84em）：等宽、字号略小于正文；块级代码左侧有 3px 发丝线强装饰条。
- **Table**（0.92em；表头 0.82em / 650 / 0.04em 字距）：表头用界面字体，单元格用阅读字体。

字体设置只允许切换字体族，不提供字号、字重或行距——排版层级是系统契约，不是用户变量；明暗由独立的「外观模式」控制。

## Layout

- **Shell**：`flex` 纵向；顶栏内边距 10px 16px（`px-4 py-2.5`），底部 1px 发丝线；主体为固定侧栏 + 流式内容区。
- **Sidebar**：默认 300px（≤980px 为 250px，≤760px 为 210px）；目录树行高 28px，首级缩进 10px、每级再增 16px；树滚动区左右内边距 8px、上 2px、下 16px。
- **Reading Sheet**：默认行宽 `min(820px, calc(100% - 56px))`；「较宽」`min(1120px, calc(100% - 56px))`；「全宽」`calc(100% - 56px)`。阅读纸面容器（含顶部书签）水平居中、上下外边距 16px，正文卡片内边距 44px 58px 64px；YAML 纸面固定 `calc(100% - 56px)`、上下外边距 22px、源码内边距 22px 14px 26px 0。≤980px 时 Markdown 与 YAML 纸面宽均为 `calc(100% - 36px)`，Markdown 纸面上外边距 12px、卡片内边距 34px 34px 48px。
- **Document Header**：内边距 12px 24px（`px-6 py-3`），底部 1px 发丝线；标题、模式徽标与未保存/已保存状态同排，路径在下方；操作区靠右并可换行，≤760px 改为纵向排列。
- **Short Window**：高度 ≤600px 时仅收紧纵向留白：YAML 纸面上下外边距 10px、编辑预览内边距 18px 24px 28px（Markdown 纸面位于阅读容器内，不受旧直系选择器影响）；不压缩顶栏、文档头、查找条或 Markdown 纸面。
- **Editing Split**：`1fr 1fr` 两栏，间距 18px，外边距 18px 22px 22px；≤980px 改为上下两行。
- **Modals**：默认 460px；设置 760px 与工作区选择器 560px 采用稳定高度 `min(520px, 100dvh - 96px)`；设置分类栏 148px。
- **Density**：控件高 28–32px，树行 28px，按钮默认内边距 0 12px；节奏单位为 4 / 8 / 12 / 16 / 22px。
- **Breakpoints**：980px（侧栏收窄、编辑器改为单列、纸面缩进）与 760px（顶栏换行、文档头纵排、侧栏 210px）；高度 600px 为短窗。

## Elevation & Depth

界面是“轻抬的纸面”：阅读纸面、编辑/预览面板、弹窗、弹出层与 toast 获得层级阴影；控件层只保留 1px 控件阴影（`shadow-xs`，用于 outline 按钮、输入类控件、查找条与分段选中项）；目录树、列表与普通文字保持平面，用 1px 发丝线与相邻色阶（米纸 / 凹层 / 凸层）表达层级。

**Shadow Vocabulary**

- `control` — `0 1px 2px rgba(27, 29, 31, 0.05)`（深色主题 `0 1px 2px rgba(0, 0, 0, 0.35)`）：outline 按钮、输入框/多行文本/选择触发器、查找条、分段控件选中项。
- `ambient` — `0 1px 2px rgba(27, 29, 31, 0.05), 0 10px 28px rgba(27, 29, 31, 0.07)`：阅读纸面、编辑/预览面板、字体浮层、菜单。深色主题为 `0 1px 2px rgba(0, 0, 0, 0.4), 0 10px 28px rgba(0, 0, 0, 0.35)`。
- `modal` — `0 24px 60px rgba(0, 0, 0, 0.28)`：模态弹窗。
- Toast 沿用 Sonner 默认浮层阴影 `0 4px 12px rgba(0, 0, 0, 0.1)`。
- 弹窗遮罩为 45% 墨色（`rgba(16, 18, 19, 0.45)`）+ 2px 背景模糊。

**The Paper Lifts, Chrome Doesn't Rule.** 阴影只回答层级抬升：纸面、面板、弹窗、弹出层与 toast 可带层级阴影，控件层仅允许 `shadow-xs`；绝不给普通文本、树行、列表项或非 outline 按钮添加装饰性阴影。

## Shapes

- **阅读纸面**：2px 圆角（近乎直角书页），1px 发丝线边框，顶部 3px 墨玉主线；YAML 与编辑/预览面板沿用同一造型。
- **控件**：默认 7px 圆角（按钮、输入框、选择器、菜单、toast）；树行、设置导航项与菜单条目 5px；弹窗、代码块、行内代码与 Kbd 3px；品牌标记 2px。
- **胶囊**：999px 用于徽标、计数、分段控件与书签标签、滚动条滑块。
- **选中与焦点**：树行与设置标签用 inset 2px 墨玉竖条；键盘焦点用 2px 墨玉描边、偏移 2px，输入与按钮控件聚焦为墨玉描边 + 2px 50% 墨玉光环。
- 边框统一 1px；不使用粗描边或双线装饰。

## Components

**Buttons.** 安静的工具按钮：默认 32px 高、0 12px 内边距、7px 圆角、13px/500 文字、图标 16px；focus-visible 为墨玉描边 + 2px 50% 墨玉光环，禁用态 50% 透明、默认箭头光标。主按钮为墨玉底 + 反白文字，hover 为 90% 墨玉；`destructive` 为实心朱砂底 + 反白文字，hover 为 90% 朱砂；`outline` 为画布米纸底（`bg-background`）、1px 发丝线强描边、`shadow-xs`，hover 切为墨玉浅底 + 墨玉深文字；`secondary` 为凹层底，hover 80% 不透明度；`ghost` 无底无描边，hover 切为墨玉浅底 + 墨玉深文字；`link` 为墨玉下划线文字。尺寸变体：`xs` 24px 高 / 8px 内边距 / 11px 字号，`sm` 28px / 10px，`lg` 36px / 16px；图标按钮 28×28（`size="icon"`）或 24×24（`icon-xs`），均为 7px 圆角。快捷键提示 Kbd 为 20px 高、3px 圆角、凹层底 + 发丝线强描边、11px 界面字体。

**Chips & Badges.** 徽标为全圆角（999px）胶囊、12px/600 字重，默认内边距 8px 2px（`xs` 为 6px 1px），默认尺寸带 0.025em 字距；`primary`/`primary-outline` 用于只读（墨玉浅底 + 墨玉深文字，outline 带 20% 墨玉描边），`notice`/`notice-outline` 用于编辑中与未保存（琥珀浅底 + 琥珀文字，outline 带 30% 琥珀描边），`warning` 同为琥珀浅底/文字，`destructive` 为实心朱砂底；带 `dot` 时显示 6px 当前色圆点。状态永远同时有文字，不单靠颜色。

**Inputs.** 输入框统一为 32px 高、7px 圆角、1px 发丝线强描边、透明底、`shadow-xs`、8px 4px 内边距、13px 字号；多行文本最小 64px 高、8px 6px 内边距。聚焦时墨玉描边 + 2px 50% 墨玉光环，禁用 50% 透明；无效态朱砂描边 + 20% 朱砂光环。字体选择器是整行 `outline` 按钮触发器（最小 32px 高、6px 10px 内边距、常规字重），hover 仅回到画布底色并保持正文文字色，内部可带「内置」「不含中文」小徽标。查找输入沿用同一输入框（宽 300px 上限）。编辑器为 13.5px 等宽、1.65 行高，活动行用 45% 墨玉浅底。

**Reading Sheet (signature).** 纸面承载全部阅读：17px/1.8 正文；链接为墨玉下划线（1px，偏移 2px），hover 加粗到 2px 且转为墨玉深；引用块左侧 3px 琥珀条 + 55% 琥珀浅底；代码块凹层底 + 发丝线边框 + 3px 发丝线强左边；行内代码凹层底 + 1px 发丝线边框 + 3px 圆角；表格 1px 发丝线合并边框，表头凹层底、界面字体 650 字重，偶数行 45% 凹层底；图片 1px 边框、3px 圆角。查找命中用琥珀浅底 + 45% 琥珀内阴影，当前命中用琥珀强实底 + 55% 琥珀外环。

**Segmented Control.** 阅读宽度（舒适/较宽/全宽）、翻译视图（原文/译文）与外观模式（跟随系统/浅色/深色）共用同一分段语言：999px 胶囊容器、凹层底、1px 发丝线、2px 内边距；选项为全圆角、10px 2px 内边距、12px/常规字重；选中态以纸面底色 + 正文色 + `shadow-xs` 区分，未选中与 hover 保持透明底；语义为 Radix 单选 ToggleGroup 的 `role="radio"` + `aria-checked`（不是 `aria-pressed`）。

**Tabs (settings).** 148px 左侧竖排 tablist；行高 32px、5px 圆角、10px 水平内边距、13px 文字；未选中弱化文字、hover 凸层底；选中态为墨玉浅底 + 墨玉深文字 + inset 2px 墨玉竖条 + 600 字重；就绪标识是 6px 墨玉圆点，必须同时提供 aria-label 文案。

**Tree.** 目录树行 28px 高、5px 圆角、13px；目录名 600 字重，文件用柔色；hover 凸层底；当前行墨玉浅底 + 墨玉深文字 + inset 2px 墨玉竖条；字形列 14px、11px 等宽弱化。

**Dialogs, Toast & Menus.** 模态遮罩 45% 墨色 + 2px 模糊；弹窗纸面底、3px 圆角、顶部 3px 墨玉主线、modal 阴影、内边距 24px 26px 22px，默认 460px（设置 760px、工作区选择器 560px）。Toast 固定在顶部居中（距顶 14px、间距 8px、最大宽 320px），凸层底、1px 发丝线强描边、7px 圆角、过渡 120ms，采用 Sonner 默认 16px 内边距与 13px 字号；危险 toast 用 55% 朱砂描边 + 朱砂文字。菜单使用凸层底、7px 圆角、ambient 阴影、4px 内边距，条目 5px 圆角、6px 10px 内边距、12.5px，hover 凹层底；字体浮层（Popover/Command）使用纸面底与同一圆角/阴影，过渡短促淡入并缩放。

**Empty States.** 内容区居中：40px 凹层图标容器（`EmptyMedia variant="icon"`，3px 圆角，内部 24px 线性图标；普通空态图标为墨玉色，错误态为朱砂色）、19px 界面字体 500 字重标题、13px/1.65 弱化说明（最大 384px）、可选主按钮；加载与扫描使用 16px Spinner，`animate-spin` 旋转，减少动态效果下近乎静止。

**Appearance Mode Control.** 设置面板「外观」分组的「外观模式」使用上述分段控件：跟随系统 / 浅色 / 深色，默认跟随系统；选择立即生效，浅色/深色在根元素写入 `data-theme`，跟随系统移除该属性交由系统偏好决定，并与中英文字体设置一并保存在 `osmr.appearance.v1`。

**Reading View Bookmarks.** Markdown 只读态在阅读纸面上方左侧提供与纸面左缘对齐的胶囊式 Tabs（「原文 / AI提问」）：36px 高、最小宽 72px、16px 水平内边距、12px 文字、常规字重；默认弱化文字，hover 仅加深文字；选中态只用略深于纸面的中性底（米纸凹层）与正文色，不使用墨玉强调色、重阴影或大字号，列表下间距 16px（≤980px 12px）。YAML 与编辑模式不出现该标签。

**Document AI Chat View.** 与原文互斥、共用同一阅读纸面与 44px 58px 64px 内边距；上部为可滚动问答记录（消息纵向间距 16px，角色标签「你」「AI」为 600 字重弱化文字，问题按纯文本换行，回答经 Markdown 渲染并沿用原文排版与阅读字体），下部为固定输入区：顶部 1px 分隔线、上外边距 16px、上内边距 12px，可选「本轮重点」选中段提示条（左侧 2px 琥珀条 + 55% 琥珀浅底），多行输入框最小 64px，右侧为「发送」主按钮（进行中显示「回答中…」并禁用；失败时左侧出现「重试」按钮），底部常驻 12.5px 弱化外发提示「提问会将当前文档内容发送给所选模型服务商。」。进行中在记录尾部显示带 Spinner 的「正在回答…」，超长裁剪在回答下标注「文档较长，仅引用部分内容」（左侧 2px 琥珀条 + 琥珀文字）。

## Do's and Don'ts

### Do:

- **Do** 让阅读纸面成为唯一强焦点：17px/1.8 正文、默认 820px 行宽、44/58/64px 内边距。
- **Do** 用墨玉表达可操作与选中：`#0f766e` / `#0b5c55` / `#e2f0ed`；焦点轮廓 2px、偏移 2px。
- **Do** 用琥珀表达注意：`#a9641b` / `#f9e8cb` / `#efc56b`，并始终配合文字或图标。
- **Do** 用 1px 发丝线与米纸三阶（`#f6f4ee` / `#efede6` / `#e8e5dc`）分层界面框架。
- **Do** 只让纸面、面板、弹窗、浮层与 toast 使用层级阴影，控件层仅用 `shadow-xs`。
- **Do** 保持纸面 2px 圆角 + 3px 墨玉顶线，控件默认 7px 圆角。
- **Do** 让动效短促（90–120ms），并在 `prefers-reduced-motion` 下近乎瞬时。
- **Do** 在窄窗（≤980px）让纸面收缩到 `calc(100% - 36px)`，保留内边距，不横向溢出。

### Don't:

- **Don't** 使用大面积纯白、纯黑或高饱和填充；纸面与画布必须保持低刺激中性层次。
- **Don't** 给普通文本、列表项、树行或非 outline 按钮添加装饰性阴影；`shadow-xs` 仅限控件层的 1px 控件阴影。
- **Don't** 给标题加彩色底纹或把强调色用于大面积装饰。
- **Don't** 为 YAML 另建第二套阅读容器；它必须沿用 Markdown 的纸面语言。
- **Don't** 用墨玉表示警告、用琥珀或朱砂表示主操作；三组语义角色不得互换。
- **Don't** 让界面框架（顶栏、侧栏、工具栏）与正文争夺注意力。
- **Don't** 默认让正文无限拉伸；只有显式选择「全宽」才占满内容区。
- **Don't** 只靠颜色传达状态；必须同时提供文字、图标或形状线索。
- **Don't** 把阅读正文的默认拉丁字体改成比例书卷体；等宽 JetBrains Mono 是既定声音，不是待修的漂移。
