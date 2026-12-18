# Design

## Context

参见 proposal.md 的 Why。深入探查得到以下当前状态与官方基线事实：

**代码库基线**

- `src/styles/app.css` 约 1,631 行，131 个独立类选择器中约 100 个为业务 UI 视觉类；明暗 `:root` 之外约有 269 处 px/rem 字面量：`font-size` 49、`border-radius` 16、`box-shadow` 7、`padding` 33、`margin` 27、`gap` 36、`width` 34、`height` 40，以及直接写死的过渡/动画时长。`tests/visual-style.test.ts` 与 `tests/ui-theme.test.ts` 已对 token 映射、对比度与分层做过约束。
- `src/styles/ui-theme.css` 约 574 行，含 56 个 `@utility`（dialog/control/menu/tabs/toast/type/alert/field/select/popover/command/input/textarea/toggle/badge 等）和大量 Sonner/Command 覆盖规则；目前只有 `ui-theme.css` 自身定义 5 个 `@theme inline` 字体、`--radius-control/dialog/menu/toast/icon` 与 3 个自写 keyframes。业务层直接使用了 `spinner`、`dialog-hint`、`dialog-pinned`、`dialog-error`、`tabs-grid`、`tabs-badge`、`field-narrow`、`field-wide` 等组件层工具类。
- 组件层 20 个组件中 12 个 Radix 原语仍是旧式 `@radix-ui/react-*` 单独包；Button/Alert/Badge/Input/Textarea/Select/Label/Tabs/Toggle/Command 等均有较多项目自定义变体或工具类；19 个组件文件共 18 处自定义 `className` 字符串。业务层有 64 处 `Button`、多处 `Alert`（14 处 `variant="status"`、13 处 `destructive`、4 处 `notice`，含 22 处 `size="inline"`）、`Label variant="muted"` 8 处、`Input` 的 `find/picker/search` 等业务命名尺寸。
- 业务组件有 31 处 `strokeWidth={1.5}`、35 处数字 `size` 属性（`12/13/14/16/36` 六档）；目录树行高 `28` 同时硬编码在 CSS 与 `useVirtualizer` 的 `estimateSize` 中，缩进为 `10 + depth * 16`。
- 测试对实现细节存在耦合：`tests/ai-chat-dialog.test.tsx`/`ai-chat-document-view.test.tsx` 查询 `.ai-chat-text`/`.ai-chat-answer`，`workspace-picker.test.tsx` 查询 `.picker-body`，`tests/dialog-stability.test.ts` 直接解析 `ui-theme.css` 的 `@utility dialog-*`/`tabs-grid` 源码并断言 `SettingsDialog.tsx` 含 `className="settings-header dialog-pinned"` 等。

**shadcn MCP 实操探查（`shadcn@4.24.1` 的 `shadcn mcp`）**

- 服务端只注册 7 个工具：`get_project_registries`、`list_items_in_registries`、`search_items_in_registries`、`view_items_in_registries`、`get_item_examples_from_registries`、`get_add_command_for_items`、`get_audit_checklist`；**没有 prompts、resources 或内置设计规范文档**，检查清单只是通用的 6 项（导入、next/image、依赖、lint、TS、Playwright MCP）。`view_items_in_registries` 只返回依赖/文件数摘要；完整源码通过 `get_item_examples_from_registries`（含 `field-demo`、`empty-demo`、`item-demo`、`tooltip-demo`、`scroll-area-demo`、`input-group-demo` 等完整示例，基于 `registry/new-york-v4`）或 CLI `shadcn view` 获取。
- `get_project_registries` 只读取 `components.json` 的额外 `registries` 字段；内置 `@shadcn` 不在其中。源码校验 `if (registry in BUILTIN && registries.includes(registry)) throw "built-in registry and cannot be overridden"`，因此**不能**把 `@shadcn` 写进 `components.json`；无自定义 registry 时调用 MCP 必须显式传 `registries: ["@shadcn"]`。当前 `components.json` 使用 `"style": "new-york"`（schema 唯一风格值），CLI 内部映射到 `new-york-v4` 文件。
- `@shadcn` registry 分区：61 个 `registry:ui`（含本次所需的 `empty`、`field`、`item`、`spinner`、`tooltip`、`scroll-area`、`kbd`、`button-group`、`input-group`，以及 `dropdown-menu`、`card`、`skeleton`、`checkbox`、`radio-group`、`switch`、`progress`、`separator` 等）、2 个 `registry:style`（`index`/`style`）、1 个 `registry:lib`（`utils`）、1 个 `registry:hook`（`use-mobile`）、5 个中性 `registry:theme`（stone/zinc/neutral/gray/slate）与 38 个 `registry:font`（Geist/Inter/Noto/…）。官方主题与外部字体和本项目暖纸/墨玉定制色板、本地 HarmonyOS/JetBrains 字体及字体设置冲突，不采用；与桌面场景无关的 blocks/examples 不直接引入。
- 官方 `new-york-v4` 源码事实：统一从 `radix-ui` 单包导入（`import { Dialog as DialogPrimitive } from "radix-ui"`、`asChild` 使用 `Slot.Root`）；`Button` 变体为 `default/destructive/outline/secondary/ghost/link`、尺寸为 `default/xs/sm/lg/icon/icon-xs/icon-sm/icon-lg`，带 `data-variant`/`data-size`、`aria-invalid`、`focus-visible:ring-[3px]`、`[&_svg:not([class*='size-'])]:size-4`；`Alert` 默认 `role="alert"`、结构为 grid + `AlertTitle/AlertDescription`；`Dialog` 提供 `DialogHeader/Footer/Description/showCloseButton`；`Badge` 支持 `asChild`；`Input` 含 `aria-invalid`、`file:`、`selection:`、`md:text-sm`、`dark:bg-input/30`；`EmptyTitle` 是 `div`；`FieldError` 自带 `role="alert"`；`Item` 使用 `Slot.Root` 且 `ItemGroup` 为 `role="list"`；`ScrollArea` 由 `Root/Viewport/Scrollbar/Corner` 组成。官方 `index`/`style` 条目还要求 CSS 导入 `tw-animate-css` 与 `shadcn/tailwind.css`、基础层 `* border-border outline-ring/50` 与 `body bg-background text-foreground`；`shadcn/tailwind.css` 提供 `data-open/closed/checked/selected/...` 自定义变体与 `no-scrollbar`/`scroll-fade` 工具及 accordion 关键帧。官方 `sonner` 依赖 `next-themes`，本项目沿用现有外观状态来源。

## Goals / Non-Goals

**Goals:**

- 建立“MCP 查官方源码/示例 → 内化并映射 token → 官方审计清单 + 自动门禁”的规范化流程，并如实记录 MCP 能力边界。
- 依赖与主题基线切换到官方 v4 生态（统一 `radix-ui`、`tw-animate-css`/`shadcn/tailwind.css`、官方主题词表），不加 Preflight、不引入官方中性色板。
- 组件层按 `new-york-v4` 形态与 API 重写/收敛，补齐 Empty/Spinner/Tooltip/Kbd/Field/Item/ScrollArea，完成业务语义化迁移（字段错误/提示、空态、提示、图标与滚动）。
- 将 token 区之外的原始样式字面量、业务视觉类与组件私有工具类清空到可自动校验的边界；测试脱离私有 CSS 类耦合。
- 接受规范化小幅视觉调整并保持语义角色、阅读区与弹窗稳定性。

**Non-Goals:**

- 不重新设计视觉或改语义色相；不采用官方中性主题、外部字体与通用 blocks。
- 不把 Markdown/YAML/CodeMirror 内容渲染、虚拟目录树滚动替换为通用组件。
- 不改变业务数据流、IPC 或功能结果；不引入与当前场景无关的新交互组件（dropdown-menu/card/sidebar 等）。

## Decisions

### D1 以 shadcn MCP 为来源与审计通道，如实使用内置 registry

- **选择**：
  - 不修改 `components.json` 去伪造 `@shadcn` 配置；保留 `style: "new-york"`、别名与 Tailwind CSS 路径。MCP 查询一律显式传 `registries: ["@shadcn"]`；如需私有 registry 再按 schema 增加命名空间。
  - 固定流程：`search_items_in_registries` 找组件/示例 → `get_item_examples_from_registries` 获取完整官方源码与示例 → `view_items_in_registries` 核对依赖摘要或用 `npx shadcn@latest view @shadcn/<name>` 读取单文件源码 → 手动内化到 `src/components/ui/`（将官方 `cn` 导入改为 `@/lib/utils`、官方颜色/圆角/动画类映射到本项目主题 token、保留必要项目扩展并记录）→ `get_audit_checklist` 六项 + 本仓库门禁验证 → 结果记录到组件层 README。
  - README 记录：7 个工具与边界、内置 registry 调用方式、registry 分区（ui/style/lib/hook/theme/font）、不采用官方主题/字体/无关 blocks 的理由、新增组件与源码来源。
  - 不直接批量执行 `npx shadcn add` 覆写现有文件；可将其作为新组件初始来源，但必须按本项目 token、无 Preflight 约束与组件层结构审查后再提交。
- **理由**：源码级事实避免了“配置 @shadcn 即可自动发现”的错误假设；官方示例与 CLI view 提供最新 v4 结构；明确记录不采用的 registry 资源避免后续误引入中性色板/外部字体。
- **备选**：仅按记忆手抄（会保留旧版 API）；批量 CLI add（会引入默认主题变量、`next-themes`、Preflight 依赖并覆盖定制组件）。

### D2 依赖与主题基线对齐官方 v4

- **选择**：
  - `package.json` 移除 12 个 `@radix-ui/react-*` 包，统一安装 `radix-ui`（当前 1.9.1）；所有组件层改为 `import { Dialog as DialogPrimitive } from "radix-ui"`、`Slot.Root`；Tooltip/ScrollArea 直接由 `radix-ui` 提供，不再新增单独包。业务层与测试/守卫禁止直接导入 `radix-ui`。
  - 新增 dev 依赖 `shadcn`（提供 `shadcn/tailwind.css`）与 `tw-animate-css`；`src/styles/index.css` 在 tailwind 导入后引入 `tw-animate-css` 与 `shadcn/tailwind.css`，继续跳过 Preflight，维持 `theme, base, legacy, utilities` 分层（新增导入需验证 custom variants 与 `@theme` 顺序）。
  - `ui-theme.css` 保留现有 `--role-*` → shadcn 语义颜色映射，同时补齐官方组件使用的主题词表：`--radius-sm/md/lg/xl` 映射既有 `--radius`/`--dialog-radius`/`--icon-radius` 等层级，`--shadow-xs/sm/md/lg/xl` 映射现有 `--shadow`/`--shadow-modal`/`none`，`--tracking-*`、`--leading-*`、`--text-*`、`--font-sans/safe/mono` 映射既有排版 token，必要时补充官方组件引用的 `--color-*` 语义角色（如 `destructive-foreground`、`input`、`ring` 已有）；不定义官方中性 `oklch` 色板。
  - 删除自写 `overlay-in/dialog-in/menu-in` keyframes 与 `animate-*` 映射，组件过渡改用官方 `tw-animate-css` 进入/退出类（`animate-in`/`fade-in-0`/`zoom-in-95`/`slide-in-from-*` 等），时长/缓动受既有 token 与 `prefers-reduced-motion` 全局覆盖约束；弹窗若缩放动效导致感知位移，则在组件层改为仅淡入淡出并记录，保证“无布局位移/闪烁”。
  - 官方 `sonner.tsx` 的 `next-themes` 依赖不引入：继续由现有透明/外观状态（`theme="system"` 或外观 hook）驱动，通过 Sonner CSS 变量与 token 映射收敛现有大段 Sonner 覆盖 CSS；此偏差写入 README。
- **理由**：统一 `radix-ui` 与官方组件依赖/导入一致并减少 11 个直接依赖；官方主题词表让内化源码几乎无需改类名；官方动画体系替代自写 keyframes，减少自定义层。
- **备选**：保留单个 Radix 包逐个加依赖（与官方源码持续分叉、后续升级要维护两套导入）；只手工映射部分 token（官方源码中的 `rounded-md`/`shadow-xs`/动画类会落到 Tailwind 默认值，形成第二套视觉）。

### D3 组件层 API 与官方 `new-york-v4` 对齐并清理语义误用

- **选择**：
  - 按官方组件逐个对齐结构、`data-slot`/`data-variant`/`data-size`、`Slot.Root`、`aria-invalid`/`focus-visible` ring、图标自适应、`showCloseButton`、子组件拆分与类型签名；保留本项目必要扩展并写明理由：
    - `Button` 采用官方变体/尺寸语义：`default`（映射墨玉主色）、`outline`（映射原中性描边默认按钮）、`secondary`、`ghost`、`destructive`（映射朱红）、`link`，尺寸 `xs/sm/default/lg/icon-xs/icon-sm/icon/default/lg` 映射既有控件高度/内边距 token；删除 `path/trigger/row` 变体，迁移调用点为 `link`、`outline`、`Item`/组合布局或组件层具名组合，接受小幅间距/字号变化。64 处 Button 调用全部按语义复核。
    - `Alert` 只保留真实告警/提示语义：官方 `default`/`destructive` + 项目 `notice`（琥珀角色，写入 README）；删除 `status`/`banner`/`inline`/`plain`/`code`/`scan` 等尺寸变体与 `asChild` 模拟行内文本。错误横幅、字体/模型提示横幅、扫描/回答/翻译状态条保留 Alert 并改用组件层清晰的布局/语义组合（必要时提供组件层 `Alert` 的布局工具）；字段错误改 `FieldError`，字段说明/隐私提示改 `FieldDescription`/排版文本，弱化状态文本用普通 `<p>`/`<span>` + token 排版类。
    - `Badge` 对齐官方变体（`default/secondary/destructive/outline/ghost/link`）+ `asChild`，项目语义色扩展收敛（如 `primary`/`notice` 或 `outline` + token）并保留尺寸 `sm/xs`；圆点指示改为组件在 `Badge` 内组合（如 `data-slot="badge-dot"` + token 样式），删除 `badge-dot` 私有 CSS；`ModeBadge` 保持原可访问语义与外观。
    - `Input`/`Textarea`/`Select`/`Label` 对齐官方结构与状态（`aria-invalid`、focus ring、selection/file 规则），业务命名尺寸（`find`/`picker`/`search`/`chat`/`compact`）改为官方基础 + 最小密度 token 或标准布局/组合（查找栏评估 `InputGroup`；字体搜索保留 `CommandInput`），`Label` 删除 `muted` 变体，表单处改用 `FieldLabel`/`FieldDescription`。
    - `Dialog/AlertDialog` 对齐官方 `DialogHeader/Footer/Description`、`showCloseButton` 与 `Slot.Root`/Portal 结构，同时保留项目已有的固定头尾、稳定高度、宽度 token、焦点归还逻辑（现有 `dialog-stability` 契约改以行为/结构断言维护）；`Select`/`Popover`/`Command`/`ContextMenu`/`Toggle`/`ToggleGroup`/`Tabs`/`Collapsible`/`Separator`/`Sonner` 同样按官方结构与 API 整理，项目专用形态（如阅读书签 Tabs、分段 Toggle、双栏 Tab 布局）改为最小语义变体或数据属性 + 布局类，不保留业务命名尺寸桶。
  - 变体统一使用官方 `data-variant`/`data-size` 属性驱动或 `cva`，业务层仅传语义 props 与标准 Tailwind 布局类；所有自定义工具类仅允许出现在 `src/components/ui/` 内，业务使用会被守卫拦截。
- **理由**：官方 API 统一后组件更容易按官方示例与新版本升级；将 Alert 从“万能文本容器”还原为告警/状态组件能去掉大量自定义尺寸和错误语义；Label/Input/Badge 的清理直接减少硬编码与第二套样式。
- **备选**：保留旧变体名只改内部实现（调用点继续产生业务语义耦合，官方示例无法直接对照）；全部强行用官方默认尺寸不做密度映射（会破坏既有紧凑桌面布局节奏）。

### D4 新官方组件内化与业务语义迁移

- **选择**：
  - `tooltip.tsx`：官方 `TooltipProvider/Tooltip/TooltipTrigger/TooltipContent`（`radix-ui`），默认 `delayDuration` 与层级/背景/描边/字号/箭头映射 token；App 根包一次 `TooltipProvider`。交互触发点：`FindBar` 三个图标按钮、`DocumentView` 保存/复制路径按钮、`App` 查找按钮、`TranslationControl` 翻译按钮、`WorkspacePicker` 行按钮（路径提示）迁移为 `TooltipTrigger asChild` 包裹原可聚焦元素，保留 `aria-label`。不可聚焦静态文本（`App` 工作区路径 `<p>`、侧栏计数/上限 `<span>`、`WorkspaceTree` 行内标签、`WorkspacePicker` 最近项内文字）保留原生 `title` 作为补充，不新增无意义 tabIndex；`WorkspaceTree` 若需 Tooltip 则在已有 `tabIndex=0` 的 treeitem 上组合 `ContextMenuTrigger asChild` 与 `TooltipTrigger asChild`，验证右键/焦点/floating 冲突，否则保留静态 title。`WorkspacePicker` 行按钮的 `title` 属交互控件，必须迁 Tooltip。
  - `kbd.tsx`：官方 `Kbd`/`KbdGroup`，token 化级距/边框/圆角/字号，替换 `App` 中 `<kbd>Ctrl+F</kbd>` 与 `.control-kbd`；支持在 TooltipContent 内的反色规则。
  - `spinner.tsx`：官方 `Spinner`（默认 `role="status"`/`aria-label` 可被调用方覆盖；在已有状态文字的 Alert 中传 `aria-hidden="true"` 避免重复播报），尺寸通过 `size-*`/token；替换 `App` 扫描、`AiChatDialog` 回答中、`WorkspacePicker` 加载中、`EmptyState` 加载图标与 `.spinner` CSS。
  - `empty.tsx`：官方 `Empty/EmptyHeader/EmptyMedia/EmptyTitle/EmptyDescription/EmptyContent`；`EmptyState` 保留 `kind`→图标/加载/错误映射与 `role="status"`，标题用 `role="heading" aria-level={2}` 或组件层受控扩展保留标题语义，动作区用 `EmptyContent`；删除 `empty-*` CSS 与业务包装样式。
  - `field.tsx`：官方 `Field/FieldSet/FieldLegend/FieldGroup/FieldContent/FieldLabel/FieldTitle/FieldDescription/FieldError`（依赖 `label`/`separator`），`FieldError` 自带 `role="alert"`；迁移 `AiModelPanel`、`WsPicker` 连接表单、`SettingsDialog` 字段、`FontPicker` 字段组织；为字段设置 `data-invalid`/`aria-invalid`/`aria-describedby` 以触发官方破坏性状态与播报。
  - `item.tsx`：官方 `ItemGroup`（`role="list"`）/`Item`（支持 `asChild`、`variant`、`size`）/`ItemMedia/Content/Title/Description/Actions/Header/Footer/Separator`；迁移 `WorkspacePicker` 最近/连接列表，行内可点击主区用组件层 Button 或 Item `asChild` 组合保持键盘操作与焦点顺序，删除按钮放 `ItemActions` 且保留 `aria-label` 与悬停显现；行错误由 `FieldError`/排版文本呈现而非 Alert。
  - `scroll-area.tsx`：官方 `ScrollArea`/`ScrollBar`（`radix-ui`），滚动条宽度/颜色/圆角映射 token；用于 `DialogBody`、`WorkspacePicker` body、`AiChatDialog` 消息区、设置更新说明与许可全文、模型配置等高内容区。实现需暴露 viewport ref/`scrollTo` 操作并处理 Radix Viewport 内部 `display:table` 包裹对 flex/grid 子项宽度的影响（测试子项布局与滚动高度）；用 `type="auto"` 等保证滚动条可发现且不引起宽度变化；隐藏再显示时恢复 `scrollTop`。保留新 selftest 覆盖高度稳定、标题/底栏固定与无横向抖动。
  - 评估 `input-group`/`button-group`：查找栏若无障碍/视觉等价则迁入官方 InputGroup（输入+前后 addon/按钮），否则保持标准布局；不强行套用。
- **理由**：与业务现状一一对应，直接清除对应的手写 CSS/私有类；同时明确 `title` 静态例外、Spinner 重复播报、Empty 标题语义、ScrollArea viewport 包裹和嵌套 `asChild` 等深水区风险。
- **备选**：对静态文本也强制加 tabIndex 触发 Tooltip（增加无意义 Tab 停靠点、破坏阅读键盘流）；全部静态提示继续用 Alert（语义错误且保留大量自定义变体）。

### D5 图标、目录树魔法数字与样式边界

- **选择**：
  - 图标：在 token 区增加 `--icon-stroke: 1.5`（及必要尺寸 token），在 `ui-theme.css` 基础层对统一图标集合（lucide）声明默认 `stroke-width: var(--icon-stroke)`；业务组件删除 31 处 `strokeWidth={1.5}`，尺寸改用组件层自动图标尺寸规则或标准 `size-*` 工具类（删除 35 处数字 `size` 属性）；装饰性图标继续 `aria-hidden`，仅状态/独立按钮图标保留可访问文本/名称；Markdown 内容内图标不受影响。`ui-icons` 基线保持细线、继承前景色、字体无关。
  - 目录树：`--tree-row-height: 28px`、`--tree-indent-base`/`--tree-indent-step` 进入 token 区，虚拟列表 `estimateSize` 与行内边距共享同一常量来源（如 CSS token 读取或 TS 常量导出并测试比对，禁止 CSS 与 JS 各写一份魔法数）；动态 `style` 仅用于虚拟定位与 CSS 变量传入。
  - 样式归属：token 定义区（`app.css` 明暗 `:root` 与 `ui-theme.css` `@theme inline`/`:root`）是唯一允许原始颜色/阴影/圆角/字号/动效时长/尺寸字面量的位置；组件层（`src/components/ui/` + `ui-theme.css`）只有官方结构与 token 映射/组件内部工具；文档内容区（`app.css` 白名单：基础重置、`.markdown-body`/`.yaml-*`/`.cm-*`/`.find-highlight*` 及其布局包装）保留阅读排版但颜色/圆角/阴影/字号/动效全部走 token；其他 UI 布局改标准 Tailwind 类或 token 化几何，删除 `app.css` 约 100 个业务 UI 视觉类与重复的 `ui-theme.css` 工具/大段 Sonner 覆盖。
- **理由**：同时解决可量化的硬编码与跨 CSS/JS 的魔法数漂移；分域清晰后可被静态守卫逐域校验。
- **备选**：仅保留图标 prop 不改（重复样式且调整全局线宽要改几十处）；把目录树尺寸留在 JS/CSS 两处（易漂移）。

### D6 自动校验与测试解耦

- **选择**：
  - 扩展 `tests/ui-kit-guard.test.ts`：
    - 分域移除 token 定义区与文档内容白名单后，`src/styles/` 禁止原始颜色、`border-radius`/`box-shadow`/`font-size`/过渡与动画时长字面量、硬编码 padding/margin/gap/宽高（布局尺寸需 token 或标准工具）与业务视觉类选择器；禁止业务组件使用组件层私有 `@utility`（如 `dialog-pinned/dialog-hint/dialog-error/tabs-grid/tabs-badge/field-narrow/field-wide/spinner`）。
    - 业务层禁止裸 `<kbd>`、交互控件（Button/Link/icon button）仅靠原生 `title`（静态不可聚焦文本白名单允许）、逐图标 `strokeWidth={...}`/数字 `size={...}`、业务视觉辅助类残名；业务层与组件层外禁止直接导入 `radix-ui`、`@radix-ui/*`、`sonner`、`tw-animate-css` 等 UI/样式原语（新组件只经组件层导出）。
    - 组件层禁止未映射的调色板/任意值（保留现有规则），保留所有违规样例测试并新增对应样例。
  - `tests/ui-theme.test.ts`：断言语义颜色映射不漂移、官方主题词表映射存在且可解析、动画/减少动态效果规则有效、`index.css` 不导入 Preflight 且按预期引入官方 CSS；根据 token 改名/新增更新断言。
  - `tests/visual-style.test.ts`：保留对比度、语义角色、阅读排版、减少动态效果断言；适配样式边界/内容白名单与新增 token。
  - `tests/dialog-stability.test.ts`：不再绑定 `dialog-pinned`/固定 `@utility` 源码实现，改为验证 Dialog 组件契约与渲染结构（固定高度/宽度 token、头尾 `data-slot` 不参与滚动、内部滚动容器、宽度稳定）并保留核心数值 token 断言；如保留静态工具断言需同步最新组件层。
  - RTL 测试解耦私有类：`ai-chat-*`/`picker-*` 等查询改为 `data-slot`/角色/可访问名称/`data-testid`；新增 Tooltip 悬停/聚焦/Escape/aria、Empty 标题语义、Spinner 防重复播报、FieldError 关联与播报、Item 选中/删除、ScrollArea 滚动恢复与子项布局测试。
- **理由**：现有测试依赖将被删除的类名/工具源码，若不重构会导致实施被测试锁定在旧实现；新守卫将硬编码、语义误用与私有工具使用都变成可回归门禁。
- **备选**：保留旧类名作为兼容别名（与删除硬编码/收敛工具目标矛盾）；只更新测试不增强守卫（无法阻止回退）。

### D7 视觉变化范围

- **选择**：允许官方 v4 化带来的局部外观变化：控件高度/内边距/圆角层级、焦点 ring、Tooltip 样式、Empty/Spinner 排版与尺寸、ScrollArea 滚动条、Badge/Alert 细节、Button 主色/中性语义重排、动画改为官方进入/退出类；不允许语义色角色互换、阅读纸面/Markdown 排版/YAML/编辑器样式改变、弹窗高度/位置稳定与标题底栏固定失效、闪烁/抖动/布局位移、减少动态效果失效。目视核对按浅色/深色/减少动态效果 × 欢迎空态/目录树/阅读/编辑/问答/查找栏/设置五 tab/工作区弹窗/模型配置执行；无法人工查看如实记录。
- **理由**：用户接受小幅变化以换取硬编码清理与官方规范化；`visual-style`、阅读与弹窗稳定性仍是硬约束。
- **备选**：像素级保留旧外观（需要大堆自定义覆盖，违背删除硬编码与官方化）。

## Risks / Trade-offs

- [从 12 个单独 Radix 包切到 `radix-ui` 单包后，类型导出/命名空间或 tree-shaking/版本行为不同] → 按官方导入方式（如 `Dialog as DialogPrimitive`、`Slot.Root`）逐组件迁移；`npm run typecheck`、全部 RTL、`npm run build` 验证包体积与运行；`radix-ui` 仅允许组件层导入并由守卫拦截。
- [引入 `tw-animate-css` 与 `shadcn/tailwind.css` 可能与跳过 Preflight 的层顺序、自定义 `data-*` 变体或减少动态效果规则冲突，官方 zoom/fade 动效也可能引入感知位移] → 先接入并运行 `ui-theme`/`visual-style` 测试与 dev 目视；确认 import 顺序在 tailwind 之后、Preflight 未引入；弹窗如需零缩放可在组件层收窄为淡入淡出并写入 README/测试。
- [Sonner 官方依赖 `next-themes`，本项目若不引入可能主题/深色样式不匹配] → 保持现有 appearance 来源并显式映射 Sonner CSS 变量到 `--role-*` token；不新增 `next-themes` 并在组件层 README 记录偏差；测试明暗下 toast 对比度。
- [Button/Alert/Badge/Label/Input 变体大改涉及 64+ 调用点与 14 处 Alert `status` 用法，可能造成视觉或语义回归] → 按组件分批迁移（先工具类/语义归位，再 API 重排），每批跑相关 RTL 与目视；所有 `role="alert"/"status"` 保留或由 FieldError/Alert 默认 role 正确提供；发生变化记入视觉核对。
- [`TooltipTrigger asChild` 与 `ContextMenuTrigger asChild`/`Button asChild` 嵌套、静态文本 title 处理不当会破坏焦点/选区或增加 tab 停靠] → 仅对可聚焦交互控件用 Tooltip；树行如同时需要菜单与 Tooltip 使用嵌套 `asChild` 并写专项测试（右键/键盘/Escape/焦点归还），否则静态文本保留 title；不留空的 Tooltip 内容。
- [`ScrollArea` 的 Viewport 内部包裹（display: table）会改变 dialog body/消息区的 flex 布局或高度计算，覆盖式滚动条与既有 `scrollbar-gutter` 测试契约不同] → 组件暴露 viewport ref 与样式钩子，针对 flex/grid 子项与滚动位置恢复写测试；将弹窗稳定性测试改为行为/结构契约并保留宽度/高度稳定断言；无法满足时在组件层调整 viewport 结构而不回退到业务私有 CSS。
- [`EmptyTitle` 官方为 div，换成 Empty 后标题不再默认是 heading，影响辅助技术导航] → 保留 `role="heading" aria-level={2}`（或组件层受控扩展 same DOM h2），并在 RTL 中断言 heading/role 与文本；空态根节点保留 `role="status"`。
- [静态守卫按域扫描可能误伤文档排版合法字面量或动态内联 `style`] → 明确内容白名单与虚拟列表动态属性白名单，所有规则配违规样例；逐步收紧（先新组件与现有清理批次，再全域门禁）。
- [测试大量查询私有类名/解析 utility 源码，重构中若直接替换会导致隐性布局回归] → 先迁移断言到 `data-slot`/role/testid 并补充结构性断言，再删 CSS；`dialog-stability` 保留数值 token 与行为断言，配合 dev 目视核对。
- [图标 CSS 默认 `stroke-width` 可能与 lucide 属性或 markdown 内容样式冲突] → 作用域限定组件层/统一图标集合（如 `svg.lucide`），验证现有 `LoaderCircle`/`ChevronDown` 等图标与状态图标外观一致；文档内容 svg 若存在保持显式规则或从选择器排除。

## Migration Plan

1. **MCP 基线固化**：按显式 `@shadcn` 验证 7 工具/registry 分区/官方源码，记录 README；确认 `components.json` 不写入内置 registry；补查样例（field/empty/item/tooltip/scroll-area/input-group/kbd/spinner）作为内化基准。
2. **依赖与主题基线**：切换 `radix-ui` 单包、加入 `tw-animate-css` 与 `shadcn` dev 依赖并接入 CSS；补齐官方主题词表、替换动画 keyframes、验证无 Preflight/层顺序/减少动态效果；随后将所有组件导入切到 `radix-ui`。
3. **组件层 API 对齐与语义归位**：按官方 v4 逐个对齐 20 组件结构/API/状态；先收敛变体与语义误用（Button/Alert/Badge/Label/Input/Textarea/Select/Dialog 等）并迁移调用点；删除自写工具与业务类；同步更新组件层 README。
4. **新增组件与业务迁移**：Tooltip/Kbd/Spinner/Empty/Field/Item/ScrollArea（评估 InputGroup/ButtonGroup）→ 先工具/空态/提示，再字段/列表/滚动 → 迁移各业务组件并清理 `app.css`/`ui-theme.css` 中废弃规则与字面量，收敛图标属性与目录树常量。
5. **守卫与测试重构**：重写 `ui-kit-guard`、更新 `ui-theme`/`visual-style`/`dialog-stability` 与 RTL 测试去私有类耦合；补齐新增组件与行为测试；运行 `npm run verify:frontend`、`npm run build`。
6. **视觉核对与收尾**：按 D7 清单在浅色/深色/减少动态效果下核对小幅变化并记录；执行 MCP 审计清单；确认 README/组件清单/禁止项与实现一致。

回滚：组件层依赖切换与各组件重构可按提交分层回退；业务迁移按文件独立；样式清理与守卫更新配套回退，不改变 token 语义映射与业务数据流。

## Open Questions

（无——影响范围/方案的关键选择已在设计决策中确定；InputGroup/ButtonGroup 是否采用作为实施期评估项写入 tasks，不改变总体方案。）
