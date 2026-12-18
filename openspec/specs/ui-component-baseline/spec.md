# ui-component-baseline Specification

## Purpose

定义应用基础 UI 控件与上下文菜单体系的行为基线：界面控件统一由 shadcn/ui 组件层提供、交互语义一致且不漂移、视觉与变体出自应用 token、原生右键菜单全局屏蔽、瞬态反馈统一呈现、菜单内容克制且与上下文匹配。

## Requirements

### Requirement: 交互困难型控件交互语义一致且不得漂移

新增或迁移的弹窗、菜单、弹出层、组合框、toast 等交互困难型控件 SHALL 建在统一的 shadcn/ui 组件层上，提供完整的键盘导航、焦点管理、ARIA 语义与读写屏支持；应用内同类控件的交互行为 MUST 保持一致，不得各自实现一套，也不得在业务组件中直接散用未封装的第三方原语。

#### Scenario: 同类控件交互一致

- **WHEN** 用户在任意两个同类控件（如两个菜单）中执行相同的键盘操作
- **THEN** 焦点移动、条目激活与关闭行为完全一致

#### Scenario: 菜单键盘可达

- **WHEN** 任一应用自有菜单打开
- **THEN** 方向键可在条目间移动焦点，Enter 激活条目，Escape 关闭并将焦点归还触发元素

#### Scenario: 交互控件来源统一

- **WHEN** 审查应用内任意对话框、下拉、菜单、tab 或 toast 的实现
- **THEN** 均来自统一组件层的对应组件，不存在手写同类实现或业务代码直连第三方原语

### Requirement: 控件视觉必须出自应用 token 体系

应用内所有控件的视觉样式 SHALL 出自 `--role-*` 语义 token 与由其派生的统一组件变体体系，颜色角色随主题保持稳定，不得引入与既有体系无关的视觉风格。

#### Scenario: 语义色角色跨主题稳定

- **WHEN** 任一控件以主色、提示色或危险色表达状态
- **THEN** 三种角色在明暗主题下均按既有 token 对应呈现，角色不互换

### Requirement: 既有视觉体验约束对新增控件一体生效

`visual-style` 能力对界面提出的全部约束（无闪烁、布局无位移、动效克制、遵循系统"减少动态效果"、键盘焦点清晰可见）对新增控件 SHALL 同样生效，不得因引入新的实现方式而弱化。

#### Scenario: 减少动态效果

- **WHEN** 系统开启"减少动态效果"且 toast 或菜单出现、消失
- **THEN** 过渡近乎瞬时完成，无位移闪烁

### Requirement: 瞬态反馈统一由 toast 服务呈现

全局性瞬态操作反馈（如复制成功或失败）SHALL 通过统一的 toast 呈现：轻量、自动消失、不遮挡阅读内容；失败与成功 SHALL 使用既有提示与危险语义色角色，且不只依赖颜色传达状态。

#### Scenario: 复制反馈自动消失

- **WHEN** 用户复制路径成功
- **THEN** 出现"已复制"toast，数秒后自动消失，全程不遮挡或替换阅读内容

#### Scenario: 复制失败可辨识

- **WHEN** 复制失败
- **THEN** 出现"复制失败"toast，使用危险色角色并以文字（而非仅颜色）传达失败

### Requirement: 原生右键菜单全局屏蔽

应用 SHALL 阻止原生上下文菜单在应用内任何位置弹出（含输入框与编辑器）；右键行为一律由应用自有菜单体系提供；键盘剪贴板命令不受影响。

#### Scenario: 任意位置无原生菜单

- **WHEN** 用户在输入框、编辑器、目录树或阅读区任意位置右键
- **THEN** 系统原生菜单不出现；该位置配置了应用自有菜单时显示自有菜单，否则不显示任何菜单

### Requirement: 上下文菜单克制且与上下文匹配

应用自有上下文菜单 SHALL 只包含该上下文真实需要的条目，MUST NOT 罗列与该上下文无关的能力；菜单 SHALL 使用 menu/menuitem 语义，支持键盘导航与 Escape 关闭，且打开菜单不得破坏既有文字选择。

#### Scenario: 菜单仅含相关条目

- **WHEN** 用户在目录树行上右键
- **THEN** 菜单只包含该行需要的条目，不含其他上下文的条目

#### Scenario: 右键不破坏选区

- **WHEN** 阅读区存在文字选区时用户右键
- **THEN** 菜单打开时既有选区保持，复制条目作用于该选区

### Requirement: 目录树提供复制名称入口

目录树行的上下文菜单 SHALL 提供复制名称条目：文件行为"复制文件名"、目录行为"复制目录名"；复制成功或失败通过统一 toast 反馈。

#### Scenario: 复制文件名

- **WHEN** 用户在某个文件行右键并点击"复制文件名"
- **THEN** 该文件名写入剪贴板，并出现"已复制"toast

### Requirement: 阅读区以克制菜单替代原生菜单

阅读区的上下文菜单 SHALL 仅保留与当前形态匹配的条目：只读态为复制与全选，YAML 只读态不显示问答条目；Markdown 只读态在模型配置就绪时另显示「问 AI」（作用于当前选中文字，无选区时不可用）；编辑态为剪切、复制、粘贴与全选。MUST NOT 加入其他编辑或格式类条目。

#### Scenario: 阅读态菜单条目

- **WHEN** 用户在 Markdown 只读状态下右键阅读区
- **THEN** 菜单显示复制与全选；模型配置就绪时另显示「问 AI」，无选区时复制与「问 AI」条目不可用

#### Scenario: 未配置模型时无问答条目

- **WHEN** 模型配置未就绪时用户在 Markdown 只读状态下右键阅读区
- **THEN** 菜单不显示「问 AI」，仅显示复制与全选

#### Scenario: YAML 阅读态无问答条目

- **WHEN** 用户在 YAML 只读状态下右键阅读区
- **THEN** 菜单仅显示复制与全选，不显示「问 AI」

#### Scenario: 编辑态菜单条目

- **WHEN** 用户在编辑状态下右键编辑器
- **THEN** 菜单显示剪切、复制、粘贴与全选；剪切与复制在无选区时不可用

### Requirement: 多视图弹窗切换时高度稳定不抖动

任何支持 tab 切换、翻前后页或其他视图切换的弹窗 SHALL 在切换前后保持弹窗高度一致：高度按全部视图一次性统一确定（以最高视图或既定设计高度为准，受视口上限约束），切换只更换内容，不得改变弹窗整体高度与位置；内容超出弹窗高度时在弹窗内部滚动。

#### Scenario: 切换 tab 高度不变

- **WHEN** 用户在带 tab 的弹窗中切换到内容高矮不同的另一 tab
- **THEN** 弹窗整体高度与位置保持不变，内容在弹窗内部滚动，不撑高弹窗

#### Scenario: 翻前后页高度不变

- **WHEN** 用户在带分页的弹窗中翻到前一页或后一页
- **THEN** 弹窗整体高度与位置保持不变，切换瞬间无跳变或抖动

#### Scenario: 视图往返切换高度一致

- **WHEN** 弹窗在列表与表单等不同视图之间往返切换多次
- **THEN** 每次呈现的弹窗高度始终一致，不随各视图内容各自收缩或扩张

### Requirement: 弹窗标题区与底栏固定不参与滚动

应用级弹窗 SHALL 采用标题区、内容区、底栏三段式结构：标题区（含关闭等操作）与底栏（footer，操作按钮）固定于弹窗上下两端，不参与滚动；只有内容区在内容超出弹窗高度时内部滚动。

#### Scenario: 内容滚动时标题与底栏保持固定

- **WHEN** 用户滚动多视图弹窗的内部内容
- **THEN** 标题区与底栏保持在原位，不随内容滚动，也不被内容压缩

#### Scenario: 设置弹窗内容滚动时标题与底栏保持固定

- **WHEN** 用户在设置弹窗中滚动设置项或展开滚动许可全文
- **THEN** 标题区与底栏保持在原位，只有内容区滚动

### Requirement: 弹窗内部滚动的滚动条槽位预留

内容超出弹窗高度、由内部滚动承接的弹窗 SHALL 预留滚动条槽位；滚动条的出现与消失 MUST NOT 引起弹窗宽度变化或内容横向位移。

#### Scenario: 滚动条出现不改变宽度

- **WHEN** 弹窗内部滚动区域因视图切换而出现或隐藏滚动条
- **THEN** 弹窗宽度与内容横向位置保持不变，无横向抖动

### Requirement: 分组切换控件交互语义统一

应用内分组切换控件（tablist）SHALL 使用一致的 ARIA 语义与键盘交互：tab 具备选中状态与对应内容面板的关联；非当前 tab MUST NOT 进入 Tab 键序列（roving tabindex）；垂直 tablist 使用上/下方向键、水平 tablist 使用左/右方向键在分组间移动并激活，Home/End 跳到首尾；切换分组只更换内容，不使焦点丢失。后续出现的同类控件 MUST 复用同一套实现与交互语义。

#### Scenario: 方向键与 Home/End 导航

- **WHEN** 焦点位于任一 tab
- **THEN** 对应方向键在分组间移动并激活目标分组，Home/End 跳到首个或末个分组

#### Scenario: Tab 键不落入非当前 tab

- **WHEN** 用户在当前 tab 上按 Tab 键
- **THEN** 焦点直接进入当前分组的内容区，不落在其他非当前 tab 上

#### Scenario: ARIA 关联与播报

- **WHEN** 读写屏聚焦任一 tab
- **THEN** 播报其选中状态，并可经关联定位到对应的内容面板

#### Scenario: 切换不丢失焦点

- **WHEN** 用户用方向键切换分组
- **THEN** 焦点停留在新激活的 tab 上并保持可见，不跳回文档其他位置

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
