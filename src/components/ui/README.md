# UI 组件层（shadcn/ui）

本目录是应用内交互与展示控件的唯一来源：Dialog、AlertDialog、Select、Collapsible、Popover、Command、ToggleGroup/Toggle、Tabs、Badge、ContextMenu、Toast（Sonner），以及按钮、输入、文本域、标签、提示与分隔线的基础实现。源码内化在仓库中，遵循 shadcn/ui 的 `data-slot` 与 `className` 约定，但视觉只使用既有 `--role-*` 语义 token。

## 全局控制入口

- **主题与 token**：`src/styles/ui-theme.css` 是唯一的全局主题控制面。shadcn 语义变量（`--color-background`、`--color-primary`、`--color-border` 等）一次性映射到 `src/styles/app.css` 中的 `--role-*`；控件高度、圆角、阴影、焦点、过渡与密度 token 也集中在这里。
- **分层与顺序**：`src/styles/index.css` 声明 `theme, base, legacy, utilities`，不导入 Tailwind Preflight；`app.css` 整体位于 `legacy` 层，组件工具类位于 `utilities` 层。既有明暗主题只通过 `app.css` 的 token 覆盖切换，`ui-theme.css` 不定义第二套色板。
- **调整方式**：统一改变主色、圆角、密度或浮层层次时，修改 `src/styles/app.css` 的 `--role-*` / `--radius` 或 `src/styles/ui-theme.css` 的组件 token；统一改变某类控件外观时，修改本目录对应组件的 `cva` 变体定义。所有实例自动跟随。

## 语义变体与受控扩展

- 业务组件从 `@/components/ui` 导入，按语义选择变体：
  - `Button`：`variant="default" | "primary" | "danger" | "ghost" | "link" | "path" | "trigger" | "row"`，`size="default" | "inline" | "icon" | "path" | "trigger" | "row"`。旧 `.button`→`default`，`.button.primary`→`primary`，`.button.danger`→`danger`，`.button.ghost`→`ghost`，`.icon-button`→`ghost + icon`，`.link-button`→`link + inline`；路径、选择器入口与列表行分别使用对应组件层变体，`kbd` 快捷键样式由 `control-kbd` 统一提供。
  - `Alert`：`variant="default" | "destructive" | "notice" | "status"`，`size="default" | "banner" | "inline" | "plain" | "code" | "scan"`。错误横幅/块/行内错误用 `destructive`，提示用 `notice`，无框弱化状态用 `status`；`role="alert"` / `role="status"` 由调用处按语义传入，关闭或重试按钮仍使用 `Button`。
  - `Input`：`size="default" | "compact" | "find" | "picker" | "search"`；`Textarea`：`size="default" | "chat"`；`Label`：`variant="default" | "muted"`。输入控件仍渲染原生 `<input>` / `<textarea>` / `<label>`，多行输入最小高度由 `--textarea-min-height` 控制。
  - `Select`：基于 `@radix-ui/react-select`，`SelectTrigger` 提供 `size="default" | "compact" | "picker"`，支持 `SelectGroup` / `SelectLabel`、禁用项与受控值；弹出层宽度、层级、圆角与选中态由 `select-content-width` 和 `ui-theme.css` token 统一控制。
  - `Collapsible`：基于 `@radix-ui/react-collapsible`，`CollapsibleTrigger` 提供 `variant="default" | "strong"` 与 `tone="inherit" | "primary"`，内置 `ChevronDown` 指示图标并按 `data-state` 旋转；`CollapsibleContent` 承载展开内容，默认折叠与无障碍语义由 Radix 提供。
  - `ToggleGroup` / `Toggle`：基于 `@radix-ui/react-toggle-group` 与 `@radix-ui/react-toggle`，`layout="default" | "segment"` 与 `variant`/`size` 变体由 `toggle-segment-size` 等 token 驱动；单选取值分段控件（阅读宽度、原文/译文）使用 `ToggleGroup`，标准选中语义由 Radix 提供。
  - `Tabs`：`TabsList`/`TabsTrigger` 提供 `variant="default" | "bookmark"`，阅读视图书签使用 `bookmark` 变体及 `reading-tablist`/`bookmark-size` 布局工具。
  - `Badge`：`variant="default" | "secondary" | "destructive" | "outline" | "primary" | "primary-outline" | "notice" | "notice-outline" | "warning"`，`size="default" | "sm" | "xs"` 与可选 `dot` 指示点由 `badge-*` 工具和 `--role-*` token 驱动；模式、未保存/已保存及字体属性标记均使用 Badge。
  - `Popover` + `Command`：基于 `@radix-ui/react-popover` 与 `cmdk` 的官方 shadcn 组合框结构（`Popover`/`PopoverTrigger`/`PopoverContent` 与 `Command`/`CommandInput`/`CommandList`/`CommandEmpty`/`CommandGroup`/`CommandItem` 等）；浮层宽度与背景/边框/阴影、搜索框、列表高度、激活项与当前选中态分别由 `popover-width`、`command-*` 工具与 `--role-*` token 统一控制。
  - `Toast` 使用 `toastVariants({ kind: "success" | "danger" })`，保留 Sonner 标准布局、宽度与动效，仅通过 `ui-theme.css` 把底色、边框、文字、圆角与宽度映射到 `--role-*` 与 toast token。
- 业务组件不得自行拼装按钮、提示、输入框、下拉、折叠区、组合框、分段按钮、标签页、徽标或确认弹窗样式，也不得继续使用 legacy 类名（如 `.button`、`.icon-button`、`.link-button`、`.error-banner`、`.notice-banner`、`.settings-error`、`.picker-error`、`.yaml-error`、`.ai-chat-notice`、`.find-input`、`.ai-chat-input`、`.font-picker-popover`、`.font-picker-list`、`.font-picker-option`、`.font-picker-empty`、`.reading-bookmarks`、`.mode-badge`、`.dirty-badge`、`.saved-badge`、`.font-badge`、`.scan-status` 等）或手写 `role="tablist"`/`role="tab"`/`role="option"`/`role="listbox"` 控件；调整外观只能修改本目录组件变体或 `ui-theme.css` 的 token/全局工具。
- 基础组件保留 `data-slot` 标识与 `className` 扩展口；`className` 仅用于外部布局（宽度、位置、间距编排等不改变视觉语言的需求）。局部扩展不得改写全局 token 或其他实例。
- 业务代码不得直接出现 `<select>`、`<details>`、`<summary>`、`<button>`、`<input>`、`<textarea>` 等原生控件标签；组件层内部保留标准元素与可访问语义（如 `Select` 渲染 Radix 组合框、`Collapsible` 渲染按钮触发）。Markdown 阅读正文内的 `details` / `summary` 属于文档内容渲染，不在此限。

## 禁止项（自动校验拦截）

- 禁止在业务组件与 `src/components/ui/` 写原始颜色值（`#hex`、`rgb()/hsl()`）、Tailwind 调色板类（`bg-zinc-*`、`text-slate-*`）、任意值颜色/圆角/间距（`bg-[...]`、`rounded-[...]`、`p-[...]`）。
- 禁止在 `src/components/ui/` 之外直接导入 `@radix-ui/*`、`sonner` 等第三方 UI 原语；不得手写第二套浮层、菜单、对话框或 toast。
- 禁止为单个控件新增局部样式表或复制基础组件内部结构。需要扩展时优先补组件层变体或 token。

违规示例：

```tsx
// ❌ 原始色值与任意值
<Button className="bg-[#0f766e] rounded-[3px] p-[13px]">保存</Button>

// ❌ 业务代码裸写原生控件
<select value={value} onChange={onChange} />
<details><summary>更多</summary></details>

// ❌ 绕过组件层直接引入 Radix
import * as Dialog from "@radix-ui/react-dialog";

// ✅ 使用组件层语义变体
<Button variant="primary">保存</Button>
```
