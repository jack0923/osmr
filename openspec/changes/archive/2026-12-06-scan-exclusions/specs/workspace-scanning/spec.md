# Spec Delta

## MODIFIED Requirements

### Requirement: 扫描必须覆盖隐藏目录并跳过符号链接
递归扫描必须(SHALL)访问工作区内所有目录,包括以 `.` 开头的隐藏目录,但排除规则命中的路径除外;符号链接必须跳过(不追踪、不报告);仅扩展名为 `.md` / `.markdown` / `.yml` / `.yaml`(大小写不敏感)的常规文件被收集为文档。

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

#### Scenario: 命中排除规则的隐藏目录不被扫描
- **WHEN** 工作区内存在 `.git`(命中默认排除规则)与 `.claude`(未命中)两个隐藏目录,均含 Markdown 文件
- **THEN** `.claude` 下的文件出现在扫描结果中,`.git` 不出现任何条目

## ADDED Requirements

### Requirement: 未配置项目级记录时默认排除规则必须生效
工作区没有项目级排除记录时,扫描必须(SHALL)应用默认排除规则:对相对路径的每个路径段做大小写不敏感的同名精确匹配,任一规则命中即排除,被排除目录的整棵子树不遍历、不计数、不报告。

#### Scenario: 默认规则剪枝子树
- **WHEN** 工作区内存在 `node_modules` 目录且其中包含 Markdown 文档
- **THEN** 目录树不出现 `node_modules` 及其子孙的任何条目,目录数与文件数不包含其内容,其他目录下的文档照常出现

#### Scenario: 同名文件不被误伤
- **WHEN** 工作区内存在名为 `node_modules.md` 的文档
- **THEN** 该文档正常出现在目录树中并计入文件计数

#### Scenario: 仅大小写不同的目录同样命中
- **WHEN** 工作区内存在名为 `Node_Modules` 的目录
- **THEN** 该目录与 `node_modules` 一样被排除

### Requirement: 项目级排除记录整体取代默认规则
存在针对当前工作区的项目级排除记录时,扫描必须(SHALL)以记录中的规则集合整体取代默认规则;记录仅对所属工作区生效。

#### Scenario: 记录取代默认规则
- **WHEN** 工作区的项目级记录仅含 `target` 规则,且工作区同含 `target` 与 `node_modules` 目录
- **THEN** `target` 不出现任何条目,`node_modules` 下的文档正常出现

#### Scenario: 记录不跨工作区生效
- **WHEN** 工作区 A 存在项目级记录而工作区 B 没有,打开工作区 B
- **THEN** 工作区 B 应用默认排除规则,不沿用工作区 A 的记录

### Requirement: 非法排除规则不影响扫描
无法编译或超出数量上限的排除规则必须(SHALL)被忽略,其余有效规则照常生效,扫描不因排除规则配置失败。

#### Scenario: 无效规则被忽略
- **WHEN** 项目级记录包含一条无法编译的正则与一条有效规则
- **THEN** 有效规则照常排除对应路径,无效规则被忽略,扫描正常完成