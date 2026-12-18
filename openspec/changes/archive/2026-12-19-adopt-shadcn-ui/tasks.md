# Tasks

## 1. 基础接入与全局主题

- [x] 1.1 安装 Tailwind CSS v4 及 `@tailwindcss/vite`、`class-variance-authority`、`clsx`、`tailwind-merge` 与迁移所需 shadcn/ui 原语依赖；运行 `npm install` 与 `npm run typecheck` 验证依赖安装与类型检查通过
- [x] 1.2 在 `vite.config.ts`、`vitest.config.ts`、`tsconfig.json` 配置 `@/*` 路径别名，并创建指向统一样式入口的 `components.json`；用一次临时导入或配置测试验证 Vite、Vitest、TypeScript 三端别名解析一致
- [x] 1.3 建立分层样式入口（`theme, base, legacy, utilities`），跳过 Tailwind Preflight，将现有 `src/styles/app.css` 放入 `legacy` 层，并补齐组件所需的最小 base 规则；运行既有 `tests/visual-style.test.ts` 与 `npm run build` 验证既有视觉约束与构建不回归
- [x] 1.4 新增 `src/styles/ui-theme.css`，把 shadcn 语义变量（背景、前景、主色、提示色、危险色、边框、焦点环、圆角、字体、浮层阴影等）一次性映射到 `--role-*` 与既有共享 token，并定义控件高度、焦点环、过渡与减少动态效果等全局组件 token；运行 `npm run typecheck` 确认样式入口可被构建
- [x] 1.5 新增主题映射测试（如 `tests/ui-theme.test.ts`），校验 shadcn 语义变量均间接引用 `--role-*` 或共享 token、无未映射的原始色值，且明暗主题角色对应稳定；运行 `npx vitest run tests/ui-theme.test.ts` 验证通过

## 2. 组件层基线

- [x] 2.1 新增 `cn()` 工具与 shadcn/ui 组件源码：Button、Input、Label、Separator、Dialog、AlertDialog、Tabs、ContextMenu、Sonner，并建立 `src/components/ui/index.ts` 统一出口；运行 `npm run typecheck` 与 `npm run lint` 验证组件层可编译且规范通过
- [x] 2.2 核对组件层仅使用映射后的语义类与全局 token 表达颜色、圆角、边框、阴影、焦点与动效，保留 `data-slot` 与受控 `className` 扩展口，不出现调色板类或任意值颜色；运行静态检查与界面目视核对验证无默认库灰色主题泄漏
- [x] 2.3 编写 `src/components/ui/README.md`，说明全局控制入口（token 与基础组件）、语义变体用法、`className` 仅限布局扩展及禁止项；确认文档覆盖 token 调整、变体扩展与违规示例

## 3. Toast 迁移

- [x] 3.1 以 shadcn Sonner 实现 `ToastHost`，保持 `src/lib/toast.ts` 的 `notify()` 模块接口、时长与成功/失败语义不变，透明处理 Portal、堆叠与减少动态效果；运行 `npx vitest run tests/toast.test.tsx` 并补充多 toast 与操作按钮断言验证通过
- [x] 3.2 移除 `@radix-ui/react-toast` 直接依赖与 legacy `.toast-*` 样式，确认无残留引用；运行 `grep` 检查无遗留引用并重跑 toast 测试验证通过

## 4. ContextMenu 迁移

- [x] 4.1 将 `DocumentView` 与 `WorkspaceTree` 中直接使用的 Radix ContextMenu 与 `.menu-*` 类替换为组件层 ContextMenu，保持既有条目清单、选区保持、键盘导航与 Escape 焦点回收；运行 `npx vitest run tests/reading-context-menu.test.tsx tests/tree-context-menu.test.tsx` 验证通过
- [x] 4.2 删除 legacy `.menu-*` 样式与直接 `@radix-ui/react-context-menu` 导入；运行搜索检查无残留并重跑菜单相关测试验证通过

## 5. Tabs 迁移

- [x] 5.1 以组件层 shadcn Tabs 重写 `src/components/Tabs.tsx` 内部实现，保持既有受控 API（`tabs`/`activeId`/`onChange`/方向）、仅挂载当前面板与键盘行为；运行 `npx vitest run tests/tabs.test.tsx tests/settings.test.tsx` 验证通过
- [x] 5.2 移除 `.tabs-*` legacy 样式并确认文档视图与设置面板无视觉跳变；运行相关组件测试与 `tests/visual-style.test.ts` 验证通过

## 6. Dialog / AlertDialog 迁移

- [x] 6.1 将 `ConflictDialog` 与 `UnsavedChangesDialog` 迁移为组件层 AlertDialog，保持既有 props、标题关联、`aria-modal`、Esc/遮罩行为与破坏性确认语义；补充并运行焦点归还与 Escape 行为测试验证通过
- [x] 6.2 将 `SettingsDialog` 与 `WorkspacePicker` 迁移为组件层 Dialog，保持固定宽度框架、默认分组、内容区滚动、焦点陷阱与关闭行为；运行 `npx vitest run tests/settings.test.tsx tests/workspace-picker.test.tsx tests/dialog-stability.test.ts` 验证通过
- [x] 6.3 删除已迁移组件对应的 legacy `.modal-*` 与重复对话框样式，确认无两套样式并存与无引用残留；运行 `npm run typecheck` 与相关测试验证通过
- [x] 6.4 确认 `AiModelPanel` 的原生 `<select>` 与输入控件保持原生元素，仅通过 token 语义类统一外观；运行 `npx vitest run tests/ai-model-panel.test.tsx` 验证原生交互与语义不变

## 7. 约束固化与整体验证

- [x] 7.1 新增静态约束测试（如 `tests/ui-kit-guard.test.ts`），禁止 `src/` 中原始颜色值、Tailwind 调色板类、任意值颜色/圆角/间距，禁止业务组件与 `App.tsx` 直接导入第三方 UI 包，校验交互控件来源唯一；运行该测试验证违规样例会被拦截且当前代码通过
- [x] 7.2 清理不再使用的直接依赖与 legacy 样式，确认 `package.json`/锁文件一致且构建通过；运行 `npm run build` 验证通过
- [x] 7.3 运行 `npm run verify:quick` 确认前端切片（typecheck、Vitest、ESLint）全部通过，并在 `npm run tauri dev` 下逐项目视检查浅色/深色主题、减少动态效果、阅读区排版与各迁移控件无闪烁或布局位移

## Workflow follow-up

- 实现完成并通过项目评审后，归档本 change，确保 spec delta 合入主 spec。
