# Spec Delta

## ADDED Requirements

### Requirement: 界面按钮统一由组件层 Button 提供

应用内所有操作按钮（常规、主操作、危险、幽灵、链接与图标按钮）SHALL 使用组件层提供的 `Button` 组件及其语义变体，保留原生 `<button>` 语义；业务组件 MUST NOT 使用 legacy 按钮类名（如 `.button`、`.icon-button`、`.link-button`）或自行编写按钮样式，视觉与变体调整 SHALL 只在组件层与全局 token 完成。

#### Scenario: 按钮使用统一组件

- **WHEN** 审查界面任一操作按钮
- **THEN** 其渲染为原生 button 语义，样式来自组件层语义变体，业务代码中不存在 legacy 按钮类名或裸写按钮样式

#### Scenario: 键盘与焦点行为一致

- **WHEN** 用户 Tab 导航到任一按钮并激活
- **THEN** 焦点清晰可见、可访问名称完整，空格/回车激活与原生按钮语义一致，图标按钮同样可被读写屏定位

#### Scenario: 全局变体调整一致

- **WHEN** 维护者调整组件层按钮变体或全局 token
- **THEN** 所有按钮实例同步更新，不出现局部独立样式或第二套按钮外观

### Requirement: 内联提示与状态信息统一由组件层 Alert 提供

应用内错误横幅、提示横幅及行内错误/状态提示 SHALL 使用组件层提供的 `Alert` 组件及语义变体（危险、提示、状态），继续保留 `role="alert"` 或 `role="status"`、关闭操作的可访问名称与文字可辨性；业务组件 MUST NOT 自行拼装提示容器样式，颜色角色 MUST 只来自既有语义 token 且不得只依赖颜色传达状态。

#### Scenario: 错误提示可被辅助技术识别

- **WHEN** 出现全局错误横幅或表单、连接、模型错误
- **THEN** 使用危险语义 Alert 并带 `role="alert"`，关闭按钮具有可访问名称，错误不以颜色为唯一线索

#### Scenario: 提示与状态使用对应角色

- **WHEN** 出现字体提示、连接成功或扫描状态
- **THEN** 使用提示或状态语义变体并带 `role="status"`，不借用危险或主色语义

#### Scenario: 全局样式调整一致

- **WHEN** 调整 Alert 变体或主题 token
- **THEN** 所有提示同步变化且明暗主题下语义角色保持稳定

### Requirement: 确认弹窗统一由组件层 AlertDialog 提供

需要用户确认不可撤销或风险操作的界面 SHALL 使用组件层提供的 `AlertDialog`（或 `Dialog`）承载，提供焦点陷阱、Escape 取消、确认与取消按钮的明确语义与关闭后焦点归还；业务组件 MUST NOT 以内联 `role="alertdialog"` 块或手写遮罩实现确认弹窗，确认文案与操作结果保持原样。

#### Scenario: 删除连接确认

- **WHEN** 用户在远程连接列表触发删除连接
- **THEN** 出现标准 AlertDialog，取消不删除并归还焦点，确认后执行删除且结果不变

#### Scenario: 主机指纹确认

- **WHEN** 首次连接主机需要确认服务器指纹
- **THEN** 在标准 AlertDialog 中展示指纹，并仅在用户确认后继续打开远程连接

#### Scenario: 服务地址确认

- **WHEN** 模型服务地址发生变化需要用户确认
- **THEN** 使用标准 AlertDialog 让用户确认并继续或取消，原确认流程与结果保持不变

### Requirement: 表单输入与下拉折叠控件全部由组件层提供

业务组件中的单行输入、多行文本、标签、下拉与折叠控件 SHALL 使用组件层提供的 `Input`、`Textarea`、`Label`、`Select`、`Collapsible` 等 shadcn/ui 原生组件，不再保留浏览器原生外观的 `<select>`、`<details>/<summary>` 或裸写控件；业务组件 MUST NOT 裸写输入框或下拉样式、使用已废弃的 legacy 控件类名或直接编写原生交互控件，相关 legacy 样式规则 SHALL 从 `app.css` 移除并由自动校验阻止回退。

#### Scenario: 输入控件保持可用语义

- **WHEN** 用户在查找栏、字体选择、工作区或设置表单的输入框输入
- **THEN** 控件由组件层封装呈现，受控值、键盘输入与焦点行为保持不变

#### Scenario: 下拉由 shadcn Select 提供

- **WHEN** 用户操作模型服务商、模型或连接类型下拉
- **THEN** 使用组件层 `Select` 呈现，可通过键盘方向键/回车选择并显示当前值，不出现浏览器原生 select 控件

#### Scenario: 折叠区域由 shadcn Collapsible 提供

- **WHEN** 用户展开扫描警告或查看字体许可全文
- **THEN** 使用组件层可折叠组件展开/收起，保留可访问名称与原有内容布局，不出现原生 details/summary 控件

#### Scenario: legacy 类名与原生控件不可回退

- **WHEN** 业务组件或样式中再次出现 legacy 控件类名、原生 `<select>`/`<details>`/`<summary>`/`<button>`/`<input>`/`<textarea>` 或旧样式选择器
- **THEN** 自动校验失败并指出违规位置

### Requirement: 界面全部控件统一由组件层提供且不保留原生外观控件

应用界面中所有交互与展示控件 SHALL 通过 `src/components/ui/` 的 shadcn/ui 组件层封装呈现；业务代码 MUST NOT 直接编写浏览器原生外观控件（包括但不限于 `select`、`details`、`summary`、`button`、`input`、`textarea`），组件层内部实现所需的标准元素 SHALL 保持可访问语义且统一由全局 token 与变体控制。

#### Scenario: 业务代码无原生控件

- **WHEN** 审查 `src/App.tsx` 与 `src/components/` 下除组件层外的任何业务组件
- **THEN** 不存在 `<select>`、`<details>`、`<summary>`、`<button>`、`<input>`、`<textarea>` 等原生控件标签，所有控件均从 `@/components/ui` 导入

#### Scenario: 组件层封装保留标准语义

- **WHEN** 用户使用 Select、Collapsible、Input、Button 等控件
- **THEN** 其可访问角色、标签关联、键盘操作与焦点行为保持标准语义，外观由既有 `--role-*` token 与集中变体驱动，明暗主题一致

### Requirement: 字体选择组合框统一由组件层 Combobox（Popover + Command）提供

字体选择等可搜索的组合选择控件 SHALL 使用组件层提供的 `Popover` + `Command` 组合框实现，支持输入搜索过滤、方向键与回车选择、Escape 关闭并将焦点归还触发器、当前值展示以及"内置 / 不含中文"等状态标记；业务组件 MUST NOT 自行编写 `role="listbox"` 弹层、列表或浮层样式，浮层视觉 SHALL 由既有 `--role-*` token 与组件层变体驱动。

#### Scenario: 打开并搜索字体列表

- **WHEN** 用户点击中文字体或英文字体选择器
- **THEN** 组件层 Popover + Command 打开并聚焦搜索输入，显示字体选项与内置/不含中文标记，输入关键字可过滤选项

#### Scenario: 键盘选择与焦点归还

- **WHEN** 用户在字体列表中用方向键移动并按回车选择，或按 Escape 关闭
- **THEN** 回车选中字体并更新显示，Escape 关闭浮层并将焦点归还字体选择触发器

#### Scenario: 不手写组合框实现

- **WHEN** 审查 `FontPicker` 等业务组件实现
- **THEN** 使用组件层 Popover/Command/Combobox 组件，不存在手写 listbox、自定义弹层样式或 `.font-picker-popover` 等 legacy 类

### Requirement: 其余复合与状态控件统一由组件层 Tabs、ToggleGroup、Badge、Alert 提供

界面中其余复合与状态控件 SHALL 使用 shadcn/ui 官方组件：阅读视图标签切换使用组件层 `Tabs`，分段切换（阅读宽度、原文/译文）使用组件层 `ToggleGroup`，状态/状态徽标（只读/编辑中、未保存、已保存、字体属性）使用组件层 `Badge`，行内状态条（扫描中、正在回答、翻译进度）使用组件层 `Alert`；业务组件 MUST NOT 手写 `role="tablist"`/`role="tab"`/分段按钮组/徽标/状态条样式或保留对应 legacy 类名。

#### Scenario: 阅读视图标签由 Tabs 提供

- **WHEN** 用户在原文与 AI 提问视图之间切换
- **THEN** 使用组件层 Tabs 的 `tablist`/`tab`/`tabpanel` 语义与键盘导航，原文与问答内容切换行为保持不变

#### Scenario: 分段控件由 ToggleGroup 提供

- **WHEN** 用户切换阅读宽度或原文/译文视图
- **THEN** 使用组件层 ToggleGroup 单选行为，当前项以标准选中语义表达，点击与键盘操作结果不变

#### Scenario: 状态徽标与身份状态由 Badge 提供

- **WHEN** 界面显示只读/编辑中、未保存、已保存或字体内置/不含中文标记
- **THEN** 使用组件层 Badge 语义变体，保留原有 `role="status"`/可访问文本、颜色角色与轻量外观

#### Scenario: 状态条由 Alert 提供

- **WHEN** 侧栏显示扫描进度或问答区显示正在回答状态
- **THEN** 使用组件层 Alert 状态变体并保留加载图标、文本与取消操作

#### Scenario: 手写复合控件不可回退

- **WHEN** 业务组件再次直接编写 `role="tablist"`、`role="tab"`、`role="option"`、分段按钮组或旧状态徽标/状态条类名
- **THEN** 自动校验失败并指出违规位置

## REMOVED Requirements

### Requirement: 语义完整的原生控件保持原生形态

**Reason**: 用户要求界面不再保留任何原生外观控件，按钮、输入、下拉与折叠区域统一由组件层 shadcn/ui 组件封装呈现；原"原生控件保持原生"的豁免与新的全量组件化目标冲突。

**Migration**: 原生 `select` 迁移为组件层 `Select`，`details/summary` 迁移为 `Collapsible`，`button`/`input`/`textarea` 已由 `Button`/`Input`/`Textarea` 组件层封装；组件层内部仍保留标准元素语义。
