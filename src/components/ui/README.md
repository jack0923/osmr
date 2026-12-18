# UI 组件层（shadcn/ui new-york-v4）

本目录是应用内交互与展示控件的唯一来源。源码内化在仓库中，遵循官方 shadcn/ui `new-york-v4` 的 `data-slot`、`data-variant`、`data-size`、`asChild`/`Slot.Root`、`aria-invalid` 与 `focus-visible` 约定，但视觉颜色、圆角、阴影、字号、密度与动效只映射到既有 `--role-*` 语义 token 与全局主题词表。业务组件从 `@/components/ui` 导入，不直接引用第三方 UI 原语。

## shadcn MCP 使用边界与流程

实际探查 `shadcn@4.24.1` 的 `shadcn mcp` 后确认：

- 服务端只注册 **7 个工具**：`get_project_registries`、`list_items_in_registries`、`search_items_in_registries`、`view_items_in_registries`、`get_item_examples_from_registries`、`get_add_command_for_items`、`get_audit_checklist`。没有 prompts、resources 或内置设计规范文档。
- `get_project_registries` 只读取 `components.json` 的额外 `registries` 字段。`@shadcn` 是内置 registry，**不能**写入 `components.json`（源码会判定为覆盖内置注册表并抛错）。本项目 `components.json` 保持 `style: "new-york"`、别名与 `tailwind.css` 路径不变，不新增 `registries` 键。
- 查询官方条目时必须显式传 `registries: ["@shadcn"]`，例如 `list_items_in_registries({ registries: ["@shadcn"], types: ["ui"], limit: 0 })` 可列出 61 个 `registry:ui` 条目；`search_items_in_registries({ registries: ["@shadcn"], query: "field" })` 可找到 `field` 与 `field-*` 示例。
- `view_items_in_registries` 只返回类型、文件数与依赖摘要（如 `button`: `cn, radix-ui`；`tooltip`: `cn, radix-ui`；`spinner`: `cn, class-variance-authority`；`sonner`: `sonner, next-themes`）。完整源码通过 `get_item_examples_from_registries`（如 `button-demo`、`tooltip-demo`、`empty-demo`、`field-demo`）或 CLI `npx shadcn@latest view @shadcn/<name>` 获取。
- `get_audit_checklist` 是通用 6 项：导入正确、`next/image` 配置、依赖安装、lint、TypeScript、可用 Playwright MCP。完成后逐项核对（本项目无 `next/image`，自动化验证由 `npm run verify:frontend`/`npm run build` 承担）。

固定工作流：

1. `search_items_in_registries` 找组件与示例 → `get_item_examples_from_registries` 读完整官方源码/示例 → `view_items_in_registries` 或 CLI `npx shadcn@latest view @shadcn/<name>` 核对单文件源码。
2. 手动内化到 `src/components/ui/`：只把 `cn` 换成 `@/lib/utils`，把官方颜色/圆角/阴影/动画类映射到本项目 token，保留必要项目扩展并记录。
3. 执行 MCP 审计清单与本仓库门禁（`tests/ui-theme.test.ts`、`tests/ui-kit-guard.test.ts`、相关 RTL 测试、`npm run verify:frontend`、`npm run build`）。
4. 不直接批量 `npx shadcn add` 覆写已有文件；仅把官方源码作为审查后的初始来源。

### Registry 分区与不采用的资源

- `registry:ui`：61 个官方组件；本次使用 Button、Alert、Badge、Input、Textarea、Select、Dialog、AlertDialog、Tabs、Toggle、ToggleGroup、Collapsible、ContextMenu、Popover、Command、Sonner、Empty、Field、Item、Tooltip、Kbd、ScrollArea、Spinner、Label、Separator；评估了 InputGroup 与 ButtonGroup。
- `registry:style`（`index`/`style`）：采用其依赖与基础约定（`tw-animate-css`、`shadcn/tailwind.css`、基础 border/outline 与 body 角色映射），但跳过 Tailwind Preflight，保留 `theme → base → legacy → utilities` 分层与既有重置。
- `registry:lib`（`utils`）：使用本地 `@/lib/utils`。
- `registry:hook`（`use-mobile`）：桌面场景不需要。
- `registry:theme`：官方中性/stone/zinc/neutral/gray/slate 主题与本项目暖纸/墨玉/琥珀/朱砂语义角色冲突，不采用，也不在 `ui-theme.css` 定义第二套色板。
- `registry:font`：官方外部字体与本项目本地 HarmonyOS Sans / JetBrains Mono 与字体设置冲突，不采用。
- Blocks/examples：与桌面文档审阅无关的通用 blocks 不引入；仅参考组件源码与示例结构。

### 官方 `new-york-v4` 核对记录

- 统一从 `radix-ui` 单包导入（`import { Dialog as DialogPrimitive } from "radix-ui"`、`Slot.Root`），不再直接依赖 `@radix-ui/react-*`；官方 `dependencies` 摘要均为 `radix-ui`（或仅 `cn`）。
- `Button`：官方变体 `default/destructive/outline/secondary/ghost/link`，尺寸 `default/xs/sm/lg/icon/icon-xs/icon-sm/icon-lg`，带 `data-variant`/`data-size`、`aria-invalid`、`focus-visible:ring-[3px]`、`[&_svg:not([class*='size-'])]:size-4`。本项目保留同构 API，把 `ring-[3px]` 换为 `ring-2` 并映射控件高度/圆角到既有密度 token。
- `Alert`：官方默认 `role="alert"`，结构为容器 + `AlertTitle`/`AlertDescription`，无 `size` 或 `asChild`。
- `Badge`：官方支持 `asChild`（`Slot.Root`）与 `default/secondary/destructive/outline/ghost/link`；本项目保留圆点作为组件内 `data-slot="badge-dot"` 元素。
- `Dialog`：官方提供 `DialogHeader/Footer/Description/showCloseButton`、默认关闭按钮与进入/退出动画；本项目增加稳定宽高（`size="default/settings/picker/stable"`）、`DialogBody`（ScrollArea viewport）与焦点归还，并在弹窗上收敛为淡入淡出。
- `Empty`：`EmptyTitle` 官方为 `div`；本项目不改变 DOM 类型，通过 `role="heading"` + `aria-level={2}` 保留标题语义，根节点保持 `role="status"`。
- `Field`：`FieldError` 自带 `role="alert"`；本项目用它和 `FieldDescription` 取代行内 `Alert` 与 `Label variant="muted"`。
- `Item`：`Item` 使用 `Slot.Root` 支持 `asChild`，`ItemGroup` 为 `role="list"`。
- `ScrollArea`：由 `Root/Viewport/Scrollbar/Corner` 构成；本项目额外暴露 viewport ref 并覆盖内部 `display: table` 包裹层布局。
- `Sonner`：官方依赖 `next-themes`；本项目不引入该依赖，继续由现有外观状态（`theme="system"`）驱动，偏差见下。
- 官方 `index`/`style` 还要求 CSS 导入 `tw-animate-css` 与 `shadcn/tailwind.css`；本项目已接入并继续跳过 Preflight。

## 全局控制入口与分层

- **主题与 token**：`src/styles/ui-theme.css` 把 shadcn 语义变量一次性映射到 `src/styles/app.css` 的 `--role-*`，并补齐官方主题词表（`--radius-xs/sm/md/lg/xl`、`--shadow-xs/sm/md/lg/xl`、`--tracking-*`、`--leading-*`、`--text-*`、`--font-sans/mono` 等）。组件高度、圆角、阴影、焦点、动效与图标描边 token 也集中于此。
- **样式边界**：
  - token 定义区：`app.css` 的明暗 `:root` 与 `ui-theme.css` 的 `@theme inline`/`:root`，是唯一允许原始颜色、圆角、阴影、字号、动效时长与尺寸字面量的位置。
  - 组件层：`src/components/ui/` 与 `ui-theme.css` 的少量组件工具/契约规则，只允许 token 映射与组件内部工具。
  - 文档内容白名单：`app.css` 仅保留基础重置、阅读布局包装（`document-view`/`document-sheet`/`editor-*`/`preview-*`）与 `.markdown-body`、`.yaml-*`、`.cm-*`、`.find-highlight*` 内容排版，且全部经 token 取值。
  - 业务层：仅使用组件层组件、语义 token 的 Tailwind 工具类与布局工具；不得写业务视觉辅助类、组件私有工具类或静态内联样式（目录树虚拟化动态几何除外）。
- **分层与顺序**：`index.css` 声明 `theme, base, legacy, utilities`，导入 `tailwindcss/theme.css`、`tw-animate-css`、`shadcn/tailwind.css`、`tailwindcss/utilities.css`、`ui-theme.css` 与 `app.css`(legacy)；不导入 Preflight。既有明暗主题只通过 `app.css` 的 token 覆盖切换。
- **动效**：弹窗只使用 `animate-in/fade-in-0` 与退出淡出，避免缩放带来位置/高度感知位移；菜单/浮层使用官方 `fade-in-0`、`zoom-in-95` 与 `slide-in-from-*`。全局 `prefers-reduced-motion` 在 `app.css` 覆盖动画与过渡时长。
- **图标**：`--icon-stroke: 1.5`，基础层 `svg.lucide { stroke-width: var(--icon-stroke) }` 统一细线描边；业务代码不得写逐图标 `strokeWidth` 或数字 `size`，尺寸由组件规则或 `size-*` 工具表达。

## 组件清单、变体与保留扩展

- `Button`：官方变体 `default | destructive | outline | secondary | ghost | link`；尺寸 `default | xs | sm | lg | icon | icon-xs | icon-sm | icon-lg`。`default` 映射墨玉主色，`outline` 映射原中性描边默认按钮，`destructive` 映射朱红；已删除 `primary/danger/ghost?` 之外的旧业务命名 `path/trigger/row` 与 `inline` 尺寸。保留 `asChild`。
- `Alert`：`variant="default | destructive | notice"`，默认 `role="alert"`（调用方可传 `role="status"`）。删除 `status/banner/inline/plain/code/scan` 与 `asChild`；真实错误/提示横幅与扫描/回答/翻译状态条保留 Alert；字段说明/错误改 `FieldDescription`/`FieldError`，静态隐私与弱化状态改排版文本。
- `Badge`：官方 `default | secondary | destructive | outline | ghost | link` + 项目语义扩展 `primary | primary-outline | notice | notice-outline | warning`；尺寸 `default | sm | xs`；支持 `asChild`；圆点由组件内 `data-slot="badge-dot"` 组合，不再使用私有 CSS。
- `Input` / `Textarea`：官方基础结构、`aria-invalid`、选择/文件与焦点样式；删除 `find/picker/search/compact/chat` 等业务命名尺寸。
- `Label`：官方 Radix Label；删除 `variant="muted"`，表单组织使用 `FieldLabel`/`FieldDescription`。
- `Select`：官方 `Select/Group/Value/Trigger/Content/Label/Item/Separator/ScrollUpButton/ScrollDownButton` 与 `root/viewport/indicator` 结构；尺寸收敛为 `default | sm`，删除 `picker/compact` 尺寸。
- `Dialog`：官方 `Root/Trigger/Portal/Close/Overlay/Content/Header/Footer/Title/Description` + `showCloseButton`（默认 `true`），保留项目稳定宽高 `size="default | settings | picker | stable"`、`DialogBody`（ScrollArea viewport，暴露滚动元素）、固定头尾（`shrink-0`）与关闭后焦点归还；弹窗动效收敛为淡入淡出。
- `AlertDialog`：官方结构；`AlertDialogAction/Cancel` 内用 `Button asChild` 保留项目按钮语义，关闭后焦点归还。
- `Tabs`：官方 Root/List/Trigger/Content；保留项目 `default`（侧栏 sticky 纵向）与 `bookmark`（阅读书签胶囊）变体，以及 `layout="split"` 数据属性供设置双栏布局；`data-slot="tabs-badge"` 替代私有类。
- `Toggle` / `ToggleGroup`：官方 `variant="default | outline"`、`size="default | sm | lg"` 与 `data-variant/data-size`；保留项目 `layout="default | segment"` 分段样式与 `data-layout`。
- `Collapsible`：官方 Radix 原语；保留 `variant="default | strong"`、`tone="inherit | primary"`，图标 `data-slot="collapsible-chevron"` 由 `[data-state=open]` 规则旋转。
- `ContextMenu` / `Popover` / `Command`：官方结构与 Portal/动画类；保留 Command 的 `current` 选中阴影与 FontPicker 组合框行为。
- `Sonner`：采用官方图标与 CSS 变量思路；**有意偏差**：不引入 `next-themes`，沿用现有外观状态 `theme="system"`，通过 `ui-theme.css` 收敛 `--normal-*`/`--success-*`/`--error-*` 与圆角/宽度/过渡 token。`text-destructive` 映射项目朱砂角色。`toastVariants` 保留用于单例 toast 状态类。
- `Tooltip`：官方 `Provider/Tooltip/Trigger/Content`（`radix-ui`）；App 根包一次 `TooltipProvider`，为直接渲染组件的测试提供自动 provider 兜底；默认 `delayDuration=0`。交互控件提示已迁移（FindBar 图标按钮、DocumentView 保存/路径、App 查找、TranslationControl、WorkspacePicker 行按钮等），保留 `aria-label`。
- `Kbd`：官方 `Kbd/KbdGroup`，token 化边框/底色/字号；`ui-theme.css` 提供 Tooltip 内反色规则。
- `Spinner`：官方 `Spinner`（`Loader2Icon`），默认 `role="status"` 与 `aria-label`，调用方可在已有状态文字中传 `aria-hidden="true"` 避免重复播报；`animate-spin` 受全局减少动态效果约束。
- `Empty`：官方 `Empty/Header/Media/Title/Description/Content`；`EmptyState` 为薄封装，保留 `kind`→图标/Spinner/错误映射、`role="status"`、`role="heading" aria-level={2}` 标题语义与操作区。
- `Field`：官方组件族（`Field/FieldSet/FieldLegend/FieldGroup/FieldContent/FieldLabel/FieldTitle/FieldDescription/FieldError/FieldSeparator`），依赖 `label`/`separator`；`FieldError` 自带 `role="alert"`，迁移至 AiModelPanel、SettingsDialog、WorkspacePicker 连接表单与 FontPicker。
- `Item`：官方组件族（`ItemGroup` `role="list"`、`Item` 支持 `asChild`、`ItemMedia/Content/Title/Description/Actions/Header/Footer/Separator`）；迁移 WorkspacePicker 最近列表与连接列表，保留选中态、悬停操作、删除按钮可访问名称和行内错误。
- `ScrollArea`：官方 Root/Viewport/Scrollbar/Corner；`ref`/`viewportRef` 指向真实滚动 viewport，可读取/恢复 `scrollTop`；`ui-theme.css` 覆盖 Viewport 内部包裹层 `display: table` 为块级并允许收缩；用于 `DialogBody`、WorkspacePicker 正文、AiChatDialog 消息区、设置更新说明与许可全文；阅读纸面、Markdown/YAML 正文、CodeMirror 与虚拟目录树不迁移。
- 评估结论（`input-group` / `button-group`）：本项目的查找栏已是紧凑的输入框 + 独立图标按钮组合，迁移到 InputGroup 会引入额外 addon 包裹与点击聚焦逻辑、改变输入框标签关联和按钮可访问结构，收益有限，故**不采用**；ButtonGroup 亦未使用，以保持现有布局最简单直接。结论记录于此，后续如需分组按钮再按官方源码内化。

## 禁止项（自动校验拦截）

- 禁止在 token 定义区之外写原始颜色（`#hex`、`rgb()/hsl()`）、圆角/阴影/字号/动效时长/尺寸的像素或 rem 字面量；`app.css` 只允许白名单文档内容选择器。
- 禁止业务组件与 `src/components/ui/` 使用 Tailwind 调色板类（如 `bg-zinc-*`、`text-slate-*`）、任意值颜色/圆角/间距（`bg-[...]`、`rounded-[...]`、`p-[...]`）。
- 禁止业务组件使用旧业务视觉辅助类（`empty-*`、`settings-*`、`picker-*`、`ai-chat-*`、`find-*`、`tree-*`、`brand-*`、`sidebar-*`、`dialog-pinned`、`dialog-hint`、`tabs-grid`、`tabs-badge`、`field-narrow` 等）或组件层私有工具类。
- 禁止业务代码裸写 `<button>/<select>/<details>/<summary>/<input>/<textarea>/<kbd>`、手写 `role="tablist/tab/option/listbox"`、逐图标 `strokeWidth` 或数字 `size` 属性、在交互控件上仅靠原生 `title` 承担说明（静态不可聚焦文本 `title` 仍允许）。
- 禁止在 `src/components/ui/` 之外直接导入 `radix-ui`、`@radix-ui/*`、`sonner`、`tw-animate-css`、`cmdk` 等第三方 UI/样式原语。
- 禁止在 `components.json` 写入内置 `@shadcn` registry 覆盖项。

违规示例：

```tsx
// ❌ 原始色值/任意值/调色板
<Button className="bg-[#0f766e] rounded-[3px] p-[13px]">保存</Button>

// ❌ 业务代码裸写原生控件或私有工具类
<select value={value} onChange={onChange} />
<div className="dialog-pinned tabs-grid" />
<kbd>Ctrl+F</kbd>

// ❌ 绕过组件层直接引入第三方原语
import { Dialog } from "radix-ui";

// ❌ 交互控件仅靠 title / 逐图标硬编码
<Button title="关闭" />

// ✅ 使用组件层语义变体与 Tooltip
<Tooltip><TooltipTrigger asChild><Button aria-label="关闭">…</Button></TooltipTrigger><TooltipContent>关闭</TooltipContent></Tooltip>
```
