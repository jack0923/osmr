# Phase 1 Data Model: Markdown 桌面浏览与编辑

**Feature**: `001-markdown-browser-editor` | **Date**: 2026-12-03

本文件定义后端状态、前端视图状态与它们之间的数据形状。所有实体均为内存态；v1 不持久化索引或文档内容。
字段类型以 Rust/TypeScript 通用语义描述。

## 1. Workspace（工作区）

用户通过文件夹选择器显式授权的根目录，是所有文件访问的权限边界。

| 字段 | 类型 | 说明 |
|------|------|------|
| `rootPath` | `string` | 规范化后的绝对路径（内部比较用） |
| `displayPath` | `string` | 用户可读的原始绝对路径（界面展示用） |
| `openedAt` | `timestamp` | 打开时间 |
| `status` | `enum` | `idle` / `scanning` / `ready` / `error` |

**Validation**:
- 选择时必须存在且为目录，否则 `NOT_A_DIRECTORY`。
- `rootPath` 必须经 `canonicalize`；后续所有候选路径规范化后必须以 `rootPath` 为前缀（按路径组件比较，而非字符串前缀）。
- 同一时间仅一个活动工作区；打开新工作区会取消旧扫描并结束旧编辑会话。

**Relationships**: 一个 Workspace 包含 0..N 个 Tree Node；最多关联 1 个 Scan Job 与 1 个 Edit Session。

## 2. ScanJob（扫描任务）

| 字段 | 类型 | 说明 |
|------|------|------|
| `scanId` | `string` | UUID，事件过滤键 |
| `workspaceRoot` | `string` | 发起扫描时的授权根目录快照 |
| `status` | `enum` | `scanning` / `cancelling` / `completed` / `cancelled` / `failed` |
| `cancelFlag` | `Arc<AtomicBool>` | 后端取消标志 |
| `directoriesScanned` | `u64` | 已扫描目录数 |
| `filesFound` | `u64` | 已识别 Markdown 文件数 |
| `warnings` | `ScanWarning[]` | `{ path, reason }`，不中断扫描 |

**State transitions**:
- `scanning → completed`：遍历正常结束，发送 `scan://finished`。
- `scanning → cancelling → cancelled`：收到 `cancel_scan(scanId)` 或新扫描开始。
- `scanning → failed`：根目录不可访问等致命错误；仍发送终态事件。

**Rules**:
- 同一时间仅允许一个 `scanning` 任务。
- 批次事件可乱序到达前端？不要求；按 `scanId` 过滤，批次内条目无序，前端在 `finished` 后统一排序。

## 3. TreeNode（目录树节点）

| 字段 | 类型 | 说明 |
|------|------|------|
| `id` | `string` | 相对工作区根的路径，使用 `/` 分隔（稳定键） |
| `kind` | `enum` | `directory` / `file` |
| `name` | `string` | 显示名称 |
| `relativePath` | `string` | 相对路径（与 `id` 一致） |
| `parentId` | `string \| null` | 父目录的 `id`；根为 `null` |
| `hasMarkdown` | `boolean` | 是否直接或间接包含 Markdown 文件（扫描结束后剪枝用） |

**Rules**:
- 文件节点仅来自扩展名为 `.md` / `.markdown`（大小写不敏感）的普通文件。
- 名称以 `.` 开头的文件/目录不进入树。
- 符号链接不进入树。
- 扫描结束后，`hasMarkdown = false` 的目录节点被前端剪除。
- 排序：目录优先，其次文件，名称按大小写不敏感升序。

## 4. DocumentContent（文档读取结果）

| 字段 | 类型 | 说明 |
|------|------|------|
| `path` | `string` | 规范化绝对路径 |
| `relativePath` | `string` | 相对工作区路径 |
| `content` | `string` | 已去除 BOM、换行统一为 LF 的文本 |
| `hash` | `string` | 磁盘原始字节的 SHA-256（十六进制） |
| `eol` | `enum` | `lf` / `crlf`，保存时恢复 |
| `hadBom` | `boolean` | 原始文件是否含 UTF-8 BOM |
| `sizeBytes` | `number` | 原始字节数 |
| `modifiedAt` | `timestamp` | 供界面展示；不作为冲突判定依据 |

**Validation**:
- 路径必须位于当前工作区内；否则 `OUTSIDE_WORKSPACE`。
- 必须是普通文件（拒绝目录、符号链接）；否则 `NOT_A_FILE`。
- 字节数 ≤ 64 MiB；否则 `FILE_TOO_LARGE`。
- 必须为合法 UTF-8；否则 `DECODE_ERROR`，且不得进入编辑模式。

## 5. DocumentView（前端文档视图状态）

| 字段 | 类型 | 说明 |
|------|------|------|
| `document` | `DocumentContent \| null` | 当前打开文档 |
| `mode` | `enum` | `readonly` / `editing` |
| `editorText` | `string` | 编辑区当前文本（LF） |
| `baselineText` | `string` | 最近一次加载/保存后的文本，用于计算脏状态 |
| `isDirty` | `boolean` | `editorText !== baselineText` |
| `isSaving` | `boolean` | 保存进行中 |
| `conflict` | `ConflictInfo \| null` | 外部修改冲突信息 |

**State transitions**:
- `closed → readonly`：打开文档成功。默认只读。
- `readonly → editing`：用户点击“编辑”且 `begin_edit` 成功。
- `editing → editing`：输入变化（`isDirty` 重算）。
- `editing → saving → editing`：保存成功，更新 `baselineText` 与 `hash`。
- `editing → editing (conflict)`：保存检测到外部修改；不写盘，展示冲突提示。
- `editing → readonly`：用户点击“完成/退出编辑”、切换文档或关闭，且脏状态已解决（保存或明确放弃）。
- 切换文档/关闭窗口时若 `isDirty`，必须先弹确认；未确认不得离开。

## 6. EditSession（编辑会话，后端权威状态）

| 字段 | 类型 | 说明 |
|------|------|------|
| `sessionId` | `string` | UUID |
| `documentPath` | `string` | 会话绑定的规范化绝对路径（不信任前端二次传入） |
| `baseHash` | `string` | 最近一次读取/保存时的 SHA-256 |
| `eol` | `enum` | `lf` / `crlf` |
| `hadBom` | `boolean` | 保存时恢复 BOM |
| `createdAt` | `timestamp` | 会话开始时间 |

**Rules**:
- 全局最多一个活动会话；`begin_edit` 在已有会话时返回 `EDIT_SESSION_ACTIVE`。
- `begin_edit` 会重新计算磁盘哈希并与 `expected_hash` 比较；不一致返回 `CONFLICT`。
- `save_document` 仅接受 `sessionId` 与 `content`；路径、编码、换行均取自会话。
- 保存前重新读取磁盘并比较 `baseHash`；不一致返回 `CONFLICT`，会话保持活动。
- 保存成功后 `baseHash` 更新为新内容哈希。
- `end_edit` 幂等：未知或已结束的会话返回成功或 `NO_EDIT_SESSION`（前端忽略）。
- 无活动会话时任何写入请求返回 `NO_EDIT_SESSION`。

## 7. FindSession（查找会话，前端临时状态）

| 字段 | 类型 | 说明 |
|------|------|------|
| `query` | `string` | 当前关键词（去除首尾空白后为空则不执行） |
| `scope` | `enum` | `source`（编辑模式） / `rendered`（只读模式） |
| `matches` | `MatchRange[]` | `{ start, end, textNodeId? }`，按出现顺序 |
| `activeIndex` | `number` | 当前匹配下标，`-1` 表示无 |
| `matchCount` | `number` | 匹配总数 |

**Rules**:
- 仅作用于当前文档；切换文档或重新渲染时重置。
- 默认大小写不敏感；空查询不执行并清空结果。
- 只读模式在可见文本节点内匹配；编辑模式在源文本内匹配。两者匹配集合可能不同，界面须标明作用域。
- 静态高亮最多 5,000 个匹配；`matchCount` 与上一个/下一个导航覆盖全部匹配，当前项始终高亮。
- 上一个/下一个循环导航；无匹配显示“无结果”。

## 8. AppState（后端聚合状态）

| 字段 | 类型 | 说明 |
|------|------|------|
| `workspace` | `RwLock<Option<WorkspaceRoot>>` | 当前授权根目录 |
| `scan` | `Mutex<Option<ScanControl>>` | 当前扫描任务与取消标志 |
| `editSession` | `Mutex<Option<EditSession>>` | 当前编辑会话 |

**Rules**:
- 所有 command 在执行前读取并校验 `workspace`；不存在时返回 `NO_WORKSPACE`。
- `open_workspace` 按顺序：取消旧扫描 → 清空编辑会话 → 校验新目录 → 写入新根目录。
- 状态仅存于进程内存；应用重启后工作区与编辑会话清空。
- 图片读取不进入持久状态：`read_image` command 返回 MIME 与 Base64 字节，前端将其转换为
  Blob URL 并仅在内存中缓存；文档切换、关闭或重新渲染时释放。

## 9. 错误模型

所有 command 返回 `Result<T, AppError>`，`AppError` 序列化为：

```json
{ "code": "OUTSIDE_WORKSPACE", "message": "路径不在当前工作区内", "details": null }
```

| 错误码 | 触发条件 |
|--------|----------|
| `NO_WORKSPACE` | 尚未打开工作区 |
| `INVALID_PATH` | 路径为空、非法编码或无法规范化 |
| `OUTSIDE_WORKSPACE` | 规范化后不在授权根目录内 |
| `NOT_A_DIRECTORY` | 工作区选择目标不是目录 |
| `NOT_A_FILE` | 目标不是普通文件或为符号链接 |
| `NOT_FOUND` | 文件/目录不存在 |
| `FILE_TOO_LARGE` | 文档超过 64 MiB，或图片超过 32 MiB |
| `UNSUPPORTED_MEDIA_TYPE` | 图片扩展名不在允许列表内 |
| `DECODE_ERROR` | 非 UTF-8 或包含非法字节 |
| `NO_EDIT_SESSION` | 只读模式或无会话时尝试保存 |
| `EDIT_SESSION_ACTIVE` | 已有其他编辑会话 |
| `EDIT_SESSION_MISMATCH` | 会话 ID 与目标文档不匹配 |
| `CONFLICT` | 磁盘内容哈希与基线不一致 |
| `SCAN_CANCELLED` | 扫描被取消（通常不作为错误展示） |
| `IO_ERROR` | 其余文件系统错误（含保存失败） |

## 10. 关键不变量

1. 任何文件路径在访问前都必须通过“规范化 + 工作区前缀 + 非符号链接”校验。
2. 没有活动 EditSession 时，保存请求一律拒绝。
3. 保存只写入会话绑定的文件；前端无法指定其他路径。
4. 保存前必须通过哈希冲突检查；失败不得改动原文件。
5. 文档打开后默认 `readonly`；进入 `editing` 只能由显式用户动作触发。
6. 未保存修改不得在切换文档或退出应用时被静默丢弃。
7. 扫描不越过工作区根目录、不跟随符号链接、不产生跨目录全局索引。
8. 所有特权文件操作（读取、写入、图片读取）都必须通过参数校验的 Tauri command；
   不注册自定义 URI scheme 或通用 fs 插件。
9. 图片读取只接受工作区相对路径，校验 MIME、符号链接与大小；前端 Blob URL 仅为内存态。
