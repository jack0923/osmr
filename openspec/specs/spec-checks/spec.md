# spec-checks Specification

## Purpose

为 OSMR 的 OpenSpec 文档审阅提供确定性的规格检查：从当前已加载工作区推导规格与变更模型，按 SL001–SL023 规则检查结构、一致性与语言问题，并在工具栏入口打开的通用右侧面板中分组呈现、筛选与跳转。

## Requirements

### Requirement: 工具栏通过通用右侧面板提供规格检查

右上角工具栏「设置」按钮旁 SHALL 提供规格检查入口按钮；点击后 SHALL 打开通用右侧面板并切换至检查内容。面板容器、打开/关闭状态与当前内容状态 SHALL 独立于检查功能，以便后续承载其他功能；本次 MUST NOT 添加空白预留入口或占位内容。面板 SHALL 与阅读区并排而非以模态遮罩遮挡阅读区，并 SHALL 适配窄窗口，保证两区域可访问且不溢出窗口。入口 SHALL 使用组件层按钮与图标并使用可读名称；无论是否已打开工作区，入口均可打开面板。面板 SHALL 提供可访问的关闭操作，关闭后焦点回到规格检查入口或当前打开面板的入口。

#### Scenario: 打开与关闭右侧面板

- **WHEN** 用户点击工具栏中「设置」旁的规格检查按钮
- **THEN** 打开右侧面板并显示检查内容与当前检查状态；用户关闭面板后焦点回到入口

#### Scenario: 面板已打开时切换至检查内容

- **WHEN** 通用右侧面板已打开且当前显示其他内容，用户点击规格检查按钮
- **THEN** 面板保持打开并切换至检查内容，不新增空白预留入口

#### Scenario: 窄窗口下并排使用

- **WHEN** 用户在窄窗口中打开右侧面板
- **THEN** 阅读区与面板仍并排且均可访问，面板内容可滚动，布局不溢出窗口

#### Scenario: 未打开工作区时的状态

- **WHEN** 尚未打开任何工作区时用户打开检查面板
- **THEN** 面板呈现尚未打开工作区的空状态，不读取文档也不显示误导性的检查结果

### Requirement: 检查结果基于当前已加载工作区实时计算

检查 SHALL 复用当前工作区扫描得到的文档条目与现有文档读取能力，仅读取 OpenSpec 主规格与变更的 proposal、tasks 及规格 delta 文件；MUST NOT 新增后端扫描命令或写入持久化存储。工作区加载完成、切换或刷新扫描后 SHALL 重新计算；计算中或扫描中 SHALL 呈现加载状态，不应展示上一工作区的结果。

#### Scenario: 工作区加载后得到结果

- **WHEN** 用户打开包含 OpenSpec 目录的工作区且扫描完成
- **THEN** 应用基于该工作区的规格与变更文件生成检查结果，无需再手动点击扫描或刷新

#### Scenario: 切换工作区丢弃旧结果

- **WHEN** 用户从一个已打开工作区切换到另一个工作区
- **THEN** 旧工作区的检查结果不再显示，计算完成后仅呈现新工作区结果

#### Scenario: 扫描进行中不提前报缺失

- **WHEN** 工作区扫描尚未完成时用户打开检查面板
- **THEN** 面板显示加载状态，不因文件条目尚未扫描到达而误报缺少 proposal 或 tasks

### Requirement: 结构检查识别缺失工件与畸形规格块

检查引擎 SHALL 实现以下 error 级别结构规则：SL001 变更缺少 `proposal.md`；SL002 变更缺少 `tasks.md`；SL003 规格 delta 指向主规格中不存在且未由 `ADDED` 章节引入的 capability；SL004 畸形 EARS/Gherkin 块（无所属 Requirement 的 Scenario、含 WHEN 无 THEN、含 GIVEN 无 THEN）；SL005 Requirement 正文为空。代码块中的内容 MUST 被忽略；仅作为 Scenario 归属的 Requirement 不算空正文；通过 `ADDED` 引入新 capability 的 delta MUST NOT 触发 SL003。

#### Scenario: 缺少必需文档

- **WHEN** 活动变更缺少 `proposal.md` 或 `tasks.md`
- **THEN** 分别产生 SL001 或 SL002 错误级别结果，并附带该变更位置

#### Scenario: 未知 capability 与 ADDED 例外

- **WHEN** 变更 delta 指向主规格不存在的 capability，且 delta 含 `## ADDED Requirements` 章节
- **THEN** 不产生 SL003；若 delta 不含 `ADDED` 章节则产生 SL003

#### Scenario: 畸形 Scenario 与空 Requirement

- **WHEN** 规格文档包含无所属 Requirement 的 Scenario、仅有 WHEN 或 GIVEN 而无 THEN 的 Scenario，或只有标题没有正文的 Requirement
- **THEN** 分别产生对应的 SL004 或 SL005 错误级别结果；`## Requirements` 章节标题不当作 Requirement

#### Scenario: 忽略围栏代码块

- **WHEN** Scenario 或关键字只出现在围栏代码块中
- **THEN** 不产生对应的结构检查结果

### Requirement: 一致性检查识别跨规格重复、归档引用与任务状态问题

检查引擎 SHALL 实现以下 warning 级别一致性规则：SL010 跨 capability 的近重复 Requirement 标题；SL011 活动变更的 proposal 或 tasks 引用已归档变更；SL012 tasks 从未提及变更 delta 触及的任何 capability；SL013 任务全部完成但变更未归档，或变更已归档但存在未完成任务。SL010 比较时 SHALL 忽略大小写、`Requirement:` 前缀与标点空白，并保留 Unicode 字母数字；SL011 引用匹配 SHALL 同时识别完整归档目录名与去掉 `YYYY-MM-DD-` 日期前缀后的名称，但 SHALL 忽略与当前主规格 capability 同名的裸名称（即 stripped slug 同时存在于当前 `repoSpecs` 时，仅该裸名不报告）；完整 `YYYY-MM-DD-slug` 引用仍 SHALL 报告。

#### Scenario: 跨 capability 近重复 Requirement

- **WHEN** 两个不同 capability 的规格文档包含规范化后相同的 Requirement 标题
- **THEN** 每个重复项产生 SL010，消息列出其他 capability；仅共享 `## Requirements` 章节标题不触发 SL010

#### Scenario: 引用已归档变更

- **WHEN** 活动变更的 proposal 或 tasks 提及某个已归档变更的目录名或去日期前缀名称，且该名称不是当前主规格 capability
- **THEN** 产生 SL011 并指向该活动变更的对应文件；变更提及自身名称不触发；仅提及与当前主规格 capability 同名的裸名称不触发，但完整 `YYYY-MM-DD-slug` 引用仍触发

#### Scenario: tasks 与规格及其完成状态

- **WHEN** 变更 tasks 未出现任何 delta capability 名，或任务完成状态与归档状态不一致（全部完成未归档、已归档仍有未完成项）
- **THEN** 分别产生 SL012 或 SL013 结果

### Requirement: 语言检查识别规范措辞问题

检查引擎 SHALL 实现以下语言规则：SL020（warning）规范文本中全小写的 `shall` 或 `must`；SL021（warning）同一句子或子句混用多个模态词（`MUST`/`SHALL`/`SHOULD`/`MAY`），逗号（`，`/`,`）与冒号（`：`/`:`）SHALL 作为子句分隔；SL022（warning）出现模糊词 `fast`、`quickly`、`appropriate`、`reasonable`、`etc.`、`as needed`；SL023（info）含模态词的规范句中出现无界量词 `some`、`several`、`many`。行内代码与围栏代码块 MUST 被忽略；SL021 必须按句子/子句分隔（分号、句号、感叹号、问号、逗号、冒号，含中文与英文标点）判定，不同句或不同子句中的模态词 MUST NOT 相互判为冲突。

#### Scenario: 小写模态词与代码忽略

- **WHEN** 规范行包含全小写 `shall` 或 `must`，而大写模态词或行内代码中的同类词出现
- **THEN** 仅全小写且不在代码中的用法产生 SL020

#### Scenario: 同子句模态冲突与跨句不冲突

- **WHEN** 同一子句出现两个不同模态词（如 `SHOULD` 与 `MUST`，或省略逗号直接混用 `SHALL`/`MUST`）
- **THEN** 产生 SL021；当一行包含多个以句号、分号、逗号、冒号等分隔的句子/子句且各子句仅一个模态词（如「SHALL 用 X，MUST NOT 用 Y」）时，不产生 SL021

#### Scenario: 模糊词与无界量词范围

- **WHEN** 规范文本出现配置中的模糊词，或含模态词的子句中出现无界量词
- **THEN** 分别产生 SL022 或 SL023；不含模态词的子句中出现 `some` 等词不产生 SL023；词必须作为完整单词匹配

### Requirement: 已归档变更默认跳过常规检查

检查 SHALL 默认跳过已归档变更的常规检查（SL001–SL005、SL010 的归档来源、SL011 作为引用来源、SL012、SL020–SL023），并保留 SL011 以已归档变更作为引用目标，以及 SL013 对已归档变更任务完成状态的检查。

#### Scenario: 归档变更不再报常规问题

- **WHEN** 已归档变更缺少 proposal 或 tasks，或其规格文本存在语言问题
- **THEN** 默认不产生这些常规检查结果

#### Scenario: 归档状态仍参与针对性检查

- **WHEN** 活动变更引用已归档变更，或已归档变更存在未完成任务
- **THEN** 仍分别产生 SL011 或 SL013 结果

### Requirement: 检查面板分组展示、筛选并支持跳转

检查内容 SHALL 将结果总数与 error、warning、info 各严重级别计数并入「全部 / 错误 / 警告 / 提示」标签页（每个标签同时显示其数量），不再单独显示重复的统计行，并支持按标签切换严重级别与文本筛选；标签上的计数 SHALL 始终反映全部结果而非筛选后的数量。结果 SHALL 按 change 或 spec 分组，每条 finding SHALL 仅显示严重级别图标、规则编号与简短标题一行，消息及位置 SHALL 保留供文本筛选与辅助技术读取，不再显示附加说明行。可跳转到对应文件的条目在点击后 SHALL 通过现有文档打开方式导航到该文件，面板保持打开；有可靠源位置且正文匹配时 SHALL 滚动并显著高亮对应内容；没有对应正文或无法可靠映射时 MUST NOT 高亮无关内容。无检查结果时 SHALL 显示简洁的「未发现问题」空状态；筛选后无匹配时显示无匹配空状态；加载与读取失败时显示相应状态。

#### Scenario: 标签页展示计数与筛选

- **WHEN** 检查结果包含多个严重级别，用户在面板中查看标签页或切换严重级别标签、输入文本筛选
- **THEN** 各标签内联显示全部/错误/警告/提示数量且不存在独立统计行；列表仅保留符合当前标签与文本条件的结果，标签计数仍反映全部结果

#### Scenario: 分组与条目信息

- **WHEN** 检查结果来自多个 change 或 spec
- **THEN** 列表按所属 change 或 spec 分组，每条条目仅显示严重级别图标、规则编号与标题一行，辅助技术仍可读取严重级别、消息与位置

#### Scenario: 点击条目跳转并保持面板打开

- **WHEN** 用户点击一条可定位到文件的结果
- **THEN** 应用打开对应 change 或 spec 文档且面板保持打开；若当前文档有未保存修改，先沿用现有未保存确认流程，取消确认或打开失败亦不自动关闭面板

#### Scenario: 精确高亮与不可定位结果

- **WHEN** 点击具有可靠源位置的检查结果且打开文档内容与检查时一致
- **THEN** 正文滚动到对应异常并高亮，即使同样文本重复也不标记其他位置；缺失文件、无锚点、内容已变或映射不确定时不高亮无关内容

#### Scenario: 清除旧高亮

- **WHEN** 选择其他结果、切换文档、进入编辑或关闭面板
- **THEN** 清除旧高亮；取消未保存确认或文件打开失败不改变当前定位

#### Scenario: 无结果空状态

- **WHEN** 当前工作区检查完成且没有任何 finding
- **THEN** 面板显示「未发现问题」空状态

### Requirement: 规则目录集中配置且检测引擎保持纯逻辑

规则编号、严重级别、标题、消息模板与词表 SHALL 集中在独立的配置模块中，检测逻辑 SHALL 位于另一个不依赖 Tauri、命令层或界面层导入的纯 TypeScript 模块中，便于单测与复用。每条规则（SL001–SL023）MUST 有对应单元测试覆盖触发条件与严重级别，并对已确认的误报场景（章节标题、跨句模态、中文标题规范化）进行回归验证。

#### Scenario: 规则集中且可单测

- **WHEN** 维护者调整规则严重级别、标题、消息模板或词表
- **THEN** 仅修改配置模块即可生效；检测模块不导入 Tauri、API 或 React 依赖，可在 vitest 中直接运行

#### Scenario: 每条规则均有测试

- **WHEN** 运行检查引擎单元测试
- **THEN** SL001–SL023 每条规则均有至少一个触发用例，并覆盖默认跳过归档变更与误报防护场景
