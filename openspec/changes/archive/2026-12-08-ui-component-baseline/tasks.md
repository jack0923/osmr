# Tasks

## 1. 依赖引入与原生菜单全局屏蔽

- [x] 1.1 安装 `@radix-ui/react-toast@^1.3.3` 与 `@radix-ui/react-context-menu@^2.4.3`，验证安装成功且 `package.json` 记录新依赖；安装失败按海外网络约定报告（不重试）。
- [x] 1.2 实现 `src/lib/context-menu.ts` 的 `installNativeContextMenuGuard()`（document 冒泡阶段 `contextmenu` preventDefault），在 `main.tsx` 渲染前调用；验证单测通过（jsdom 派发 contextmenu 事件后 `defaultPrevented` 为 true）。
- [x] 1.3 dev 窗口验证：查找输入框、编辑器、目录树、阅读区任意位置右键均无原生菜单，且 Ctrl+C/V/X 快捷键仍可用。

## 2. 全局 toast 服务与复制反馈试点

- [x] 2.1 实现 `src/lib/toast.ts` 模块级 `notify({ kind, message })` 服务与 `ToastHost`（Radix `Toast.Provider` + `Toast.Viewport`，挂在 App 根），验证服务单测通过（消息渲染、自动消失、成功后出现、失败带危险语义类）。
- [x] 2.2 编写 `.toast-*` 样式：仅用 `--role-*` token 与 `--shadow`，`data-state` 驱动短促过渡，`prefers-reduced-motion` 近瞬时；viewport 带 `aria-label="通知"`。验证：toast 出现/消失无位移闪烁（dev 目视 + reduced-motion 单测）。按用户反馈，viewport 定位于顶部居中，保证复制反馈即时可见。
- [x] 2.3 替换 `DocumentView.tsx` 路径复制反馈：删除 `copyFeedback` 状态、badge 与计时器，`handleCopyPath` 改调 `notify`（成功"已复制"、失败"复制失败"），"已保存"badge 保持原样；验证相关组件测试更新后全绿，dev 中点击路径出现 toast。

## 3. 目录树右键菜单

- [x] 3.1 `WorkspaceTree` 每个虚化行包 `ContextMenu.Root`（Trigger 即 tree-row），菜单项按行类型显示"复制文件名 / 复制目录名"，点击调 `copyText` + `notify`；右键不改变当前选中行；验证测试全绿（右键打开菜单、复制后剪贴板内容与 toast、选中行不变、菜单内方向键与 Escape、Escape 后焦点归还）。
- [x] 3.2 编写 `.menu-*` 样式（token、`cursor: pointer`、focus ring 可见、克制动效、reduced-motion），验证菜单视觉与既有体系一致且焦点清晰可见（dev 目视）。

## 4. 阅读区右键菜单

- [x] 4.1 阅读态：`readonlyRef` 容器接 `ContextMenu.Root`，条目"复制 / 全选"；复制作用于当前选区（无选区时禁用），全选作用于阅读区全部内容；验证测试通过（有/无选区两种状态下条目可用性、复制内容、选区保持）。
- [x] 4.2 编辑态：`MarkdownEditor` 外层 wrapper 接 `ContextMenu.Root`，条目"剪切 / 复制 / 粘贴 / 全选"，动作经 CodeMirror view 执行对应编辑命令（不直接操作 DOM）；无选区时剪切/复制禁用；验证测试通过（四个条目行为、禁用态、与编辑器状态一致）。

## 5. 集成验证

- [x] 5.1 语义与视觉一体核查：全局屏蔽 + 两个菜单的键盘语义、Escape 焦点回收、菜单项光标、reduced-motion 下无闪烁；覆盖不到的部分用 dev 手动清单确认并由用户桌面确认。
- [x] 5.2 `npm run verify:quick` 前端切片全绿（typecheck、前端测试、eslint、Vite 生产构建）。
- [x] 5.3 `openspec validate --change "ui-component-baseline"` 通过，并逐条对照 spec 的 9 个 requirement 确认实现覆盖。

## Workflow follow-up

- 评审通过后归档本 change（openspec archive）。
- 归档后 base-ui 1.0 稳定版跟进评估为独立事项，不阻塞本 change。