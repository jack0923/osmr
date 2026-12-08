# document-images Specification

## Purpose

前端获取文档内图片字节的唯一通道,覆盖本地与远程工作区。只接受工作区相对路径,类型与大小受白名单约束,数据以 Base64 交付前端。

## Requirements

### Requirement: 图片路径必须是工作区相对路径
图片读取只接受工作区相对路径:绝对路径、盘符与 `..` 组件必须(SHALL)一律拒绝。

#### Scenario: 绝对路径或盘符被拒绝
- **WHEN** 请求携带绝对路径或含盘符的路径
- **THEN** 返回 INVALID_PATH 错误

#### Scenario: 含 `..` 的路径被拒绝
- **WHEN** 请求携带带 `..` 组件的相对路径
- **THEN** 返回 INVALID_PATH 错误,不触碰文件系统

### Requirement: 图片必须位于工作区内且为普通文件
规范化解析后必须(SHALL)位于当前工作区内;符号链接与非普通文件必须拒绝。

#### Scenario: 工作区外图片被拒绝
- **WHEN** 请求的图片路径规范化后超出工作区
- **THEN** 返回 OUTSIDE_WORKSPACE 错误

#### Scenario: 符号链接被拒绝
- **WHEN** 请求的路径是符号链接或不是普通文件
- **THEN** 返回 NOT_A_FILE 错误

### Requirement: 仅允许白名单图片类型
仅允许 png / jpg / jpeg / gif / webp / bmp / ico / avif / svg 扩展名;MIME 类型完全由扩展名推导,不做内容嗅探;其他扩展名必须(SHALL)返回 UNSUPPORTED_MEDIA_TYPE。

#### Scenario: 白名单扩展名返回对应 MIME
- **WHEN** 请求读取扩展名为白名单类型的图片
- **THEN** 返回与该扩展名对应的 MIME 类型

#### Scenario: 不支持的类型被拒绝
- **WHEN** 请求读取扩展名不在白名单内的文件
- **THEN** 返回 UNSUPPORTED_MEDIA_TYPE 错误

### Requirement: 单图 32 MiB 上限
超过 32 MiB 的图片必须(SHALL)拒绝并返回 FILE_TOO_LARGE。

#### Scenario: 超大图片被拒绝
- **WHEN** 图片字节数超过 32 MiB
- **THEN** 返回 FILE_TOO_LARGE,不返回数据

### Requirement: 以 Base64 交付
成功读取必须(SHALL)返回 mime、sizeBytes 与 Base64 编码的 dataBase64。

#### Scenario: 正常读取
- **WHEN** 请求合法且图片存在
- **THEN** 响应包含 mime、sizeBytes 与 dataBase64 三个字段

### Requirement: 远程工作区的图片经远程通道读取

系统必须(SHALL)在远程工作区打开状态下经该工作区的远程连接读取图片字节,路径校验、位置包含判定、符号链接拒绝、类型白名单与 32 MiB 上限与本地工作区的约束完全一致,响应形状(mime、sizeBytes、dataBase64)相同;连接失败或远程读取失败返回对应错误码且不返回数据;本地工作区的图片读取行为不变。

#### Scenario: 远程图片成功读取
- **WHEN** 远程工作区内请求一个白名单类型的图片相对路径
- **THEN** 返回与本地一致形状的 mime、sizeBytes 与 Base64 数据

#### Scenario: 远程图片越界被拒绝
- **WHEN** 远程工作区内请求的图片路径规范化后越出远程根目录
- **THEN** 返回 OUTSIDE_WORKSPACE 错误,不读取任何远程数据

#### Scenario: 远程连接失败时返回错误
- **WHEN** 请求远程图片时连接中断且重连失败
- **THEN** 返回 CONNECTION_FAILED 错误,不返回数据,其他命令不受影响

#### Scenario: 本地图片读取不受影响
- **WHEN** 当前工作区为本地工作区,请求一个合法图片
- **THEN** 读取行为与远程能力引入之前完全一致