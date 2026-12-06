# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: 读取响应必须携带内容类型
读取响应必须(SHALL)按扩展名标识内容类型:`markdown` 用于 `.md` / `.markdown`,`yaml` 用于 `.yml` / `.yaml`;前端据此选择渲染视图。

#### Scenario: YAML 文档返回 yaml 类型
- **WHEN** 成功读取 `.yaml` / `.yml` 文件
- **THEN** 响应包含内容类型字段且值为 `yaml`

#### Scenario: Markdown 文档返回 markdown 类型
- **WHEN** 成功读取 `.md` / `.markdown` 文件
- **THEN** 响应包含内容类型字段且值为 `markdown`