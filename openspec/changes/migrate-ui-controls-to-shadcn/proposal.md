# Proposal

## Why

前序 `adopt-shadcn-ui` 已建立组件层并迁移了 Dialog、Tabs、Toast 与 ContextMenu，但界面中仍大量存在手写 `<button className="button|icon-button|link-button">`、以 `role="alert"/"status"` 标记的自定义提示横幅，以及 `picker-confirm` 等内联确认块；这些控件仍依赖 legacy CSS 类名，视觉与变体没有完全收敛到 shadcn/ui 组件层。继续清理它们，才能让所有按钮、弹窗与提示统一使用 shadcn/ui 原生组件并获得一致的交互、无障碍与全局可控性。

## What Changes

- **补齐 shadcn/ui 原生组件**：在 `src/components/ui/` 新增官方 `Alert`、`Textarea` 等缺失组件，并将 `Button` 的语义变体、图标与链接形态收敛完整，全部基于现有 `--role-*` token 与全局组件主题。
- **按钮全面迁移**：`App` 与各业务组件中的原生 `<button>` 及 `.button`、`.icon-button`、`.link-button` 样式统一替换为组件层 `Button`（主操作、常规、危险、幽灵、链接与图标尺寸），移除对应 legacy 样式。
- **内联提示迁移**：错误横幅、提示横幅、设置/模型/远程/翻译等行内错误与状态提示统一改用组件层 `Alert` 的语义变体，保留 `role="alert"` / `role="status"` 语义、关闭按钮与文字可读性。
- **确认弹窗迁移**：`WorkspacePicker` 的删除连接确认与主机指纹确认、`AiModelPanel` 的服务地址确认等手写内联确认块改为 shadcn/ui `AlertDialog`，保留原有确认内容、操作顺序与焦点管理。
- **表单输入与其余原生控件全面组件化**：业务组件中裸写的 `<input>`、`<textarea>`、`<label>` 改用组件层 `Input`、`Textarea`、`Label`；原生 `<select>` 改为 shadcn/ui `Select`，扫描警告与字体许可全文的 `<details>/<summary>` 改为 shadcn/ui `Collapsible`。界面不再保留任何浏览器原生外观控件，所有控件统一由组件层 shadcn/ui 组件呈现。
- **手写组合框迁移**：字体选择器（`FontPicker`）由手写 `listbox` 与自定义弹层迁移为 shadcn/ui 官方 Combobox（组件层 `Popover` + `Command`），保留搜索过滤、键盘导航、当前字体显示与"内置 / 不含中文"标记，清理手写浮层与列表样式。
- **其余手写控件一并收口**：阅读视图顶部自定义 `reading-bookmarks` tablist 迁移为组件层 `Tabs`；`ReadingWidthControl`/`TranslationControl` 分段按钮迁移为组件层 `ToggleGroup`；`ModeBadge`、未保存/已保存与字体徽标迁移为组件层 `Badge`；`App` 扫描状态与 `AiChatDialog` 回答中状态容器迁移为组件层 `Alert` 状态变体，彻底清除界面内自写控件类与 ARIA 角色实现。
- **清理与校验**：删除已废弃的按钮、横幅、确认块、输入、原生控件、组合框、分段、徽标与状态条 legacy CSS；扩展静态守卫测试，禁止业务代码回退到 legacy 控件类名，也禁止裸写 `<button>`、`<select>`、`<details>`、`<summary>`、`<input>`、`<textarea>` 等原生控件以及手写 `listbox`/弹层/`tablist`/`option` 交互实现。

## Capabilities

### New Capabilities

（无——本变更延续既有组件层与控件基线能力。）

### Modified Capabilities

- `ui-component-baseline`: 取消"原生控件保持原生形态"的豁免，新增"界面全部控件统一由 shadcn/ui 组件层提供"的约束（含 Select、Collapsible、Input、Textarea、Button、Alert、AlertDialog），并明确 legacy 控件样式类与裸写原生控件不得在业务组件继续使用。

## Impact

- **组件层**：`src/components/ui/` 新增 `alert.tsx`、`textarea.tsx`、`select.tsx`、`collapsible.tsx`、`popover.tsx`、`command.tsx`、`toggle-group.tsx`（含 `toggle.tsx`）、`badge.tsx` 并调整 `button.tsx`、`input.tsx`、`label.tsx`、`sonner.tsx`、`tabs.tsx`、`index.ts`、`README.md`。
- **依赖**：新增 `@radix-ui/react-select`、`@radix-ui/react-collapsible`、`@radix-ui/react-popover`、`cmdk`、`@radix-ui/react-toggle-group`。
- **业务组件**：`src/App.tsx`、`DocumentView.tsx`、`FindBar.tsx`、`FontPicker.tsx`、`ReadingWidthControl.tsx`、`TranslationControl.tsx`、`ModeBadge.tsx`、`AiChatDialog.tsx`、`AiModelPanel.tsx`、`SettingsDialog.tsx`、`WorkspacePicker.tsx`、`YamlView.tsx` 等。
- **样式**：`src/styles/app.css` 与 `src/styles/ui-theme.css` 中 legacy 按钮/提示/确认/输入/原生下拉与折叠规则收敛或删除。
- **测试**：相关 RTL 测试与 `tests/ui-kit-guard.test.ts` 更新；`npm run verify:frontend` 与构建通过。
- **视觉与行为**：保持现有暖纸、墨玉、琥珀、朱砂语义与布局节奏不变；确认面板交互改由标准 AlertDialog 承载，原有确认结果与关闭方式保持一致。
