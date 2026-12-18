# Tasks

## 1. shadcn MCP 边界核实与协作规范

- [ ] 1.1 通过 MCP 核实 `@shadcn` 为内置 registry：显式传 `registries: ["@shadcn"]` 可用，`components.json` 不得写入 `@shadcn`（会被判为覆盖内置注册表）；确认当前 `style: "new-york"`、别名与 CSS 路径保持有效且 MCP 查询无需修改 `components.json`；验证方式：通过 MCP `list_items_in_registries`/`search_items_in_registries` 成功列出并检索官方条目，`components.json` 未被写入内置 registry 键
- [ ] 1.2 用 MCP `get_item_examples_from_registries`/`view_items_in_registries`/CLI `npx shadcn@latest view` 获取并核对现有组件与新增组件（Button、Alert、Badge、Input、Dialog、Field、Empty、Item、Tooltip、ScrollArea、Kbd、Spinner、InputGroup 等）的官方 `new-york-v4` 结构与示例，记录官方 import/依赖/状态属性差异；验证方式：探查结论与源码样本记录完整，后续组件实现可逐项对照
- [ ] 1.3 在 `src/components/ui/README.md` 记录 MCP 实际能力（7 个工具、无 prompts/resources、审计清单 6 项）、内置 `@shadcn` 显式调用方式、registry 分区（ui/style/lib/hook/theme/font）与不采用官方主题/字体/无关 blocks 的理由、组件内化与审计流程；验证方式：文档内容与实际 MCP 输出/源码一致，后续任务按该流程执行

## 2. 依赖与主题基线切换到官方 v4

- [ ] 2.1 将 12 个 `@radix-ui/react-*` 依赖替换为单一 `radix-ui`（移除旧依赖，更新 lockfile），把 `src/components/ui/*.tsx` 全部改为官方导入方式（`import { Dialog as DialogPrimitive } from "radix-ui"`、`Slot.Root`）；验证方式：`package.json`/lockfile 无 `@radix-ui/react-*` 直接依赖，`npm run typecheck` 与 `npx vitest run tests/ui-theme.test.ts tests/ui-kit-guard.test.ts tests/dialog-behavior.test.tsx` 通过
- [ ] 2.2 引入官方样式基线：添加 dev 依赖 `tw-animate-css` 与 `shadcn`，按官方 `index`/`style` 条目在 `src/styles/index.css` 导入 `tw-animate-css` 与 `shadcn/tailwind.css`（保持跳过 Preflight、分层顺序与 `@source` 边界），补齐 `ui-theme.css` 的官方主题词表映射（`--radius-sm/md/lg/xl`、`--shadow-xs/sm/md/lg/xl`、`--tracking-*`/`--text-*`/`--font-*` 等），删除自写 overlay/dialog/menu keyframes 并改用官方进入/退出动画类；验证方式：`npm run build` 通过，`tests/ui-theme.test.ts` 断言无 Preflight/主题映射不漂移，减少动态效果测试仍生效
- [ ] 2.3 校准动画与主题下的视觉约束：检查官方动画类在弹窗/菜单/浮层上的时长、缩放与减少动态效果表现，必要时在组件层收窄为淡入淡出并写入文档；验证方式：`npx vitest run tests/visual-style.test.ts tests/dialog-stability.test.ts tests/ui-theme.test.ts` 通过，明暗主题下无角色互换或对比度回归

## 3. 现有组件对齐官方 v4 API 与语义清理

- [ ] 3.1 按官方 `new-york-v4` 结构逐个对齐 20 个现有组件的 `data-slot`/`data-variant`/`data-size`、`Slot.Root` `asChild`、`aria-invalid`、`focus-visible` ring、图标自适应尺寸、官方子组件与类型签名，保留项目必要的稳定高度/焦点归还扩展并记录理由；验证方式：`npm run typecheck` 与相关组件/RTL 测试通过，组件差异与保留的扩展在 README 有记录
- [ ] 3.2 收敛 Button/Badge/Label/Input/Textarea/Select 变体与尺寸到官方 API + 最小语义/密度 token：Button 改为 `default/outline/secondary/ghost/destructive/link` + 官方尺寸档，删除 `path/trigger/row`；Label 删除 `muted`；Input/Textarea/Select 删除 `find/picker/search/chat` 等业务命名尺寸并通过官方基础/布局组合/Token 表达；Badge 对齐官方变体 + `asChild` 并把圆点改为组件层组合而非私有 CSS；迁移全部业务调用点；验证方式：相关 RTL 测试（find/font/settings/ai-model/workspace/document）与 `npm run verify:frontend` 通过
- [ ] 3.3 语义化清理 Alert 滥用：字段说明与错误改由 `FieldDescription`/`FieldError`（自带 `role="alert"`），静态提示/隐私说明/弱化状态改排版文本，真实错误/提示横幅与扫描/回答/翻译状态条保留 Alert；删除 `status/banner/inline/plain/code/scan` 等非官方尺寸与 `asChild` 行内文本模拟，保留 `default/destructive/notice` 语义并写入文档；验证方式：`npx vitest run tests/settings.test.tsx tests/ai-model-panel.test.tsx tests/workspace-picker.test.tsx tests/translation-view.test.tsx tests/ai-chat-dialog.test.tsx tests/yaml-view.test.tsx` 通过
- [ ] 3.4 对齐 Dialog/AlertDialog/Tabs/ToggleGroup/Collapsible/ContextMenu/Command/Popover/Sonner 的官方结构/API，保留项目固定头尾/稳定高度/焦点归还与阅读书签等必要语义扩展；Sonner 沿用现有主题来源不引入 `next-themes`，通过 CSS 变量与 token 收敛覆盖样式并记录偏差；验证方式：`npx vitest run tests/dialog-behavior.test.tsx tests/dialog-stability.test.ts tests/tabs.test.tsx tests/reading-width-control.test.tsx tests/translation-control.test.tsx tests/context-menu-guard.test.ts tests/tree-context-menu.test.tsx` 通过

## 4. 新增官方组件内化与业务迁移

- [ ] 4.1 新增组件层 `tooltip.tsx`（官方 Tooltip，由 `radix-ui` 提供）与 `TooltipProvider` 接入 App 根；将交互控件（`FindBar` 图标按钮、`DocumentView` 保存/复制路径按钮、`App` 查找按钮、`TranslationControl` 翻译按钮、`WorkspacePicker` 行按钮等）的 `title` 迁移为 Tooltip 并保留 `aria-label`；不可聚焦静态截断文本仅保留 `title` 作补充或按文档评估树行嵌套组合；验证方式：新增/更新 Tooltip 行为测试（悬停/聚焦显示、Escape 关闭、可访问名称、嵌套 asChild 无焦点冲突）与相关 RTL 测试通过
- [ ] 4.2 新增组件层 `kbd.tsx`（官方 Kbd/KbdGroup，token 化样式），替换 `App` 中裸 `<kbd>` 与 `.control-kbd` 用法并支持 Tooltip 内反色规则；验证方式：快捷键渲染测试通过，`tests/ui-kit-guard.test.ts` 拦截裸 `<kbd>` 样例通过
- [ ] 4.3 新增组件层 `spinner.tsx`（官方 Spinner），替换 `App`、`AiChatDialog`、`WorkspacePicker`、`EmptyState` 中旋转图标并删除 `.spinner` 样式；在已有状态文字的 Alert 内对 Spinner 设 `aria-hidden` 避免重复播报；验证方式：扫描/问答/加载状态相关 RTL 测试与减少动态效果测试通过
- [ ] 4.4 新增组件层 `empty.tsx`（官方 Empty 组件族），将 `EmptyState` 改为薄封装，保留 `kind`→图标/加载/错误映射、`role="status"`、操作入口与标题语义（`role="heading"`/`aria-level` 或受控扩展）；验证方式：空态/加载/错误/提示态 RTL 测试（`last-document-restore`、工作区、`document-loading` 等相关用例）通过
- [ ] 4.5 新增组件层 `field.tsx`（官方 Field 组件族，依赖 label/separator），迁移 `AiModelPanel`、`SettingsDialog`、`WorkspacePicker` 表单与 `FontPicker` 字段组织，正确设置 `data-invalid`/`aria-invalid`/`aria-describedby`；验证方式：`npx vitest run tests/settings.test.tsx tests/ai-model-panel.test.tsx tests/workspace-picker.test.tsx` 通过，错误播报/标签关联断言补充通过
- [ ] 4.6 新增组件层 `item.tsx`（官方 Item 组件族），迁移 `WorkspacePicker` 最近使用与连接列表为 `ItemGroup`/`Item` 组合，保留选中态、悬停操作、删除按钮可访问名称与行内错误展示；验证方式：`npx vitest run tests/workspace-picker.test.tsx` 通过，列表交互与确认流程不变
- [ ] 4.7 新增组件层 `scroll-area.tsx`（官方 ScrollArea/ScrollBar，由 `radix-ui` 提供），迁移 `DialogBody`、`WorkspacePicker` body、`AiChatDialog` 消息区、设置更新说明与许可全文等内部滚动；暴露 viewport ref/滚动方法，处理 Viewport 内部包裹对 flex/grid 子项与滚动恢复的影响；验证方式：RTL 测试覆盖滚动容器结构、隐藏视图位置保持、子项布局与弹窗宽度稳定，`npx vitest run tests/dialog-stability.test.ts tests/ai-chat-dialog.test.tsx tests/settings.test.tsx tests/workspace-picker.test.tsx` 通过
- [ ] 4.8 评估官方 `input-group.tsx`（查找栏输入+按钮组合）与 `button-group.tsx` 的使用收益，仅在减少自写布局且不破坏可访问/交互语义时内化并迁移，否则将评估结论写入组件层 README；验证方式：评估结论有记录，若采用则 `npx vitest run tests/find.test.ts` 等相关测试通过

## 5. 图标、样式边界与硬编码清理

- [ ] 5.1 图标 token 化：在 token 区增加 `--icon-stroke` 等图标 token，组件层/基础层对统一 lucide 图标声明默认描边，删除业务中 31 处 `strokeWidth={1.5}` 与 35 处数字 `size` 属性，改用组件层图标尺寸规则或 `size-*` 工具，保留装饰性 `aria-hidden` 与图标按钮可访问名称；验证方式：`npx vitest run tests/ui-icons` 相关测试与视觉样式测试通过，业务代码无硬编码 `strokeWidth`/数字 `size`，`ui-kit-guard` 违规样例被拦截
- [ ] 5.2 删除 `src/styles/app.css` 中业务 UI 视觉规则（约 100 个 `empty-*`/`settings-*`/`font-picker-*`/`picker-*`/`ai-chat-*`/`find-*`/`tree-*`/`brand-*`/`document-header/actions/title`/`sidebar-*` 等类），只保留 token、基础重置与文档内容白名单（Markdown/YAML/CodeMirror/查找高亮），布局改用业务 JSX 标准 Tailwind 工具；验证方式：`npm run build` 通过，`app.css` 类选择器与行数显著下降，阅读/编辑/查找高亮无布局位移
- [ ] 5.3 将 `app.css` 文档内容区残留的颜色/阴影/圆角/字号/动效与重复尺寸字面量全部抽为 token，补齐布局几何与内容排版 token，并清理 `ui-theme.css` 中重复/未使用工具类、组件私有工具仅组件层使用、简化 Sonner 覆盖规则、将目录树高度与缩进常量统一为 token/共享常量；验证方式：`npx vitest run tests/ui-theme.test.ts tests/visual-style.test.ts` 通过，token 区之外无越界字面量，CSS/JS 目录树常量一致
- [ ] 5.4 清理业务组件中遗留的业务视觉类名、组件层私有工具类（`dialog-pinned`/`dialog-hint`/`tabs-grid`/`field-narrow` 等）与静态内联样式，仅保留布局 Tailwind 类与目录树虚拟化的动态几何 `style`；验证方式：`grep`/守卫扫描显示 `src/App.tsx` 与 `src/components/`（除 `src/components/ui/`）无业务视觉辅助类/私有工具类，`npm run typecheck` 通过
- [ ] 5.5 扩展 `tests/ui-kit-guard.test.ts`：分域扫描 token 区、文档内容白名单、组件层与业务层，拦截 token 区外原始颜色/圆角/阴影/字号/动效/尺寸字面量、业务视觉类选择器、组件层私有工具类业务使用、裸 `<kbd>`、交互控件仅用原生 `title`（静态非交互白名单）、逐图标 `strokeWidth`/数字 `size`、业务层导入 `radix-ui`/`@radix-ui/*`/`sonner`/`tw-animate-css`，以及 `components.json` 写入内置 registry 键；加入各类违规样例并验证 `npx vitest run tests/ui-kit-guard.test.ts` 通过
- [ ] 5.6 迁移测试与文档：将 `ai-chat-*`/`picker-*` 等私有类查询改为 `data-slot`/角色/可访问名称/`data-testid`；重写 `tests/dialog-stability.test.ts` 为组件结构/行为契约（保留高度/宽度 token 与固定头尾/内部滚动/宽度稳定断言）；更新 `tests/ui-theme.test.ts`、`tests/visual-style.test.ts`、受影响 RTL 与 `src/components/ui/README.md`（最终组件清单、官方变体、保留扩展与偏差、禁止项、MCP 流程）；验证方式：`npx vitest run tests/ui-theme.test.ts tests/visual-style.test.ts tests/dialog-stability.test.ts` 及相关 RTL 全部通过，文档与实现一致

## 6. 整体验证与视觉核对

- [ ] 6.1 运行 `npm run verify:frontend` 与 `npm run build` 确认类型检查、单测、lint 与生产构建通过；执行 MCP `get_audit_checklist` 六项并记录结果；对比并记录关键指标（app.css 行数与类数量、token 区外字面量数量、ui-theme `@utility` 数量、Radix 直接依赖数量、图标硬编码属性数量、私有类测试引用数）的清理前后值
- [ ] 6.2 在开发窗口（或可用运行环境）逐页目视核对浅色/深色/减少动态效果下的欢迎空态、目录树、阅读/编辑/问答、查找栏、设置五 tab、工作区弹窗与模型配置，确认仅出现可接受的小幅外观变化，无语义色角色、阅读纸面、弹窗高度/宽度稳定、焦点归还、闪烁/布局位移与减少动态效果回归；无法人工查看时如实记录限制与已执行的自动验证

## Workflow follow-up

- 归档该变更并同步主 specs（`ui-component-kit`、`ui-component-baseline`、`ui-icons`）。
