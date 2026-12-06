# Spec Delta

## MODIFIED Requirements

### Requirement: 扫描必须覆盖隐藏目录并跳过符号链接
递归扫描必须(SHALL)访问工作区内所有目录,包括以 `.` 开头的隐藏目录;符号链接必须跳过(不追踪、不报告);仅扩展名为 `.md` / `.markdown` / `.yml` / `.yaml`(大小写不敏感)的常规文件被收集为文档。

#### Scenario: 隐藏目录被扫描
- **WHEN** 工作区内存在 `.claude` 等以点开头的目录且其中包含 Markdown 文件
- **THEN** 这些文件出现在扫描结果中

#### Scenario: 符号链接被跳过
- **WHEN** 工作区内存在指向文件或目录的符号链接
- **THEN** 符号链接目标不被追踪,也不出现在目录树中

#### Scenario: 不可读目录产生警告但不中断
- **WHEN** 扫描遇到拒绝访问的目录
- **THEN** 产生一条包含路径与原因(如 permission_denied)的警告,扫描继续执行

#### Scenario: YAML 文件被收集
- **WHEN** 工作区内存在 `.yaml` / `.yml` 常规文件
- **THEN** 它们与 Markdown 文件一样作为文档条目出现在目录树中,并计入文件计数

### Requirement: 扫描结果必须增量流式交付
扫描结果必须(SHALL)按每批最多 200 条增量发出,每批携带累计的目录数与文件数;只有包含文档的祖先目录才以目录节点出现,每个节点带有稳定的 id 与 parent_id。

#### Scenario: 大批量结果分批到达
- **WHEN** 工作区内文档条目(Markdown 或 YAML)超过 200 条
- **THEN** 前端收到多个批次事件,每批不超过 200 条且携带累计计数

#### Scenario: 祖先目录节点自动补全
- **WHEN** 嵌套目录中的文档被收集
- **THEN** 尚未出现过的祖先目录以目录节点(带 id/parent_id 关系)随批次发出