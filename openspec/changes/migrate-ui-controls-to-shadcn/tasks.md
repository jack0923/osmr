# Tasks

## 1. 组件层补齐

- [x] 1.1 新增 `src/components/ui/alert.tsx`（含 `Alert`、`AlertTitle`、`AlertDescription`，`cva` 定义 `default`、`destructive`、`notice`、`status` 语义变体，全部引用既有主题 token）；运行 `npx vitest run tests/ui-theme.test.ts tests/ui-kit-guard.test.ts` 与 `npm run typecheck` 验证通过
- [x] 1.2 新增 `src/components/ui/textarea.tsx` 并在 `src/styles/ui-theme.css` 补充多行输入所需全局 token（不写原始色值/任意值）；运行 `npm run typecheck` 与 `npx vitest run tests/ui-theme.test.ts` 验证通过
- [x] 1.3 完善 `src/components/ui/button.tsx` 的语义变体与尺寸组合，使 `.button`、`.icon-button`、`.link-button` 对应外观都由 `Button` 变体承担；在 `src/components/ui/index.ts` 导出 Alert、Textarea 等新组件；运行 `npm run typecheck` 与现有组件测试验证通过
- [x] 1.4 更新 `src/components/ui/README.md`，记录 Alert 语义变体、Textarea、Button 各变体映射与禁止在业务层补样式的规则；核对文档与组件实现一致

## 2. 按钮全量迁移

- [x] 2.1 将 `App.tsx`、`DocumentView.tsx`、`FindBar.tsx`、`FontPicker.tsx`、`TranslationControl.tsx`、`ReadingWidthControl.tsx`、`AiChatDialog.tsx` 中的原生按钮与 `.button`/`.icon-button`/`.link-button` 替换为组件层 `Button` 语义变体，保留原有 `aria-label`、禁用与点击行为；运行相关 RTL 测试验证通过
- [x] 2.2 将 `SettingsDialog.tsx`、`AiModelPanel.tsx`、`WorkspacePicker.tsx` 及剩余组件中的原生按钮替换为组件层 `Button`，图标与链接按钮使用对应 size/variant；运行 `npx vitest run tests/settings.test.tsx tests/ai-model-panel.test.tsx tests/workspace-picker.test.tsx` 验证通过
- [x] 2.3 从 `src/styles/app.css` 删除 `.button`、`.button.primary/.danger/.ghost`、`.button kbd`、`.icon-button`、`.link-button` 等 legacy 按钮规则（保留必要布局类），确认业务代码无 legacy 按钮类名残留；运行相关测试与 `tests/visual-style.test.ts` 验证通过

## 3. 内联提示迁移

- [x] 3.1 将 `App.tsx` 的 `.error-banner`/`.notice-banner`、`SettingsDialog` 与 `AiModelPanel` 的 `.settings-error`/`.settings-notice` 替换为组件层 `Alert` 语义变体，保留 `role="alert"`/`role="status"` 与关闭按钮可访问名称；运行 `tests/settings.test.tsx`、`tests/ai-model-panel.test.tsx` 等测试验证通过
- [x] 3.2 将 `WorkspacePicker` 的 `.picker-error`/`.picker-notice`/`.picker-row-error`、`YamlView` 的 `.yaml-error`、`AiChatDialog` 的 `.ai-chat-notice` 以及纯文本状态提示替换为对应 `Alert` 变体（`status` 保持无框弱化外观）；运行 `tests/workspace-picker.test.tsx`、`tests/yaml-view.test.tsx`、`tests/ai-chat-dialog.test.tsx` 等测试验证通过
- [x] 3.3 删除已迁移的横幅/错误/提示 legacy CSS 规则，确认旧类名无残留且 `role` 语义未被组件覆盖；运行 `tests/visual-style.test.ts` 与相关 RTL 测试验证通过

## 4. 确认弹窗迁移

- [x] 4.1 将 `WorkspacePicker` 的删除连接确认与主机指纹确认从内联 `picker-confirm` 块改为受控组件层 `AlertDialog`，保留确认/取消流程、文案、引用对象与破坏性操作语义；运行 `npx vitest run tests/workspace-picker.test.tsx` 验证通过
- [x] 4.2 将 `AiModelPanel` 的 `settings-ai-confirm` 服务地址确认改为受控组件层 `AlertDialog`，保留确认并继续/取消逻辑；运行 `npx vitest run tests/ai-model-panel.test.tsx` 验证通过
- [x] 4.3 补充并运行确认弹窗测试，覆盖 `role="alertdialog"`、Escape/取消关闭、确认执行与关闭后焦点归还；运行 `npx vitest run tests/dialog-behavior.test.tsx tests/workspace-picker.test.tsx tests/ai-model-panel.test.tsx` 验证通过

## 5. 表单输入迁移

- [x] 5.1 将业务组件中的裸 `<input>`、`<textarea>` 与相关标签替换为组件层 `Input`、`Textarea`、`Label`，保留受控值、原生属性与包裹关联；运行 `tests/ai-model-panel.test.tsx`、`tests/settings.test.tsx`、`tests/workspace-picker.test.tsx`、`tests/find.test.ts` 等测试验证通过
- [x] 5.2 清理迁移后不再需要的输入 legacy CSS（如 `.find-input`、`.picker-field input`、`.ai-chat-input` 中由组件层承担的视觉规则），必要的尺寸差异收进 `Input`/`Textarea` 变体；运行 `tests/visual-style.test.ts` 与相关测试验证通过

## 6. 下拉与折叠组件化

- [x] 6.1 新增 `src/components/ui/select.tsx`（官方 shadcn Select 结构，基于 `@radix-ui/react-select`）并在 `ui-theme.css` 映射触发器/弹出层/选项选中态 token，支持分组标签、禁用项与受控值；更新 `index.ts` 与 `ui-theme.test.ts`，运行 `npm run typecheck` 与 `npx vitest run tests/ui-theme.test.ts tests/ui-kit-guard.test.ts` 验证通过
- [x] 6.2 将 `AiModelPanel` 服务商/模型下拉与 `WorkspacePicker` 认证方式下拉迁移为组件层 `Select`，保留已保存密钥/其他服务商分组、自定义模型选项、禁用占位与表单值更新逻辑；更新 `tests/ai-model-panel.test.tsx`、`tests/settings.test.tsx`、`tests/workspace-picker.test.tsx` 中下拉交互并运行通过
- [x] 6.3 新增 `src/components/ui/collapsible.tsx`（基于 `@radix-ui/react-collapsible`），将 `App` 扫描警告与 `SettingsDialog` 字体许可全文的 `<details>/<summary>` 迁移为组件层可折叠控件，保留标题、内容与展开/收起行为；更新 `tests/settings.test.tsx` 等测试并运行通过
- [x] 6.4 删除 `.picker-field select`、应用自身 `summary` 等已迁移的原生控件 legacy 样式（保留 Markdown 阅读正文内 details/summary 样式），确认业务代码不再出现原生控件标签；运行相关测试与 `tests/visual-style.test.ts` 验证通过

## 7. 约束固化与整体验证

- [x] 7.1 扩展 `tests/ui-kit-guard.test.ts`，拦截业务代码中 legacy 控件类名、裸原生控件标签（`<button>`、`<select>`、`<details>`、`<summary>`、`<input>`、`<textarea>`）以及 `app.css` 中已删除的 legacy 选择器，并加入违规样例断言；运行 `npx vitest run tests/ui-kit-guard.test.ts` 验证当前代码通过且样例被拦截
- [x] 7.2 运行 `npm run verify:frontend` 与 `npm run build` 确认全部前端门禁通过；在已运行或重新启动的 `npm run dev:sw` 中逐项目视核对浅色/深色/减少动态效果下按钮、提示、确认弹窗、下拉、折叠与输入无视觉跳变或布局位移（若环境无法人工查看需如实报告）

## 8. 字体选择 Combobox 迁移

- [x] 8.1 新增组件层 `src/components/ui/popover.tsx`（`@radix-ui/react-popover`）与 `src/components/ui/command.tsx`（`cmdk`，官方 shadcn 结构），在 `ui-theme.css` 映射浮层背景/边框/阴影/选项激活态 token 并从 `index.ts` 导出；更新 `tests/ui-theme.test.ts` 与 `README.md`，运行 `npm run typecheck` 与 `npx vitest run tests/ui-theme.test.ts tests/ui-kit-guard.test.ts` 验证通过
- [x] 8.2 将 `src/components/FontPicker.tsx` 从手写 `listbox`/弹层迁移为组件层 `Popover` + `Command`（保留搜索过滤、自动聚焦、方向键/回车/Escape、当前字体显示、内置/不含中文徽标与 `onChange` 受控逻辑）；更新 `tests/settings.test.tsx` 中字体选择交互并运行通过
- [x] 8.3 删除 `.font-picker-popover`、`.font-picker-list`、`.font-picker-option`、`.font-picker-empty` 等手写浮层/列表 legacy 样式，扩展 `tests/ui-kit-guard.test.ts` 拦截业务组件中手写 `role="listbox"`/legacy 浮层类名并加入样例；运行 `npm run verify:frontend` 与 `npm run build` 验证通过

## 9. 其余复合与状态控件收口

- [x] 9.1 新增组件层 `src/components/ui/toggle-group.tsx` 与 `toggle.tsx`（`@radix-ui/react-toggle-group`，官方 shadcn 结构，语义变体 token 化并导出）；将 `ReadingWidthControl` 与 `TranslationControl` 的分段按钮组迁移为单选取值 `ToggleGroup`，保留 `aria-label`、选项与回调；移除旧 `segment` 按钮实现并更新 `tests/reading-width-view.test.tsx`、`tests/translation-view.test.tsx`
- [x] 9.2 新增组件层 `src/components/ui/badge.tsx`（官方 shadcn Badge 语义变体），将 `ModeBadge`、`DocumentView` 的 `dirty-badge`/`saved-badge` 与 `FontPicker` 的 `font-badge` 迁移为 `Badge`，保留 `role="status"`/`aria-label` 与既有视觉，删除对应 legacy 徽标 CSS 并更新相关测试
- [x] 9.3 将 `DocumentView` 的 `reading-bookmarks` 手写 `role="tablist"` 迁移为组件层 `Tabs`（bookmark 变体、受控 `chatPane`、保留 `handleOpenChat` 与面板的隐藏/内容语义及 ref），移除旧 `.reading-bookmarks` 样式并更新阅读视图相关测试
- [x] 9.4 将 `App` 的 `.scan-status` 与 `AiChatDialog` 的 `.ai-chat-pending` 状态条迁移为组件层 `Alert` 状态变体，保留加载图标、文本、取消按钮与 `role="status"`，清理对应 legacy CSS 并更新测试
- [x] 9.5 扩展 `tests/ui-kit-guard.test.ts`：禁止业务组件手写 `role="tablist"`/`role="tab"`/`role="option"`/`role="listbox"` 与 `.reading-bookmarks`、`.mode-badge`、`.dirty-badge`、`.saved-badge`、`.font-badge`、`.scan-status` 等 legacy 类名并加入违规样例；运行 `npm run verify:frontend` 与 `npm run build` 确认全部通过（最后核对业务组件中不再存在任何手写控件类或原生控件标签）
