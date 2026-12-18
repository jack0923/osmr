# Design

## D1 打开失败不清理旧会话

- `open_workspace_impl` 与 `open_file_impl` 将 `reset_active_sessions` 移到路径、类型、扩展名等全部校验通过之后、写入新 `WorkspaceRoot` 之前；远程打开保持现有“连接与目录验证通过后才清理”的顺序。
- 命令层 `open_workspace` / `open_file` 仅在实现返回 `Ok` 时停止/重建监听与关闭远程会话，因此拒绝路径不产生任何副作用。
- 测试直接构造活动扫描（`AtomicBool` 标志）与编辑会话，调用失败打开后断言二者仍存在且取消标志未被置位。

## D2 多路径只处理首个受支持路径

- 新增前端共享辅助 `src/features/workspace/openPaths.ts`：`resolveFirstSupportedPath(paths, resolve)` 依序调用后端 `resolveOpenPath`，首个成功解析的路径即“受支持”（存在目录或 `.md`/`.markdown`/`.yml`/`.yaml` 文档，大小写不敏感，校验复用后端常量与守卫）；失败项跳过并记录首个错误，全部失败时抛出首个错误。
- 运行中 `handleOpenPaths` 与启动 `useWorkspace` 均使用该辅助；仅在选中路径后且原始路径多于一个时提示“一次只能打开一个文件或文件夹，其余已忽略”。单路径无效保持现有提示/回退；启动全部无效仍回退最近工作区恢复。
- 待确认排队保留最新一次请求的完整路径列表，确认后重新走同一筛选逻辑。

## D3 远程读取按需重连

- 在 `commands/mod.rs` 提供共享辅助：`remote_sftp_for_read` 在会话不存在时返回 CONNECTION_FAILED，存在但 `is_connected()` 为假时调用 `RemoteSession::reconnect()`（沿用既有 3 次连接尝试、退避与 `CONNECT_TIMEOUT`）；`reconnect_remote_sftp_for_read` 先 `close()` 再重建，用于已拿到的连接在读取中传输失败的情况。
- 远程文档与图片读取将实际 SFTP 操作抽为函数；首次失败若映射为 CONNECTION_FAILED，则强制重连并重试一次，重连或重试失败仍返回 CONNECTION_FAILED。权限、不存在、路径与类型错误不触发重连。
- 重连失败统一映射为 CONNECTION_FAILED，不触碰工作区状态、目录树或编辑会话。

## D4 编辑会话占用优先

- `begin_edit_impl` 在远程只读检查后立即锁定 `edit_session`，先判断 `is_some()` 返回 EDIT_SESSION_ACTIVE，再读取磁盘与校验扩展名和哈希基线；锁贯穿后续写入，避免并发下重复建立会话。

## D5 连接光标语义

- `src/styles/app.css` 将 `.markdown-body a` 的 pointer 规则收窄为 `.markdown-body a[href]`；`markdown.rs` 对非 http(s) 链接继续输出无 `href` 的 `<a>`，因此不会命中 pointer 规则。
- 样式守卫测试改为断言 `a[href]` 规则并断言不存在裸 `.markdown-body a` pointer 规则；Markdown 渲染测试断言非 http(s) 链接无 `href`、http(s) 链接保留 `href`。

## D6 文案覆盖 Markdown 与 YAML

- 扫描进度、空态、计数徽标、单文件提示、目录树 aria-label 与文件选择对话框标题改用“文档文件 / Markdown 与 YAML”类表述；内部标识与仅面向 Markdown 的编辑区/搜索测试文案保持原样。
