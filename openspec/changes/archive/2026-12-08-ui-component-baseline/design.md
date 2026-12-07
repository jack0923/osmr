# Design

## Context

前端为 React 19 + 纯 CSS（`--role-*` 语义 token）+ lucide-react 图标，无任何组件库（参见 proposal.md 的 Why）。现有实现：`DocumentView.tsx` 内联复制反馈 badge（2s 自消）、目录树虚化列表（每行 `role="treeitem"`）、`main.tsx` 全局挂载点、CodeMirror 6 编辑器（`MarkdownEditor.tsx`）。npm registry 当前可访问。

## Goals / Non-Goals

**Goals:**

- 行为层引入稳定、React 19 就绪的无头原语库，且只承载交互语义，不携带任何视觉样式
- toast 服务成为全局瞬态反馈的唯一通道（复制反馈为首个接入方）
- 应用自有上下文菜单体系替代原生菜单，键盘交互与 ARIA 语义由库保证

**Non-Goals:**

- 不迁移既有 dialog / combobox / 焦点陷阱（SettingsDialog、FindBar、FontPicker 等保持现状）
- 不替换"已保存"badge（仍属编辑流程内联反馈，非全局瞬态提示）
- 不引入 Tailwind 或任何视觉框架；CSS 与 token 体系不动

## Decisions

### D1 行为库选 Radix 经典包（否决 Base UI RC）

- **选择**：`@radix-ui/react-toast@1.3.3` + `@radix-ui/react-context-menu@2.4.3`（内部依赖 `@radix-ui/react-menu`）。
- **理由**：Base UI（`@base-ui-components/react`）当前为 1.0.0-rc.0，未出稳定版——对一个以防漂移为立身之本的产品，把尚在 RC 的 API 固化为基线与原产品哲学相悖；Radix 经典包全部稳定、逐包独立版本化、peer 依赖明确支持 React 19。本 change 所需的 Toast / ContextMenu 是 Radix 最成熟的组件，且这是 Base UI 同一团队的上一代产品，未来切换时行为模型同源。
- **备选**：Base UI（战略未来，待 1.0 稳定后单独评估）；React Aria Components（语义最强但自带样式体系、主张重，与"视觉自持"冲突）。

### D2 全局屏蔽用 DOM 层 `contextmenu` preventDefault

- **选择**：`main.tsx` 渲染前注册 `document.addEventListener("contextmenu", e => e.preventDefault())`（冒泡阶段）。
- **理由**：WebView2 的原生菜单是 Chromium 内置菜单，DOM 层 preventDefault 即可抑制（Chromium 行为）；无需 Rust 侧改动。冒泡阶段注册保证 Radix ContextMenu.Trigger 自身的处理器（元素级）先于它执行，两者不互相干扰——Radix 内部本就会对自家菜单 preventDefault。
- **备选**：Tauri/WebView2 配置级禁用（无内置开关）；捕获阶段全局拦截（会先于触发器执行，风险更高）。

### D3 toast 服务采用模块级单例接口，而非渗透式 Provider Context

- **选择**：`src/lib/toast.ts` 暴露 `notify({ kind: "success" | "danger", message })` 模块级接口，内部通过订阅把消息推给挂在 App 根的单个 `ToastHost`（Radix `Toast.Provider` + `Toast.Viewport`）。
- **理由**：toast 调用点可能是纯函数链路（如 `copyText` 之后的反馈），模块级接口是低侵入的最小表面积，符合"低交互表面积"哲学；避免每个组件都接入 toast context。对接 RTL 测试也更直接。
- **备选**：React Context + `useToast()` hook（每个调用点接入 provider，侵入面更大）。

### D4 树行右键挂 Radix ContextMenu，不改动既有选择语义

- **选择**：`WorkspaceTree` 中每个虚化行（可视范围内约几十个）包一个 `ContextMenu.Root`（`Trigger` 即 tree-row），菜单项"复制文件名 / 复制目录名"调用既有 `copyText`（`src/lib/clipboard.ts`）并走 D3 的 toast。
- **理由**：右键**不改变**当前选中行，菜单作用对象即被右键的行的名称；树行的左键切换/选中与 Enter 行为保持原样，右键只新增一条入口。ContextMenu 自带 menu/menuitem 语义、方向键导航、Escape、焦点回收与指针定位。
- **备选**：单一 Root + 动态 target（Radix 无轻量 delegate 模式，虚拟化列表下每行一个 Root 已足够，可视行数小）。

### D5 阅读区按形态分两种菜单

- **阅读态**：`readonlyRef` 容器包 `ContextMenu.Root`，条目复制 / 全选。复制用 `navigator.clipboard.writeText(window.getSelection()?.toString())`（有选区时启用）；全选用 `window.getSelection().selectAllContents(container)`。
- **编辑态**：在 `MarkdownEditor` 外层 wrapper 包 `ContextMenu.Root`，条目剪切 / 复制 / 粘贴 / 全选，动作经 CodeMirror view 执行对应编辑命令（获取/设置选区、读写剪贴板），保证与编辑器内部状态一致而非直接操作 DOM。
- **理由**：全局屏蔽原生菜单后编辑态若无替代菜单即功能回退；克制清单外不加任何条目。菜单不由得左键打开，用 ContextMenu（指针定位）而非 DropdownMenu（触发元素定位）。

### D6 菜单与 toast 视觉全部落在 token 体系

- **选择**：新建 `.menu-*` / `.toast-*` CSS 类，颜色仅使用 `--role-*` token（危险色失败、提示色也不越界——成功为中性 surface + 文字），动效用 Radix `data-state` 驱动短促过渡，并加 `prefers-reduced-motion` 近瞬时覆盖；菜单项 `cursor: pointer`（符合 cursor-semantics），焦点走既有 focus ring。
- **理由**：满足 spec 中"控件视觉必须出自应用 token 体系"与 `visual-style` 一体生效的约束；Radix 完全不带样式，不会带入任何视觉污染。

## Risks / Trade-offs

- [全局屏蔽与 Radix 触发器冲突] → 冒泡顺序天然无冲突；实现后手测 + 测试验证"树/阅读区右键仍能弹出自有菜单、其他位置右键无任何菜单"。
- [WebView2 在 DOM 层之外弹原生菜单的残余可能] → 若在选区上右键仍见原生菜单，在 Rust 层补充拦截的兜底调研才启动（当前无已知案例；dev 环境验证为准）。
- [CodeMirror 编辑命令从菜单触发的复杂度] → 只做四个命令的最小映射（键位命令或直接 view.dispatch），不做通用命令引擎。
- [多个 Radix Provider 与 React StrictMode 双挂载] → toast 服务单例宿主为唯一挂载点，服务侧兼容 Provider 卸载重建。
- [Tree 每行一个 Root 的实例量] → 虚拟化保证同时仅几十个实例；若基准显示树滚动退化，回落方案为单 Root + 位置计算，另行评估。

## Migration Plan

纯前端新增依赖 + 局部替换，无数据迁移。回滚：移除两依赖、还原 `DocumentView` 复制反馈、删除全局屏蔽三行即可，应用其余部分不受影响。