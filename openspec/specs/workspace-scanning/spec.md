# workspace-scanning Specification

## Purpose

建立用户授权的唯一工作区,递归发现其中的 Markdown 文档与 YAML 配置,并以增量事件流驱动前端目录树。隐藏目录同样纳入扫描,结果分批流式交付。

## Requirements

### Requirement: 工作区必须唯一且需验证
系统必须(SHALL)只维护一个工作区:打开新文件夹时,进行中的扫描与已激活的编辑会话必须立即失效;选定的路径必须是存在的文件夹,否则拒绝。

#### Scenario: 打开存在的文件夹
- **WHEN** 用户选择存在的文件夹并请求打开
- **THEN** 系统将其作为工作区,返回规范化根路径与空闲(idle)状态

#### Scenario: 打开不存在或非文件夹的路径
- **WHEN** 所选路径不存在,或是一个文件而非文件夹
- **THEN** 系统拒绝并返回 NOT_A_DIRECTORY 错误,工作区保持不变

#### Scenario: 打开新工作区时清理旧状态
- **WHEN** 已有进行中的扫描或已激活的编辑会话时打开新文件夹
- **THEN** 旧扫描被取消、旧编辑会话被清除,新工作区成为唯一授权根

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

### Requirement: 扫描必须可取消且取消幂等
取消请求设置取消标记,扫描在条目边界立即停止并报告取消;取消未知或已结束的扫描 id 必须(SHALL)视为成功。

#### Scenario: 取消进行中的扫描
- **WHEN** 扫描进行中收到取消请求
- **THEN** 扫描立即结束,结果标记为 cancelled,工作区状态回到空闲(idle)

#### Scenario: 取消未知或重复的扫描 id
- **WHEN** 对未知的 scan_id 或已结束的扫描再次取消
- **THEN** 操作返回成功,不产生错误

### Requirement: 扫描生命周期事件必须携带标识
扫描必须(SHALL)以固定事件(started / batch / warning / finished / cancelled / failed)流式交付,每个事件携带 scan_id,前端据此忽略过期扫描的事件;成功结束时工作区状态置为 ready。

#### Scenario: 扫描成功结束
- **WHEN** 扫描完整执行完毕
- **THEN** 发出 finished 事件,携带最终目录数、文件数与警告数,状态置为 ready

#### Scenario: 工作区根目录不可访问
- **WHEN** 扫描启动后发现根目录已不可访问
- **THEN** 发出 failed 事件,工作区状态置为 error,不产生目录树条目