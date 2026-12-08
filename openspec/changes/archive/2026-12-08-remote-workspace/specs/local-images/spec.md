# Spec Delta

## ADDED Requirements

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