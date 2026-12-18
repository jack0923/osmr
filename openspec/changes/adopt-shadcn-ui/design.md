# Design

## Context

前端为 React 19 + Vite 7 + TypeScript 5.7，无 Tailwind 与组件库；视觉由 `src/styles/app.css`（2552 行）承担，核心是 `--role-*` 语义 token（`app.css:61-83`）与 `prefers-color-scheme: dark` 覆盖，组件样式以手写 `.button` / `.tabs-*` / `.modal-*` / `.menu-*` / `.toast-*` 类名组织。已有交互原语仅 `@radix-ui/react-toast` 与 `@radix-ui/react-context-menu`，其余 Dialog、Tabs、菜单样式均为手写。

约束来自既有 spec 与 `DESIGN.md`：`visual-style` 要求暖纸纸面、墨玉主色、琥珀提示色、朱砂危险色、细线层次、无闪烁与减少动态效果；`ui-component-baseline` 要求原生语义控件保持原生、交互困难型控件语义一致、视觉出自 `--role-*` token；`ui-icons` 要求 lucide 图标统一来源；`tests/visual-style.test.ts` 已对 CSS 原始色值、token 映射与对比度做事后校验。参见 proposal.md 的 Why。

## Goals / Non-Goals

**Goals:**

- 以 Tailwind CSS v4 + shadcn/ui 源码组件建立唯一组件层（`src/components/ui/`），所有样式消费 `--role-*` 映射后的语义变量。
- 全局可控面收敛为三点：全局 token（颜色/圆角/字体/动效/密度）单点定义、组件变体在组件层集中定义、业务组件只按语义选择变体并通过受控扩展口做布局。
- 迁移现有手写交互困难型控件，保持既有视觉与交互行为，不产生第二次视觉语言。
- 无硬编码与组件来源唯一约束可被自动校验拦截。

**Non-Goals:**

- 不重写阅读纸面、Markdown/YAML 排版、CodeMirror 编辑器与目录树虚拟列表样式。
- 不改动主题集合、字体设置、阅读宽度设置的用户可见行为。
- 不把原生语义控件（`<select>`、`<input>`、`<button>` 等）替换为自定义模拟控件；shadcn Button/Input 仅作为渲染原生元素的风格变体。
- 不一次引入全部 shadcn/ui 组件，只引入本次迁移与基线所需的组件。
- 不引入运行时主题编辑器或用户可定制密度设置。

## Decisions

### D1 Tailwind v4 采用 CSS-first 配置并跳过 Preflight

- **选择**：通过 `@tailwindcss/vite` 接入 Tailwind v4；样式入口按层导入 `tailwindcss/theme.css` 与 `tailwindcss/utilities.css`，**不导入 `preflight`**，在自有 `@layer base` 中只补齐组件所需的边框默认色、焦点与字体继承；既有 `app.css` 整体放入 `@layer legacy`，层顺序声明为 `theme, base, legacy, utilities`。shadcn 初始化只生成 `components.json`（`tailwind.css` 指向统一入口）与 `cn()` 工具，不生成 `tailwind.config.js`。
- **理由**：
  - Tailwind v4 以 CSS 为核心配置，与现有 token 文件天然共处，无需 PostCSS 配置；`@theme inline` 可把 `--role-*` 直接映射为语义颜色工具类。
  - Preflight 会重置标题、列表、表单与 `img` 等元素默认样式，直接引入会改变阅读区与既有页面的视觉基线；跳过它并保留 `app.css` 的既有重置规则，可保证"不改变现有风格"。
  - Tailwind 工具类位于 `@layer utilities`，而未分层的 `app.css` 规则会无条件压过工具类（例如全局 `:focus-visible` 会覆盖组件的 `focus-visible:ring-*`）。把既有样式整体放入 `legacy` 层且排在 `utilities` 之前，既不改变 `app.css` 内部规则顺序与优先级，又让新组件可预测地覆盖旧类；旧组件迁移后删除对应 legacy 规则。
- **备选**：保留纯 CSS、按 shadcn 结构手抄组件（会失去 shadcn 的官方更新与源码一致性，且每组件仍需重写样式）；引入完整 Tailwind + Preflight 再逐条修补回归（改动面大，违背视觉不变）。

### D2 全局 token 是唯一视觉源，shadcn 变量一次性映射

- **选择**：新增 `src/styles/ui-theme.css` 作为唯一全局控制面，在 `@theme inline` 中把 shadcn 语义变量映射到既有 token，例如 `--color-background: var(--role-canvas)`、`--color-card/popover: var(--role-surface)`、`--color-primary: var(--role-primary)`、`--color-primary-foreground: var(--role-on-primary)`、`--color-secondary/muted: var(--role-surface-muted)`、`--color-muted-foreground: var(--role-text-muted)`、`--color-accent: var(--role-primary-soft)`、`--color-border: var(--role-line)`、`--color-input: var(--role-line-strong)`、`--color-ring: var(--role-primary)`、`--color-destructive: var(--role-danger)`、`--color-notice: var(--role-notice)`；`--radius` 继续引用既有 `--radius`，字体引用 `--font-ui` / `--font-reading`。同时定义少量组件级全局变量（控件高度、内边距、焦点环宽度、浮层阴影引用、过渡时长），供变体统一引用。
- **理由**：`--role-*` 已承接明暗主题与语义角色稳定性的全部约束；映射一次后，所有 shadcn 组件只写 `bg-background`、`border-border`、`text-destructive` 等语义类，不感知具体色值。主题扩展或配色调整只需改 token 文件，所有组件实例与主题自动跟随，满足"组件全局可控"和"不过多硬编码"。
- **禁止项**：组件层与业务层不得使用 Tailwind 调色板类（`bg-zinc-*`、`text-slate-*`）、任意值颜色（`bg-[#...]`、`border-[var(...)]` 绕开语义）、原始色值字面量与除 token 文件外的 `rgb()/hsl()`；圆角、间距同样只经语义 token 与变体，不在调用处写死。`prefers-reduced-motion` 通过共享 token/工具类统一覆盖，沿用既有近似瞬时的约束。
- **备选**：直接把 shadcn 默认 `:root` 的 oklch 变量覆盖成新调色板（会形成与 `--role-*` 平行的第二套色板，后续主题切换容易漂移）。

### D3 组件层结构与全局可控接口

- **选择**：
  - `src/components/ui/` 存放 shadcn/ui 官方源码组件（Dialog、AlertDialog、Tabs、Button、Input、Label、Separator、ContextMenu、Sonner 等）及 `index.ts` 统一出口；业务组件只从 `@/components/ui` 导入。
  - 每个基础组件的视觉变体用 `cva` 集中声明在组件文件顶部（如 `buttonVariants`、`dialogContent` 的尺寸与动效），尺寸、颜色角色、状态只允许通过 `variant` / `size` 等语义属性选择；业务不允许新增局部样式表或复制基础组件结构。
  - 基础组件保持 shadcn 的 `data-slot` 标识与 `className` 扩展口。`className` 仅用于外部布局（宽度、位置、间距编排等不改变视觉语言的需求）；需要全局样式调整时改 token 或组件层定义，一次生效。
  - 组件层附带轻量说明文档（`src/components/ui/README.md`）记录全局控制入口、允许的扩展方式与禁止项，供后续功能与评审对照。
- **理由**：shadcn/ui 本身就是"源码在仓库内"的分发方式，集中到一个目录并保留统一出口后，组件行为与外观的调整面唯一且可审查；`data-slot` 与变体属性让业务不依赖类名细节，局部扩展不污染其他实例。这与 `ui-component-baseline` 的"同类控件不得各自实现一套"一致。
- **备选**：把 shadcn 组件散落在业务目录（全局调整需逐个寻找）；或包一层二次封装（会增加与 shadcn 官方组件的偏差与重复 API）。

### D4 迁移清单与行为保持

- **选择**（按顺序、小步替换，每步保留现有测试并补充断言）：
  1. **Toast**：`ToastHost` 改由 shadcn Sonner 组件承载，`src/lib/toast.ts` 的模块级 `notify()` API 保持不变；在 App 根挂单个 Toaster，toast 位置、时长、样式与语义色统一在组件层与 token 配置。Sonner 的 Portal、堆叠与 `data-sonner-toast` 属性由组件层接管，动效受既有减少动态效果约束。
  2. **ContextMenu**：新增 shadcn `context-menu` 组件，替换 `DocumentView` 与 `WorkspaceTree` 中直接引用的 `@radix-ui/react-context-menu` 与 `.menu-*` 类；菜单条目、克制清单、选区保持与键盘行为不变。
  3. **Tabs**：以 shadcn Tabs（Radix Tabs）实现 `src/components/Tabs.tsx` 的既有受控 API（`tabs` / `activeId` / `onChange` / 方向），供设置面板与文档视图使用；保留现有 `role`、键盘导航与仅挂载当前面板的行为，测试选择器继续基于角色。
  4. **Dialogs / AlertDialog**：`ConflictDialog`、`UnsavedChangesDialog` 使用 AlertDialog 语义（破坏性确认），`SettingsDialog`、`WorkspacePicker` 使用 Dialog。共用组件层统一的遮罩（`--role-scrim`）、浮层背景（`--role-surface`）、圆角、阴影与短促 `data-state` 过渡；保留现有 `aria-modal`、标题关联、Esc/遮罩关闭语义与稳定性约束（`dialog-stability.test.ts`、`SettingsDialog` 固定高度与宽度框架），关闭时需要确认的流程继续阻止误关闭。
  5. **原生控件**：`AiModelPanel` 的 `<select>` 与各输入框保持原生元素，仅用组件层的语义类与 token 统一外观；不迁移为组合框。
- **理由**：迁移顺序从全局单例（Toast）到浮层（菜单/Tabs/Dialog），影响面逐步扩大且每步可独立回滚；既有测试多基于可访问角色，正适合验证 Radix/shadcn 的语义等价性。对原生控件的克制避免与 `ui-component-baseline` 冲突，也降低行为回退风险。
- **备选**：一次性替换所有组件与样式（无法定位视觉/行为回归来源）；连同阅读区与原生控件全部替换（超出收益且违反既有基线）。

### D5 自动校验与测试

- **选择**：新增前端静态约束测试（与 `tests/visual-style.test.ts` 同风格，纳入 Vitest，从而被 `verify:quick` 前端切片执行）：
  - 扫描 `src/`（排除 token 定义区与 `src/components/ui/` 内的 token 引用白名单），禁止原始色值、Tailwind 调色板类、任意值颜色/圆角/间距类；
  - 禁止 `src/components/`（除 `ui/` 外）与 `src/App.tsx` 直接从 `@radix-ui/*`、`sonner` 等第三方 UI 包导入；
  - 校验 `ui-theme.css` 中 shadcn 语义变量均间接映射到 `--role-*` 或共享 token，且明暗主题下保持角色一致（结合现有对比度测试）。
  - 迁移后的 Dialog/Tabs/Toast 行为由既有 RTL 测试继续覆盖，并补充焦点归还、Esc、键盘导航与 Toast 语义的新断言。
- **理由**：仅靠约定会随时间漂移，而项目已有静态扫描测试先例；Vitest 门禁天然覆盖所有前端改动，不增加额外工具链。

## Risks / Trade-offs

- [跳过 Preflight 导致 shadcn 组件缺少 Tailwind 默认基础样式（如边框默认色、占位符颜色）] → 在自有 `@layer base` 中补最小基础规则，仅覆盖组件层需要且与既有样式兼容的属性，并以 dev 模式逐组件目视核对。
- [既有 `app.css` 未分层会压过 Tailwind 工具类] → 按 D1 统一放入 `legacy` 层并声明层顺序；迁移组件后删除对应 legacy 类，防止两套样式并存。
- [Radix Dialog 的 Portal/滚动锁/焦点陷阱与现有手写模态行为有细节差异] → 以 `dialog-stability.test.ts` 与设置面板既有测试为回归基线；关闭动画使用 token 化短促过渡，禁止引入布局位移或闪烁。
- [Sonner 默认样式与行为偏离现有轻量 toast] → 把 Sonner 的视觉变量全部映射到既有 token，并保持 `notify()` 模块 API 与时长约定；若外观不可控则在组件层重置其样式变量而不用业务层补丁。
- [现有直接依赖的 Radix 版本与 shadcn 拉入的版本重复] → 统一由组件层所需包管理，移除重复且不再直接使用的 `@radix-ui/react-toast` / `@radix-ui/react-context-menu` 依赖（ContextMenu 仍被 shadcn 组件间接使用）。
- [token 映射遗漏导致回退到库默认中性色] → 静态校验禁止调色板类并检查组件层不出现未映射颜色类；迁移后明暗主题下目视与对比度测试双重验证。

## Migration Plan

1. **基础设施**：安装 Tailwind v4 及 Vite 插件、shadcn 所需的 Radix/CVA/cn 依赖；配置路径别名、`components.json`、`cn()`、layer 入口与 `ui-theme.css` token 映射；此时不改任何界面。
2. **组件基线**：按需加入 shadcn Button、Input、Label、Separator、Dialog、AlertDialog、Tabs、ContextMenu、Sonner 组件到 `src/components/ui/`，并补充组件层说明。
3. **迁移**：依次迁移 Toast → ContextMenu → Tabs → Dialog/AlertDialog，每步运行相关 RTL 测试并保留旧样式直到该组件行为与视觉验证通过，再删除对应 legacy 样式。
4. **约束固化**：加入无硬编码与来源唯一静态测试，清理未使用依赖与 legacy 规则。
5. **验证**：`npm run verify:quick`（typecheck、Vitest、ESLint）通过；`npm run tauri dev` 下逐主题检查视觉连续性与交互；确认阅读区、排版、字体设置与既有主题行为未变。
6. **回滚**：各迁移步骤相互独立，可回退该组件到旧实现与旧样式；基础 token 映射与层结构不改变既有视觉，若判定组件层不可接受可移除新增依赖与 `components/ui/`，恢复 `app.css` 原状。
