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
- **墨玉深 Ink Jade Strong** (#0b5c55；深色主题 #6bc8bd)：主按钮 hover/active、选中行文字、链接 hover。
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
- **纸面 Paper Surface** (#fffefb；深色主题 #1f2224)：阅读纸面、按钮、输入框、弹窗。
- **米纸凹层 Rice Paper Muted** (#efede6；深色主题 #24282a)：侧栏、编辑器行号槽、代码块、标签 hover。
- **米纸凸层 Rice Paper Raised** (#e8e5dc；深色主题 #2c3133)：目录树行 hover、toast 与菜单表面。
- **松烟墨 Pine Soot Ink** (#1b1d1f；深色主题 #e9e6de)：正文与主要界面文字。
- **松烟墨柔 Pine Soot Soft** (#4b5054；深色主题 #b8b6ae)：次级文字、图标。
- **松烟墨弱 Pine Soot Muted** (#7a7e80；深色主题 #8e8c85)：辅助文字、路径、元数据。
- **发丝线 Hairline** (#e0ddd4；深色主题 #33383a) 与 **发丝线强 Hairline Strong** (#c9c5b9；深色主题 #4a5052)：边框、分隔线、控件描边。
- **书页反白 On Ink Jade** (#f7f6f2)：墨玉底上的文字。

**The Theme-Only-Overrides-Tokens Rule.** 主题块只允许覆盖 `--ink*`、`--paper*`、`--surface*`、`--line*`、`--jade*`、`--amber*`、`--danger*` 这些 token；组件规则不得在主题块中重写。语义角色（`--role-primary`、`--role-notice`、`--role-danger`）与色相的对应关系跨主题固定。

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

字体设置只允许切换字体族，不提供字号、字重、行距或主题设置——排版层级是系统契约，不是用户变量。

## Layout

- **Shell**：`flex` 纵向；顶栏内边距 10px 18px，底部 1px 发丝线；主体为固定侧栏 + 流式内容区。
- **Sidebar**：默认 300px（≤980px 为 250px，≤760px 为 210px）；目录树行高 28px，每级缩进 16px；树滚动区内边距 2px 8px 16px。
- **Reading Sheet**：默认行宽 `min(820px, calc(100% - 56px))`；「较宽」`min(1120px, calc(100% - 56px))`；「全宽」`calc(100% - 56px)`。纸面上下外边距 22px、水平居中，内边距 44px 58px 64px；YAML 纸面固定 `calc(100% - 56px)`。≤980px 时纸面宽 `calc(100% - 36px)`、内边距 34px 34px 48px。
- **Document Header**：内边距 14px 26px 12px；标题、模式徽标与未保存/已保存状态同排，路径在下方；操作区靠右并可换行，≤760px 改为纵向排列。
- **Short Window**：高度 ≤600px 时压缩顶栏、文档头、查找条与纸面的纵向留白，优先保住正文行数；最小窗口 720×480 下正文视口不再只剩约 6 行。
- **Editing Split**：`1fr 1fr` 两栏，间距 18px，外边距 18px 22px 22px；≤980px 改为上下两行。
- **Modals**：默认 460px；设置 760px，固定高度 `min(520px, 100dvh - 96px)`；工作区选择器 560px；设置分类栏 148px。
- **Density**：控件高 28–32px，树行 28px，按钮内边距 0 13px；节奏单位为 4 / 8 / 12 / 16 / 22px。
- **Breakpoints**：980px（侧栏收窄、编辑器改为单列、纸面缩进）与 760px（顶栏换行、文档头纵排、侧栏 210px）。

## Elevation & Depth

界面是“轻抬的纸面”：只有阅读纸面、编辑/预览面板、弹窗、弹出层与 toast 获得阴影；目录树、按钮、列表和文字一律平面，用 1px 发丝线与相邻色阶（米纸 / 凹层 / 凸层）表达层级。

**Shadow Vocabulary**

- `ambient` — `0 1px 2px rgba(27, 29, 31, 0.05), 0 10px 28px rgba(27, 29, 31, 0.07)`：阅读纸面、编辑/预览面板、字体浮层、toast、菜单。深色主题为 `0 1px 2px rgba(0, 0, 0, 0.4), 0 10px 28px rgba(0, 0, 0, 0.35)`。
- `modal` — `0 24px 60px rgba(0, 0, 0, 0.28)`：模态弹窗。
- 弹窗遮罩为 45% 墨色（`rgba(16, 18, 19, 0.45)`）+ 2px 背景模糊。

**The Paper Lifts, Chrome Doesn't Rule.** 阴影只回答“这张纸浮在桌面上”；界面框架的层级用线与色阶回答，绝不给按钮、树行、列表项或文字加阴影。

## Shapes

- **阅读纸面**：2px 圆角（近乎直角书页），1px 发丝线边框，顶部 3px 墨玉主线；YAML 与编辑/预览面板沿用同一造型。
- **控件**：默认 7px 圆角（按钮、输入框、选择器、提示条）；图标按钮 5px；弹窗 3px；代码块与行内代码 3px；品牌标记 2px。
- **胶囊**：999px 用于徽标、计数、分段控件、滚动条滑块。
- **选中与焦点**：树行与设置标签用 inset 2px 墨玉竖条；键盘焦点用 2px 墨玉描边、偏移 2px；查找输入聚焦用墨玉边框 + 20% 墨玉光环。
- 边框统一 1px；不使用粗描边或双线装饰。

## Components

**Buttons.** 安静的工具按钮：32px 高、0 13px 内边距、7px 圆角、1px 发丝线强描边、纸面底、13px/500 文字。hover 变为凹层底 + 弱文字描边；primary 用墨玉底与反白文字，hover 用墨玉深；danger 透明底 + 朱砂文字/描边，hover 用朱砂浅底；ghost 无描边，hover 才出现凹层底。禁用态 0.45 透明度、普通箭头光标。图标按钮 28×28、5px 圆角，禁用 0.35。快捷键提示是 10px 等宽胶囊。

**Chips & Badges.** 只读徽标是墨玉浅底 + 墨玉深文字 + 6px 圆点，11px/650/0.08em 字距；编辑中徽标用琥珀浅底 + 琥珀文字；未保存与已保存徽标为 3px 8px 内边距胶囊。状态永远同时有文字，不单靠颜色。

**Inputs.** 查找输入 32px 高、7px 圆角，聚焦时墨玉描边 + 2px 20% 光环；设置与远程连接字段用 7px 9px 内边距、13px 字号，聚焦时发丝线强描边 + 墨玉浅光环；字体选择器是整行 9px 12px 触发器，hover 仅把描边变墨玉。编辑器为 13.5px 等宽、1.65 行高，活动行用 45% 墨玉浅底。

**Reading Sheet (signature).** 纸面承载全部阅读：17px/1.8 正文；链接为墨玉下划线（1px，偏移 3px），hover 加粗到 2px；引用块左侧 3px 琥珀条 + 55% 琥珀浅底；代码块凹层底 + 发丝线边框 + 3px 发丝线强左边；表格 1px 发丝线合并边框，偶数行 45% 凹层底；图片 1px 边框、3px 圆角。查找命中用琥珀浅底 + 45% 琥珀内阴影，当前命中用琥珀强实底 + 55% 琥珀外环。

**Segmented Control.** 阅读宽度与「原文/译文」共用同一语言：999px 胶囊容器、凹层底、1px 发丝线、2px 内边距；选项 3px 9px、12px 文字；按下态（`aria-pressed="true"`）用墨玉浅底 + 墨玉深文字。

**Tabs (settings).** 148px 左侧竖排 tablist；行高 32px、5px 圆角、13px 文字；选中态为墨玉浅底 + 墨玉深文字 + inset 2px 墨玉竖条 + 600 字重；就绪标识是 6px 墨玉圆点，必须有 aria-label 文案。

**Tree.** 目录树行 28px 高、5px 圆角、13px；目录名 600 字重，文件用柔色；hover 凸层底；当前行墨玉浅底 + 墨玉深文字 + inset 2px 墨玉竖条；字形列 14px、11px 等宽弱化。

**Dialogs, Toast & Menus.** 模态遮罩 45% 墨色 + 2px 模糊；弹窗纸面底、3px 圆角、顶部 3px 墨玉主线、modal 阴影，默认 460px（设置 760px）。Toast 固定在顶部居中，凸层底、1px 发丝线强描边、ambient 阴影、7px 圆角、8px 12px 内边距、12.5px 文字，入场 120ms；危险 toast 用 55% 朱砂描边 + 朱砂文字。菜单使用凸层底、7px 圆角、ambient 阴影、4px 内边距，条目 6px 10px、12.5px，hover 凹层底，90ms 淡入。

**Empty States.** 内容区居中：40px 墨玉字形（0.7 透明度）、21px 阅读字体标题、13px/1.7 弱化说明（最大 440px）、可选主按钮；扫描/加载字形以 2.2s 旋转，减少动态效果下近乎静止；错误态字形改用朱砂色 32px，与普通空状态区分。

## Do's and Don'ts

### Do:

- **Do** 让阅读纸面成为唯一强焦点：17px/1.8 正文、默认 820px 行宽、44/58/64px 内边距。
- **Do** 用墨玉表达可操作与选中：`#0f766e` / `#0b5c55` / `#e2f0ed`；焦点轮廓 2px、偏移 2px。
- **Do** 用琥珀表达注意：`#a9641b` / `#f9e8cb` / `#efc56b`，并始终配合文字或图标。
- **Do** 用 1px 发丝线与米纸三阶（`#f6f4ee` / `#efede6` / `#e8e5dc`）分层界面框架。
- **Do** 只让纸面、面板、弹窗、浮层与 toast 使用 ambient / modal 阴影。
- **Do** 保持纸面 2px 圆角 + 3px 墨玉顶线，控件默认 7px 圆角。
- **Do** 让动效短促（90–120ms），并在 `prefers-reduced-motion` 下近乎瞬时。
- **Do** 在窄窗（≤980px）让纸面收缩到 `calc(100% - 36px)`，保留内边距，不横向溢出。

### Don't:

- **Don't** 使用大面积纯白、纯黑或高饱和填充；纸面与画布必须保持低刺激中性层次。
- **Don't** 给普通文本、列表项、树行或按钮添加装饰性阴影。
- **Don't** 给标题加彩色底纹或把强调色用于大面积装饰。
- **Don't** 为 YAML 另建第二套阅读容器；它必须沿用 Markdown 的纸面语言。
- **Don't** 用墨玉表示警告、用琥珀或朱砂表示主操作；三组语义角色不得互换。
- **Don't** 让界面框架（顶栏、侧栏、工具栏）与正文争夺注意力。
- **Don't** 默认让正文无限拉伸；只有显式选择「全宽」才占满内容区。
- **Don't** 只靠颜色传达状态；必须同时提供文字、图标或形状线索。
- **Don't** 把阅读正文的默认拉丁字体改成比例书卷体；等宽 JetBrains Mono 是既定声音，不是待修的漂移。
