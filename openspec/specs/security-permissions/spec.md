# security-permissions Specification

## Purpose

跨命令的全局安全边界:统一路径约束、最小命令面、内容安全策略与稳定错误码。运行时保持离线:渲染与图片加载均不发起远程资源请求。

## Requirements

### Requirement: 所有文件访问必须受统一路径约束
来自前端的每个文件路径必须(SHALL)经统一校验:必须是绝对路径、拒绝 `..` 组件,规范化后按路径组件逐段判定必须位于授权工作区内;符号链接必须拒绝。

#### Scenario: 含 `..` 的路径在任何命令中拒绝
- **WHEN** 任意命令收到含 `..` 组件的路径
- **THEN** 返回 INVALID_PATH 错误,不访问文件系统

#### Scenario: 组件级包含判定
- **WHEN** 请求路径与工作区根共享前缀但不是其子目录(如同一盘的兄弟目录)
- **THEN** 视为工作区外并返回 OUTSIDE_WORKSPACE

### Requirement: 命令面必须最小化
应用必须(SHALL)只暴露固定的命令白名单(工作区打开/扫描/取消、工作区注册表读取/条目移除、工作区数据读取/写入、文档读取/编辑会话、渲染、图片读取、字体枚举、关闭确认);不得启用 Tauri fs 插件或自定义 URI scheme,前端不得有直接访问文件系统的途径。

#### Scenario: 前端能力边界
- **WHEN** 前端代码或其他注入内容尝试文件系统操作
- **THEN** 不存在任何可调用的通用文件系统 API,只能经白名单命令访问

### Requirement: 内容安全策略禁止远程资源与脚本
生产 CSP 必须(SHALL)只允许自身资源:脚本只来自应用自身,禁止 object / frame / form,外部连接只允许 IPC 通道;渲染出的文档 HTML 不得包含可执行脚本。

#### Scenario: 文档内容不能引入远程脚本
- **WHEN** 文档注明远程脚本或远程资源
- **THEN** CSP 与净化管线双重阻止其加载,运行时不产生网络请求

### Requirement: 外链与对话框必须受限
外链打开插件必须(SHALL)只允许 http/https 链接;对话框能力只用于选择文件夹。

#### Scenario: 非 http(s) 外链不能打开
- **WHEN** 渲染内容包含非 http(s) 协议的外链
- **THEN** 系统不会调用外部打开器,链接无法被打开

### Requirement: 稳定错误码契约
所有命令失败必须(SHALL)返回统一错误形状:机器可读 code(SNAKE_CASE 枚举)、简短 message 与可选 details;前端依赖 code 分流处理(如 CONFLICT 提示重新加载)。

#### Scenario: 错误响应形状稳定
- **WHEN** 任意命令失败
- **THEN** 响应为 `{ code, message, details }`,其中 code 取自固定枚举,不含不可解析信息