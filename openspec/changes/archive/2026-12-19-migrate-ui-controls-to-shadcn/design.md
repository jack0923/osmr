# Design

## Context

前一变更 `adopt-shadcn-ui` 已在 `src/components/ui/` 建立组件层并把 `--role-*` 映射为全局主题，完成 Dialog、AlertDialog、Tabs、ContextMenu 与 Toast 迁移。当前剩余的手写控件集中在：

- 按钮：`src/App.tsx` 与 `DocumentView`、`FindBar`、`FontPicker`、`TranslationControl`、`ReadingWidthControl`、`AiChatDialog`、`AiModelPanel`、`SettingsDialog`、`WorkspacePicker` 中仍使用 `<button className="button ...">`、`.icon-button`、`.link-button` 及 legacy CSS（`app.css:277-378`）。
- 提示：`.error-banner`、`.notice-banner`、`.settings-error`、`.settings-notice`、`.picker-error`、`.picker-notice`、`.picker-row-error`、`.yaml-error`、`.ai-chat-notice` 等以手写样式逐个实现（`app.css:380`、`1491`、`1527-1548`、`2108-2123`、`872`、`2161`）。
- 确认：`WorkspacePicker` 的 `picker-confirm` 内联确认块（`role="alertdialog"` / `role="group"`）与 `AiModelPanel` 的 `settings-ai-confirm` 尚未使用标准 AlertDialog。
- 输入与原生控件：多个组件裸写 `<input>` / `<textarea>` / `<label>`，组件层虽已有 `Button`、`Input`、`Label`，但未全面使用；此外仍有 3 处原生 `<select>`（`AiModelPanel` 服务商/模型、`WorkspacePicker` 认证方式）与 2 处 `<details>/<summary>`（扫描警告、字体许可全文）。用户明确要求界面不再保留任何原生外观控件，这些也需迁入组件层。

约束沿用 `adopt-shadcn-ui` 的 `design.md` 与 `ui-component-kit`：唯一视觉源是 `--role-*` token 与 `src/styles/ui-theme.css`；跳过 Preflight、分层 `theme, base, legacy, utilities`；业务层不得硬编码颜色/圆角/间距或直接引入第三方 UI 包；不改变既有视觉风格。参见 proposal.md 的 Why。

## Goals / Non-Goals

**Goals:**

- 按钮、内联提示、确认弹窗与表单输入全部由 `@/components/ui` 的 shadcn/ui 原生组件提供，业务组件不再保留手写样式类。
- 组件变体与全局 token 统一承载视觉差异：按钮语义变体全集、Alert 语义变体（危险/提示/状态）、确认 AlertDialog、Input/Textarea 尺寸。
- 删除对应 legacy CSS 类并用静态守卫阻止回退，保持既有视觉、交互语义与无障碍行为。

**Non-Goals:**

- 不重新设计视觉、不调整现有配色/字体/阅读排版与明暗主题。
- 不改变 Markdown 阅读正文内由文档内容渲染的 `details`/`summary` 与链接样式（仅迁移应用自身的扫描警告与字体许可全文折叠区）。
- 不迁移阅读区 Markdown/YAML 内容渲染与 CodeMirror 编辑器内部样式。
- 不新增用户可见功能或新设置项。

## Decisions

### D1 补齐官方 shadcn/ui 原生组件并集中变体

- **选择**：
  - 新增 `src/components/ui/alert.tsx`：沿用 shadcn Alert 结构（`Alert` + `AlertTitle` + `AlertDescription`），用 `cva` 定义语义变体：`destructive`（`--role-danger-soft` + `--role-danger`）、`notice`（`--role-notice-soft` + `--role-notice`）、`status`（中性无框文本/弱化色，保持 `settings-status`、`picker-status`、`ai-chat-notice` 原貌）与 `default`；保留 `role` 由调用处传入（`alert` / `status`）。
  - 新增 `src/components/ui/textarea.tsx`：官方 Textarea 结构的原生 `<textarea>` 封装，使用既有输入 token；在 `ui-theme.css` 增加少量全局变量（如 `--textarea-min-height`）供尺寸使用。
  - 复用并完善 `button.tsx`：`variant` 覆盖 `default / primary / danger / ghost / link`，`size` 覆盖 `default / icon / inline`；必要时将 `link` + `inline` 组合固定为现有 `.link-button` 外观（主色、12px、下划线），将 `ghost` + `icon` 组合固定为现有 `.icon-button` 外观（28px、透明底、悬停浅底），确保业务侧不再需要传样式类。
  - `index.ts` 统一导出 `Alert`、`Textarea` 等新组件；保持 `data-slot` 与 `className` 仅用于布局。
- **理由**：`Alert`/`Textarea` 是尚未内化的 shadcn 官方组件；把旧 `.button` 系列映射到已有 `Button` 变体可零散样式收敛，不新增另一套视觉；语义变体全部使用 `--role-*`，保持全局可调。
- **禁止项**：组件层与业务层不得写原始色值、调色板类或任意值间距/圆角；不新增业务级 `.button`/`.alert-*` 等平行样式类。

### D2 按钮全量迁移到 Button

- **选择**：按语义替换并删除 legacy 类：
  - `.button` → `<Button>`；`.button primary` → `<Button variant="primary">`；`.button danger` → `<Button variant="danger">`；`.button ghost` → `<Button variant="ghost">`；
  - `.icon-button` → `<Button variant="ghost" size="icon">`（包括关闭横幅、移除条目、设置/列表图标操作；保留 `aria-label` 与现有禁用状态）；
  - `.link-button` → `<Button variant="link" size="inline">`（保留 `disabled`、轴内排布与文字）；
  - `kbd` 子元素、`asChild` 场景保持原生语义；`.button kbd` 等仅组件层需要的样式迁入 Button 变体或全局工具，业务侧不写。
- **理由**：按钮是当前 legacy 样式最多的控件（详见 proposal 的 Impact）；统一到 `Button` 后焦点环、禁用透明度、过渡时长与语义变体只有一处定义。
- **备选**：保留 `.button` CSS 仅把 `<button>` 换成 `<Button>`（会出现组件类与 legacy 类双写、仍无法全局调变体）。

### D3 内联提示统一到 Alert 语义变体

- **选择**：逐个替换为 `<Alert variant=... role=...>`：
  - 全局 `.error-banner`、`settings-error`、`picker-error`、`picker-row-error`、`yaml-error`、`ai-chat-message-error` 等错误 → `variant="destructive"`，`role="alert"`；
  - `.notice-banner`、`.settings-notice`、`.picker-notice`（含模型地址/字体等提示）→ `variant="notice"`，按现有语义保留 `role="status"` 或 `role="alert"`；连接成功探针可保持提示色；
  - 纯文本状态 `settings-status` / `picker-status` / `ai-chat-notice` / 部分 `role=status` 行内文字 → `variant="status"` 保持无框弱化外观；
  - 横幅的关闭按钮用 `<Button variant="ghost" size="icon">`，需保留 `aria-label`。
- **理由**：错误/提示/状态三类角色已由 `--role-danger` / `--role-notice` / `--role-text-muted` 定义；改用 `Alert` 后语义与样式单点可控，且仍能保留 `role` 供读写屏识别。`status` 变体刻意保持无框样式，避免引入新的提示视觉或布局位移。
- **备选**：全部强行使用带边框填充的 Alert 卡片样式（会改变时间提示、状态文字的外观，违背视觉不变）。

### D4 内联确认块改为标准 AlertDialog

- **选择**：
  - `WorkspacePicker` 的删除连接确认（`pendingDelete`）与主机指纹确认（`fingerprint`）改为受控 `AlertDialog`（`open` 由现有状态驱动，确认/取消回调用既有函数）；删除确认保留破坏性按钮，指纹确认展示 `<code>` 指纹并保持仅确认后打开流程。
  - `AiModelPanel` 的 `settings-ai-confirm` 服务地址确认改为受控 `AlertDialog`，保留确认并继续 / 取消行为与现有提示文字。
  - 弹窗内嵌套确认时验证焦点陷阱、层级与 Escape 行为；取消或确认后焦点归还触发按钮。
- **理由**：这些块承担“阻挡式确认”语义，手写 `role="alertdialog"` 缺少统一焦点陷阱与关闭语义；用 `AlertDialog` 与 `ConflictDialog`/`UnsavedChangesDialog` 同一基线，且符合现有 `ui-component-baseline` 交互语义一致要求。
- **备选**：继续内联展示只替换按钮（不满足"弹窗改为 shadcn 原生组件"的目标，也无标准焦点管理）。

### D5 表单输入迁移到 Input / Textarea / Label

- **选择**：
  - 业务组件中的 `<input>` 改用组件层 `Input`（保留 `type`、受控值、`placeholder`、`spellCheck` 等原生属性）；`AiChatDialog` 的 `<textarea>` 改用新 `Textarea`；`<label>` 改用 `Label`（保留关联与布局）。
  - 业务代码中不再直接出现任何原生控件标签（`select`、`details`、`summary`、`button`、`input`、`textarea`）；组件层内部渲染的标准元素保持可访问语义。
  - 下拉见 D7（组件层 `Select`），折叠见 D7（组件层 `Collapsible`）。
  - 删除迁移后的输入与下拉 legacy 规则（如 `.find-input` 中已被 `Input` 变体覆盖的视觉、`.picker-field input`、`.picker-field select`、`.ai-chat-input` 等中不再需要的样式），仅保留布局用规则（如 flex/width）。
  - 如有输入尺寸差异（查找栏 32px、picker 紧凑等），在 `Input`/`Textarea`/`Select` 的 `size` 变体内定义，不在调用处放宽高/内边距。
- **理由**：`Input` 与 `Label` 已在组件层存在但使用不完整；统一封装保留标准元素语义，同时去掉重复样式。Textarea 补上后模型问答输入也纳入 token 体系。

### D7 下拉与折叠迁移到组件层 Select / Collapsible

- **选择**：
  - 新增 `src/components/ui/select.tsx`：采用官方 shadcn Select 结构（Radix Select，`Select`/`SelectTrigger`/`SelectValue`/`SelectContent`/`SelectItem`/`SelectGroup`/`SelectLabel` 等），在 `ui-theme.css` 映射弹出层、选项激活、选中态与尺寸 token，使触发器与既有输入框（32px/紧凑）和选中项样式一致；支持 `optgroup` 等价的 `SelectGroup` + `SelectLabel`（已保存密钥 / 其他服务商）与禁用占位项。
  - 新增 `src/components/ui/collapsible.tsx`：采用官方 shadcn Collapsible（Radix Collapsible），以组件层 `Button` 或语义触发样式替代 `summary`，保留 `scan-warnings` 与许可全文的标题、展开内容与布局；去掉浏览器默认三角标记，使用既有图标（lucide `ChevronDown` 等）与 `data-state` 旋转/展开过渡，遵循减少动态效果。
  - 依赖新增 `@radix-ui/react-select`、`@radix-ui/react-collapsible`（版本与现有 Radix 包/React 19 对齐）；迁移 `AiModelPanel`（服务商、模型）、`WorkspacePicker`（认证方式）、`App`（扫描警告）、`SettingsDialog`（字体许可全文），并相应更新测试交互（Radix Select 不再支持 `selectOptions`）。
  - 删除 `.picker-field select` 及相关原生控件样式与全局 `summary` 光标规则中仅服务旧实现的规则；保留 `.markdown-body details/summary` 文档内容样式。
- **理由**：Radix Select/Collapsible 自带键盘导航、ARIA、Portal 定位与焦点管理，外观可由现有 token 控制，彻底消除浏览器原生下拉与折叠组件的外观差异；同时组件层统一承载，业务不直接接触 Radix。
- **备选**：仅用 CSS `appearance: none` 美化原生 select（弹出菜单仍由 WebView 原生绘制，无法保证跨主题与风格，仍属原生外观控件）。

### D8 字体选择迁移到 shadcn/ui 官方 Combobox（Popover + Command）

- **选择**：
  - 新增 `src/components/ui/popover.tsx`（Radix Popover 官方 shadcn 封装）与 `src/components/ui/command.tsx`（官方 shadcn Command，基于 `cmdk`，含 `Command`、`CommandInput`、`CommandList`、`CommandEmpty`、`CommandGroup`、`CommandItem` 等），在 `ui-theme.css` 映射浮层背景、边框、阴影、选项激活/选中态与尺寸 token。
  - 将 `FontPicker` 改为受控组合：触发器沿用组件层 `Button` 显示当前字体与"内置/不含中文"徽标；点击后由 `Popover` 承载 `Command`，`CommandInput` 保留搜索过滤与自动聚焦，`CommandList`/`CommandItem` 展示选项、徽标与当前选中态；支持箭头键、回车选择、Escape 关闭并归还焦点，保留受控值与原有 `onChange` 逻辑。
  - 移除 `FontPicker` 手写 `open/query/activeIndex` 状态机、`role="listbox"` 列表与 `role="option"` 项，删除 `.font-picker-popover`、`.font-picker-list`、`.font-picker-option`、`.font-picker-empty` 等 legacy 样式（保留必要的容器布局与 `.font-badge` 视觉并改为组件层/工具样式）；新增依赖 `@radix-ui/react-popover`、`cmdk`。
- **理由**：`FontPicker` 是界面中唯一剩余的手写浮层 + `listbox` 组合框；使用 shadcn 官方 Combobox 范式（Popover + Command）获得统一的可访问语义、键盘/焦点管理与 Portal 定位，搜索能力与现有图标/徽标呈现可完整保留，同时满足"界面控件全部来自 shadcn 组件层"的要求。
- **备选**：把字体选择改为无搜索的 `Select`（会丢失现有搜索过滤能力与"内置/不含中文"可扫视标记）；仅替换内部图标而保留手写 listbox（仍存在自写浮层与交互漂移）。

### D9 一次性收口其余手写复合/状态控件

- **选择**：
  - `DocumentView` 的 `reading-bookmarks`（手写 `role="tablist"`）迁移为组件层 `Tabs`（`TabsList`/`TabsTrigger`/`TabsContent` 的 `bookmark` 变体，仍由 `chatPane` 受控并保留 `handleOpenChat` 触发与面板 `hidden`/懒加载语义；保留原 `<article>` 的 `ref` 与 `dangerouslySetInnerHTML`，面板内容用组件层 TabsContent 或保持语义容器）。
  - 新增 `src/components/ui/toggle-group.tsx` 与 `toggle.tsx`（官方 shadcn ToggleGroup，基于 `@radix-ui/react-toggle-group`），将 `ReadingWidthControl` 与 `TranslationControl` 的 `role="group"` 按钮组换成单选取值 ToggleGroup，保留 `aria-label`、选项文案、onValueChange 映射；移除 Button 的 `segment` 变体（或仅保留给 Toggle 使用，避免两套分段实现）。
  - 新增 `src/components/ui/badge.tsx`（官方 shadcn Badge），为 `ModeBadge`（只读/编辑中）、`dirty-badge`、`saved-badge`、FontPicker 的 `font-badge` 定义集中语义变体（neutral/primary/notice/warning 等），保留 `role="status"`、`aria-label` 与原有 `::before` 圆点等视觉由 token 驱动；删除旧 `.mode-badge/.dirty-badge/.saved-badge/.font-badge` 规则。
  - 将 `App` 的 `.scan-status` 与 `AiChatDialog` 的 `.ai-chat-pending` 改用组件层 `Alert` 的 `status` 变体（保留 spinner、文本与取消按钮布局）；`EmptyState` 属页面布局空态，不属控件，保持不动。
  - 扩展 `tests/ui-kit-guard.test.ts`：除原生标签与 legacy 类外，禁止业务组件直接写 `role="tablist"`/`role="tab"`/`role="option"`/`role="listbox"` 及 `.reading-bookmarks`、`.mode-badge`、`.dirty-badge`、`.saved-badge`、`.font-badge`、`.scan-status` 等旧类名；相关测试（阅读视图、阅读宽度、翻译视图、设置字体、模式徽标）同步更新。
- **理由**：用户要求不再遗漏任何手写/原生 UI 控件，彻底收口后界面所有交互与状态表达均来自 shadcn/ui 组件层；Tabs/ToggleGroup/Badge/Alert 均有官方 shadcn 组件，且可通过变体与 token 保留既有视觉与行为，不引入新库。
- **备选**：把这些小组件继续留在业务层用 Button/span 拼装（视觉可保持，但仍存在多套交互语义、无法通过"全部控件来自组件层"的约束，也与本次诉求相悖）。

## Risks / Trade-offs

### D6 清理 legacy CSS 与扩展静态守卫

- **选择**：
  - 从 `src/styles/app.css` 删除 `.button`、`.button.primary/.danger/.ghost`、`.button kbd`、`.icon-button`、`.link-button`、`.error-banner`、`.notice-banner`、`.settings-error`、`.settings-notice`、`.picker-error`、`.picker-notice`、`.picker-row-error`、`.picker-confirm`、`.yaml-view-body .yaml-error`、`.ai-chat-notice`（配色部分）等已迁移控件规则；保留布局/容器类（如 `.header-actions`、`.picker-inline-actions`、`.picker-fingerprint` 必要时容器布局）。
  - 扩展 `tests/ui-kit-guard.test.ts`：扫描 `src/`（除 `src/components/ui/`）禁止 legacy 控件类名（`button`、`icon-button`、`link-button`、`error-banner`、`notice-banner`、`settings-error`、`settings-notice`、`picker-error`、`picker-notice`、`picker-confirm`、`picker-row-error`、`yaml-error` 等）以及裸原生控件标签（`<button`、`<select`、`<details`、`<summary`、`<input`、`<textarea`）；校验 `app.css` 不再定义这些 legacy 选择器；违规样例必须被测试拦截。
  - 相关 RTL 测试保持基于角色/名称查询；确认弹窗测试改为期望 `alertdialog` 角色与焦点归还；更新 `tests/ui-theme.test.ts` 覆盖新增 Alert/Textarea/Button 变体 token。
- **理由**：静态守卫是现有无硬编码约束的延伸，防止迁移后业务代码回退；选择器删除避免组件类与 legacy CSS 并存造成样式优先级混乱（legacy 层在 utilities 之前，但遗留类仍可能被旧代码引用）。

## Risks / Trade-offs

- [AlertDialog 嵌套在 Dialog（WorkspacePicker / SettingsDialog）内可能引发焦点陷阱叠加或遮罩异常] → 以受控 open 挂载在 Dialog 的 Portal 层，运行现有 `workspace-picker`/`settings`/`dialog-behavior` 测试并补充 Escape/取消/确认焦点断言；如有层级问题统一在组件层 z-index/token 处理，不在业务打补丁。
- [Alert 的 status 变体若带边框会改变纯文本状态外观] → 明确 status 为无框弱化文本变体，仅 destructive/notice 保留浅底/边框，dev 模式逐处目视核对。
- [把 `.button` 迁移到 Button 后某个场景的横向 padding/高度不一致] → 变体集中对齐现有 32px 高度、13px 横向内边距与 28px 图标按钮；测试与目视检查确认无布局位移。
- [Input 高度/边框与既有风格差异导致查找栏或设置表单抖动] → 在 Input 变体对齐现有 `find-input` 等尺寸并沿用 token；不改既有容器布局。
- [删除 legacy CSS 时误删仍被布局使用的类] → 逐类保留布局规则（如 `.picker-field`、`.file...`），仅删颜色/边框/背景等已被组件层承担的规则，并用测试与构建验证。
- [Radix Select 与现有测试的 `selectOptions` 交互不兼容，或嵌套在 Dialog 内 Portal 层级异常] → 更新测试为用户点击触发器 + 选择 option 的交互，校验 `role="combobox"`/`option` 可访问名称与受控值变化；Dropdown Portal 的 z-index 统一在组件层 token 管理，并在工作区弹窗中验证。
- [Collapsible 替代 details/summary 后样式或无障碍名称变化] → 触发按钮保留原有标题文字与可见焦点，内容布局沿用原容器；更新测试改为点击触发按钮并断言展开/收起与 aria-expanded。

## Migration Plan

1. 组件层：新增 Alert、Textarea、Select、Collapsible，完善 Button/Input/Label 变体与 index 导出、ui-theme 变量与 README。
2. 按钮：按文件迁移全部按钮与图标/链接按钮，删除对应 legacy CSS。
3. 提示：迁移错误/提示/状态容器到 Alert 语义变体并清除旧样式。
4. 确认弹窗：将 WorkspacePicker 与 AiModelPanel 的确认块改为 AlertDialog，更新相关测试。
5. 表单与原生控件：迁移 Input/Textarea/Label、Select、Collapsible、Popover+Command 组合框、Tabs/ToggleGroup/Badge/Alert 状态条，清理 legacy 样式与原生标签。
6. 守卫与验证：更新 `ui-kit-guard` 与主题/组件测试（禁止手写 listbox/浮层/role 控件与 legacy 类名），运行 `npm run verify:frontend`、`npm run build`；在 dev 应用（可复用已运行的 `npm run dev:sw`）逐处检查浅色/深色/减少动态效果下无视觉回归与布局位移。

回滚：各文件迁移相互独立，可按组件回退到原实现与 legacy 样式；Alert/Textarea 为新增组件层文件，回滚时可移除导出与引用。基础 token 与主题映射不变，不影响上一变更已迁移的控件。
