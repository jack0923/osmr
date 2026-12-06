# document-reading Specification

## Purpose

读取工作区内 Markdown 文档与 YAML 配置的文本与元数据(编码、行尾、BOM、哈希),供只读渲染与建立编辑会话使用。

## Requirements

### Requirement: 文档路径必须通过工作区约束
读取目标必须(SHALL)是绝对路径、不含 `..` 组件,规范化解析后必须位于当前工作区内,且必须是常规文件(非符号链接、非目录);扩展名必须是 `.md` / `.markdown` / `.yml` / `.yaml`;未打开工作区时读取被拒绝。

#### Scenario: 工作区外的路径被拒绝
- **WHEN** 请求读取的路径规范化后不在当前工作区内
- **THEN** 返回 OUTSIDE_WORKSPACE 错误,不返回任何内容

#### Scenario: 符号链接被拒绝
- **WHEN** 请求读取的路径是符号链接
- **THEN** 返回 NOT_A_FILE 错误

#### Scenario: 未打开工作区
- **WHEN** 尚未打开任何工作区时请求读取文档
- **THEN** 返回 NO_WORKSPACE 错误

#### Scenario: 非 Markdown 扩展被拒绝
- **WHEN** 请求读取扩展名不是 `.md` / `.markdown` / `.yml` / `.yaml` 的文件
- **THEN** 返回 UNSUPPORTED_MEDIA_TYPE 错误

#### Scenario: YAML 文档被接受
- **WHEN** 请求读取扩展名为 `.yaml` / `.yml` 的常规文件
- **THEN** 读取成功,返回内容与元数据

### Requirement: 文档必须按 UTF-8 解码并记录编码风格
文档必须(SHALL)按 UTF-8(可含 BOM)解码,无效 UTF-8 必须返回 DECODE_ERROR;内存中的内容始终统一为 LF 行尾,同时记录磁盘行尾风格(以首个行结束符为准,lf / crlf)与是否带 BOM,供保存时还原。

#### Scenario: CRLF 文档
- **WHEN** 磁盘文档使用 CRLF 行尾
- **THEN** 返回的内容为 LF 行尾,且报告 eol 为 crlf

#### Scenario: 带 BOM 的文档
- **WHEN** 磁盘文档以 UTF-8 BOM 开头
- **THEN** BOM 被剥离并标记为 true,内容本身不含 BOM 字符

#### Scenario: 无效 UTF-8
- **WHEN** 文档字节不是合法的 UTF-8
- **THEN** 返回 DECODE_ERROR,不返回内容

#### Scenario: 混合行尾以首个为准
- **WHEN** 文档同时包含 CRLF 与 LF 行尾
- **THEN** 首个出现的行结束符类型决定整个文档报告的 eol 风格

### Requirement: 读取必须返回哈希与元数据
读取响应必须(SHALL)携带原始字节的 SHA-256(小写十六进制)、字节大小与磁盘修改时间戳;该哈希是建立编辑会话的冲突基线。

#### Scenario: 正常读取
- **WHEN** 成功读取一个文档
- **THEN** 响应包含 content、hash、sizeBytes、modifiedAt、eol 与 hadBom

### Requirement: 文档大小上限为 64 MiB
超过 64 MiB 的文档必须(SHALL)拒绝读取并返回 FILE_TOO_LARGE;上限在元数据长度与实际读取内容长度上都必须生效。

#### Scenario: 超大文档被拒绝
- **WHEN** 文档字节数超过 64 MiB
- **THEN** 返回 FILE_TOO_LARGE,不读入内容

### Requirement: 读取响应必须携带内容类型
读取响应必须(SHALL)按扩展名标识内容类型:`markdown` 用于 `.md` / `.markdown`,`yaml` 用于 `.yml` / `.yaml`;前端据此选择渲染视图。

#### Scenario: YAML 文档返回 yaml 类型
- **WHEN** 成功读取 `.yaml` / `.yml` 文件
- **THEN** 响应包含内容类型字段且值为 `yaml`

#### Scenario: Markdown 文档返回 markdown 类型
- **WHEN** 成功读取 `.md` / `.markdown` 文件
- **THEN** 响应包含内容类型字段且值为 `markdown`