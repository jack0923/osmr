# UI 组件层（shadcn/ui）

本目录是应用内交互困难型控件的唯一来源：Dialog、AlertDialog、Tabs、ContextMenu、Toast（Sonner），以及按钮、输入、标签与分隔线的基础实现。源码内化在仓库中，遵循 shadcn/ui 的 `data-slot` 与 `className` 约定，但视觉只使用既有 `--role-*` 语义 token。

## 全局控制入口

- **主题与 token**：`src/styles/ui-theme.css` 是唯一的全局主题控制面。shadcn 语义变量（`--color-background`、`--color-primary`、`--color-border` 等）一次性映射到 `src/styles/app.css` 中的 `--role-*`；控件高度、圆角、阴影、焦点、过渡与密度 token 也集中在这里。
- **分层与顺序**：`src/styles/index.css` 声明 `theme, base, legacy, utilities`，不导入 Tailwind Preflight；`app.css` 整体位于 `legacy` 层，组件工具类位于 `utilities` 层。既有明暗主题只通过 `app.css` 的 token 覆盖切换，`ui-theme.css` 不定义第二套色板。
- **调整方式**：统一改变主色、圆角、密度或浮层层次时，修改 `src/styles/app.css` 的 `--role-*` / `--radius` 或 `src/styles/ui-theme.css` 的组件 token；统一改变某类控件外观时，修改本目录对应组件的 `cva` 变体定义。所有实例自动跟随。

## 语义变体与受控扩展

- 业务组件从 `@/components/ui` 导入，按语义选择变体：例如 `Button` 使用 `variant="primary"` / `"danger"` / `"ghost"` / `"link"`，`Toast` 使用 `toastVariants({ kind: "success" | "danger" })`。
- 基础组件保留 `data-slot` 标识与 `className` 扩展口；`className` 仅用于外部布局（宽度、位置、间距编排等不改变视觉语言的需求）。局部扩展不得改写全局 token 或其他实例。
- 原生语义控件（`<select>`、原生输入与按钮）保持原生元素；仅使用组件层导出的语义变体或类名统一外观。`AiModelPanel` 等服务商/模型选择保持原生 `<select>`，不替换为组合框。

## 禁止项（自动校验拦截）

- 禁止在业务组件与 `src/components/ui/` 写原始颜色值（`#hex`、`rgb()/hsl()`）、Tailwind 调色板类（`bg-zinc-*`、`text-slate-*`）、任意值颜色/圆角/间距（`bg-[...]`、`rounded-[...]`、`p-[...]`）。
- 禁止在 `src/components/ui/` 之外直接导入 `@radix-ui/*`、`sonner` 等第三方 UI 原语；不得手写第二套浮层、菜单、对话框或 toast。
- 禁止为单个控件新增局部样式表或复制基础组件内部结构。需要扩展时优先补组件层变体或 token。

违规示例：

```tsx
// ❌ 原始色值与任意值
<button className="bg-[#0f766e] rounded-[3px] p-[13px]">保存</button>

// ❌ 绕过组件层直接引入 Radix
import * as Dialog from "@radix-ui/react-dialog";

// ✅ 使用组件层语义变体
<Button variant="primary">保存</Button>
```
