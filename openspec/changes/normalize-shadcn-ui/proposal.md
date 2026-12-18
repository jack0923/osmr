# Proposal

## Why

前序 `adopt-shadcn-ui` 与 `migrate-ui-controls-to-shadcn` 已建立组件层并把按钮、弹窗、下拉、折叠、Tabs、Badge 等迁入 `src/components/ui/`，但当前实现仍明显偏离官方 shadcn/ui v4 形态并遗留大量硬编码：`app.css` 约 1,630 行、`:root` 之外约 269 处 px/rem 字面量（49 处字号、16 处写死圆角、7 处原始阴影、数处原始 padding/margin/gap/宽高）、131 个独立类选择器中约 100 个是 `settings-*`/`picker-*`/`ai-chat-*`/`empty-*` 等业务视觉类；`ui-theme.css` 仍有 56 个自定义 `@utility` 与 12 个分散的 `@radix-ui/react-*` 依赖。组件层结构仍是旧版自定义写法：缺少官方 v4 的 `data-variant`/`data-size`、`aria-invalid`、`Slot.Root` 组合、官方尺寸/变体 API 与主题词表；空态（`EmptyState`）、加载指示（`.spinner`）、`kbd`、交互 `title`、表单字段/列表行、内部滚动以及 31 处 `strokeWidth={1.5}` 与 35 处数字 `size` 图标属性也尚未组件化或 token 化。

本次通过 shadcn MCP（`shadcn@4.24.1` 的 `shadcn mcp`）深入探查后确认：MCP 只暴露 7 个工具、无 prompts/resources，`@shadcn` 是**内置 registry 且不可在 `components.json` 覆盖**，必须显式传 `registries: ["@shadcn"]` 才能枚举（官方 registry 共 61 个 `registry:ui`、style/utils/theme/font/hook 等条目；官方 `new-york-v4` 源码统一改用 `radix-ui` 单一包，并依赖 `tw-animate-css` 与 `shadcn/tailwind.css` 的动画/自定义变体）。这些发现使本次规范化必须同时覆盖 MCP 用法、依赖与主题词表、组件 API、语义化清理和静态守卫，而非只做表面换样式。

## What Changes

- **准确固化 shadcn MCP 使用方式**：记录 MCP 实际能力边界（7 个工具、无 prompts/resources；`get_project_registries` 只读取 `components.json` 的额外 `registries`；内置 `@shadcn` 不能写入 `components.json`，查询时必须显式传 `registries: ["@shadcn"]`）；`view_items_in_registries` 只给依赖/文件摘要，完整官方源码需借助 `get_item_examples_from_registries` 与 CLI `view`；审计清单为通用 6 项（导入/依赖/lint/TS/可用的 Playwright）。把“先查官方源码与示例 → 内化并映射 token → 按清单审计”写入组件层文档。梳理并使用 registry 的 `style`/`theme`/`font`/`ui` 分区：不采用官方中性主题与外部字体（与既有暖纸/墨玉/本地字体冲突），不采用与桌面场景无关的 blocks。
- **对齐官方 v4 依赖与主题基线**：将 12 个 `@radix-ui/react-*` 包合并为官方同源的单一 `radix-ui` 依赖（`import { Dialog as DialogPrimitive } from "radix-ui"`、`Slot.Root`）；按官方 `index`/`style` 条目引入 `tw-animate-css` 与 `shadcn/tailwind.css`（仅作为 dev 依赖与 CSS 导入），补齐官方主题词表 `--radius-sm/md/lg/xl`、`--shadow-xs…`、`--tracking-*` 等映射到既有 `--role-*`/阴影/圆角 token，删除自写 overlay/dialog/menu keyframes；保留不引入 Tailwind Preflight 与本地主题机制。Sonner 官方依赖 `next-themes`，本项目沿用现有外观状态来源，不引入 `next-themes`，作为有意偏差记录。
- **组件层按官方 `new-york-v4` 形态与 API 重构**：现有 20 个组件逐一对齐官方结构、`data-slot`/`data-variant`/`data-size`、`Slot.Root` `asChild`、`aria-invalid` 与 `focus-visible` ring、图标自适应尺寸规则（`[&_svg:not([class*='size-'])]:size-4`）、官方子组件（`DialogHeader/Footer`、`AlertTitle/Description`、`Field*`、`Item*` 等）和默认语义（如官方 `Alert` 默认 `role="alert"`、`Dialog` 的 `showCloseButton`）。变体/尺寸 API 向官方命名收敛（如 Button `default/destructive/outline/secondary/ghost/link` + `xs/sm/default/lg/icon-*`、Badge + `asChild`），仅保留映射到既有语义的角色扩展，业务调用点同步迁移。
- **语义化清理非官方用法**：静态提示、字段说明与行内错误不再滥用 `Alert` 的 `status/inline/plain/scan/code` 等非官方尺寸——字段说明用 `FieldDescription`、错误用 `FieldError`（自带 `role="alert"`）、普通状态/隐私提示用排版文本，仅真实横幅/状态条保留 Alert；删除 `Label` 的 `muted` 变体改用官方 Label/FieldLabel 组合；`Badge` 圆点改为组件层组合而非 `badge-dot` 私有 CSS；`Input/Textarea/Select` 收敛为官方基础 + 最小密度 token，删除业务命名尺寸。
- **可 shadcn 化的界面全部组件化**：新增并内化 `Tooltip`、`Kbd`、`Spinner`、`Empty`、`Field`、`Item`、`ScrollArea`（评估 `InputGroup`/`ButtonGroup`）；空态、加载、快捷键、交互提示、表单字段/错误、列表行、内部滚动容器全部迁移。`Tooltip` 仅面向可聚焦的交互控件/入口（静态不可聚焦截断文本可保留原生 `title` 作为补充，不得用于交互控件）；`Empty` 保留标题语义与 `role="status"`；`ScrollArea` 暴露 viewport 操作以保持滚动恢复、高度稳定与宽度不抖动；阅读纸面、Markdown/YAML 正文、CodeMirror、虚拟目录树不迁移。
- **图标与硬编码治理**：将 31 处重复 `strokeWidth={1.5}` 与 35 处数字 `size` 收敛为全局 `--icon-stroke` token + lucide 样式约定与组件层 `size-*` 规则，减少逐图标硬编码并保持 `ui-icons` 的细线风格；目录树高度/缩进等魔法数字收敛为布局 token。区分 token 定义区 / 组件层 / 文档内容区：原始颜色、阴影、圆角、字号、动效时长与重复尺寸字面量只允许出现在 token 定义区，删除 `app.css` 约 100 个业务视觉类及 `ui-theme.css` 重复工具类，业务布局改用标准 Tailwind + token 化几何。
- **收紧自动校验与测试解耦**：扩展静态守卫，拦截 token 区外原始样式字面量、业务视觉类选择器、业务使用组件层私有工具类（如 `dialog-pinned`/`dialog-hint`）、裸 `<kbd>`、交互控件仅靠 `title`、非官方图标 `strokeWidth`/数字 `size` 属性、业务层导入 `radix-ui`/`@radix-ui/*`/`sonner`；将依赖私有 CSS 类的测试（`ai-chat-text`、`picker-body`、`dialog-pinned` 等）改为 `data-slot`/角色查询，`dialog-stability` 改为验证行为与组件契约而非固定工具类源码，更新 `visual-style`/`ui-theme` 断言并补充新组件行为测试与 MCP 审计核对。

## Capabilities

### New Capabilities

（无——本变更延续既有组件层、控件基线与图标能力，不新增用户可见功能。）

### Modified Capabilities

- `ui-component-kit`: 将组件契约收紧为官方 shadcn v4 形态、统一 `radix-ui` 依赖与官方主题词表；新增基于 MCP 实际边界的组件来源/审计要求、官方 v4 API 与状态约定、语义化清理（静态提示/字段错误不使用 Alert 尺寸变体）；修正 registry 发现描述为内置 `@shadcn` 需显式参数；放宽视觉连续为允许规范化小幅调整；明确 token 区外禁止原始样式字面量并由自动校验拦截。
- `ui-component-baseline`: 新增 Empty/Spinner、Tooltip/Kbd、Field/Item、ScrollArea 的统一组件与可访问基线，明确静态截断文本 `title` 例外、FieldError/FieldDescription 语义、内部滚动约束与文档内容豁免。
- `ui-icons`: 新增图标描边与尺寸由全局 token/组件层规则统一驱动的要求，禁止逐图标硬编码 `strokeWidth` 与数字 `size`，保持细线、同源、可访问与字体无关。

## Impact

- **依赖与配置**：`package.json` 移除 12 个 `@radix-ui/react-*`、改用 `radix-ui`；新增 `tw-animate-css` 与 `shadcn`（dev，提供 `shadcn/tailwind.css`）；`components.json` 保持现有 `style: "new-york"`/别名/CSS 路径，不写入内置 `@shadcn` registry（会被判为覆盖内置注册表），仅按需为自定义 registry 配置命名空间。
- **组件层**：`src/components/ui/` 全部现有组件对齐 `new-york-v4` 官方形态与 API；新增 `tooltip.tsx`、`kbd.tsx`、`spinner.tsx`、`empty.tsx`、`field.tsx`、`item.tsx`、`scroll-area.tsx`（按评估决定 `input-group`/`button-group`），同步 `index.ts` 与 `README.md`。
- **业务组件**：`src/App.tsx`、`EmptyState.tsx`、`FindBar.tsx`、`FontPicker.tsx`、`DocumentView.tsx`、`AiChatDialog.tsx`、`SettingsDialog.tsx`、`AiModelPanel.tsx`、`WorkspacePicker.tsx`、`WorkspaceTree.tsx`、`Tabs.tsx`、`ToastHost.tsx`、`ConflictDialog.tsx`、`UnsavedChangesDialog.tsx` 等移除业务视觉类/自写控件与重复图标属性，改用组件层组件、官方变体与标准布局工具。
- **样式**：`src/styles/index.css` 引入官方 tailwind 动画/样式预设；`ui-theme.css` 补齐官方主题词表并删除自写动画与重复工具；`app.css` 大幅删减为 token、基础重置与文档内容排版（Markdown/YAML/CodeMirror/查找高亮），残留尺寸/圆角/阴影/字号全部 token 化。
- **测试与验证**：重写/更新 `tests/ui-kit-guard.test.ts`、`tests/ui-theme.test.ts`、`tests/visual-style.test.ts`、`tests/dialog-stability.test.ts` 与受影响的 RTL 测试（移除私有类名依赖）；运行 `npm run verify:frontend`、`npm run build` 并核对浅色/深色/减少动态效果下的视觉变化。
- **兼容性与回滚**：不改变业务数据流、IPC 或用户可见功能语义；依赖与主题基线切换可按层回退，各组件与业务迁移按文件独立可回退。
