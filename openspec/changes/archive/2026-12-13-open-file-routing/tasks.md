# Tasks

## 1. 基础模型（后端）

- [x] 1.1 `state.rs` 为本地工作区增加单文件字段与访问方法，`WorkspaceResponse` 增加 `mode`/`singleFile`，更新全部构造点与现有测试；验证：`cargo test` 全过。
- [x] 1.2 `security/path_guard.rs` 新增“规范化内容文件”助手（校验绝对路径、存在、非符号链接、常规文件、内容扩展名），并补单元测试覆盖各拒绝分支。

## 2. 打开请求通道（后端）

- [x] 2.1 新增 `open_request` 模块：从 argv 提取路径（跳过可执行文件、忽略空值），在 `AppState` 增加有上限的待处理路径队列与 push/take 方法；用单元测试覆盖“跳过首项/保留多路径/忽略空串/队列上限”。
- [x] 2.2 在 `lib.rs` 注册 release 专属的 single-instance 插件（最先注册），回调写入队列、聚焦主窗口并发出 `open-request://pending`；`setup` 中捕获启动参数入队；新增 `take_open_requests` 命令。验证：`cargo test` 通过、`cargo clippy` 无警告、debug 构建不注册插件。
- [x] 2.3 新增 `open_file` 命令与实现：校验并规范化内容文件，父目录作为授权根，工作区状态置为 ready 并记录单文件模式；命令成功后停止旧监听且不启动新监听，关闭远程会话。验证：单元测试断言授权根、模式、响应字段，且非法输入返回既有错误码。

## 3. 归属路由（后端）

- [x] 3.1 新增 `resolve_open_path` 命令：返回 directory / workspaceFile（根、展示路径、相对路径、是否当前工作区）/ standaloneFile；当前工作区优先、否则最深已知根；注册表条目缺失或路径失效不参与判定。验证：临时目录单元测试覆盖目录、当前工作区、其他工作区、嵌套根、独立文件、失效条目六种情形。

## 4. 安装器文件关联

- [x] 4.1 `tauri.conf.json` 增加 `bundle.fileAssociations`（`md`、`markdown`，role Viewer，不声明 yaml）；验证：前端构建脚本测试读取配置断言关联存在，`tauri dev` 启动时配置校验通过。

## 5. 前端打开流程

- [x] 5.1 `api/commands.ts` / `types/ipc.ts` / `api/events.ts` 增加 openFile、resolveOpenPath、takeOpenRequests 封装、类型与 `open-request://pending` 订阅；验证：`tsc --noEmit` 通过。
- [x] 5.2 `useWorkspace` 增加单文件会话打开（仅一个树条目、就绪态、现场恢复）、`openWorkspace` 的 `openFile` 参数、启动时先 drain 打开请求再决定是否恢复、文件选择对话框；验证：新增前端测试覆盖启动请求优先、单文件会话、切换工作区并打开文件。
- [x] 5.3 `App.tsx` 统一运行中打开请求路由（原地打开 / 切换工作区 / 单文件）、复用未保存守卫并排队最新请求、窗口原生拖放与 Ctrl+O；验证：新增测试覆盖脏文档确认、取消丢弃、多路径只取第一个。
- [x] 5.4 入口与单文件界面：选择器与空状态增加“打开文件”，单文件会话侧栏显示“打开所在文件夹”并隐藏扫描/刷新入口；验证：组件测试断言入口存在、升级调用正确。
- [x] 5.5 运行 `npm run verify:quick`，确认 typecheck、前端测试、eslint、cargo fmt/clippy/test 全部通过。

## Workflow follow-up

- Windows 实机手测：安装包声明 .md 关联后的双击打开、卸载清理、运行中双击/拖图标经第二实例转交、拖放多文件提示。
- 项目评审通过后归档 change。