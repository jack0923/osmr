# Contract: Tauri IPC Commands & Events

**Feature**: `001-markdown-browser-editor` | **Date**: 2026-12-03

前端通过 `@tauri-apps/api/core` 的 `invoke` 调用下列 command。所有 command 为异步；
参数以对象传递；失败时 reject 为 `AppError`（见 data-model.md §9）。

## 1. Commands

### 1.1 `open_workspace`

授权并切换到新的工作区根目录。

```json
// Request
{ "path": "D:\\notes" }

// Response
{
  "rootPath": "D:\\\\notes",
  "displayPath": "D:\\notes",
  "openedAt": 1764800000000,
  "status": "idle"
}
```

**Behavior**: 取消进行中的扫描 → 结束现有编辑会话 → 校验目录存在 → 规范化根路径 → 保存到内存。
**Errors**: `NOT_A_DIRECTORY`、`INVALID_PATH`、`IO_ERROR`。

### 1.2 `scan_workspace`

对当前工作区发起递归扫描（异步，结果通过事件返回）。

```json
// Request
{}

// Response
{ "scanId": "0f8fad5b-d9cb-469f-a165-70867728950e" }
```

**Behavior**: 若已有扫描，先取消；立即返回 `scanId`；后续通过 `scan://*` 事件推送。
**Errors**: `NO_WORKSPACE`、`SCAN_IN_PROGRESS`（新扫描已接管旧扫描时旧任务返回此码）。

### 1.3 `cancel_scan`

```json
// Request
{ "scanId": "0f8fad5b-d9cb-469f-a165-70867728950e" }

// Response
null
```

**Behavior**: 置取消标志；匹配的扫描任务在批次边界停止并发送 `scan://cancelled`。
不存在的 `scanId` 视为幂等成功。

### 1.4 `read_document`

读取并校验一个 Markdown 文档。

```json
// Request
{ "path": "D:\\notes\\guide\\intro.md" }

// Response
{
  "path": "D:\\\\notes\\\\guide\\\\intro.md",
  "relativePath": "guide/intro.md",
  "content": "# 标题\n\n正文……",
  "hash": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "eol": "lf",
  "hadBom": false,
  "sizeBytes": 12345,
  "modifiedAt": 1764800000000
}
```

**Errors**: `NO_WORKSPACE`、`INVALID_PATH`、`OUTSIDE_WORKSPACE`、`NOT_A_FILE`、`NOT_FOUND`、
`FILE_TOO_LARGE`、`DECODE_ERROR`、`IO_ERROR`。

### 1.5 `render_markdown`

把 Markdown 渲染为已清洗的 HTML。用于只读视图与编辑预览。

```json
// Request
{
  "path": "D:\\notes\\guide\\intro.md",
  "content": "# 标题\n\n![图](assets/a.png)\n"
}

// Response
{ "html": "<h1>标题</h1>\n<p><img data-local-image=\"guide/assets/a.png\" alt=\"图\"></p>" }
```

**Behavior**:
- `path` 必须是工作区内现有 Markdown 文件（用于解析相对图片路径与校验基准目录）。
- 返回 HTML 已通过 ammonia 白名单清洗；脚本、事件属性、`javascript:` 链接被移除。
- 本地图片不输出 `src`，而是输出 `data-local-image="<工作区相对路径>"` 占位；
  前端在注入后调用 `read_image` 获取字节并设置 Blob URL。
- 远程图片、`data:` 图片、`file:` 与越界/缺失图片被移除（`alt` 文本保留）。
- 仅保留 `http`/`https` 链接；其余链接的 `href` 被移除。
- HTML 可直接通过 `innerHTML` 注入（输出视为受信任的清洗结果）。

**Errors**: `NO_WORKSPACE`、`OUTSIDE_WORKSPACE`、`NOT_A_FILE`、`NOT_FOUND`、`IO_ERROR`。

### 1.6 `read_image`

读取工作区内图片并返回 Base64 数据；前端转换为 Blob URL 后写入 `<img src>`。

```json
// Request
{ "path": "guide/assets/a.png" }

// Response
{ "mime": "image/png", "sizeBytes": 12345, "dataBase64": "iVBORw0KGgo..." }
```

**Behavior**:
- `path` 必须是工作区相对路径（`/` 分隔），不得为绝对路径、包含 `..` 或指向根目录之外。
- 后端将其解析到当前根目录，规范化后按路径组件校验仍位于工作区内；拒绝符号链接与非普通文件。
- 扩展名必须在图片白名单内：`png`、`jpg`、`jpeg`、`gif`、`webp`、`bmp`、`ico`、`avif`、`svg`。
- 文件大小 ≤ 32 MiB；超出返回 `FILE_TOO_LARGE`。
- MIME 由扩展名白名单映射，不做内容嗅探；Base64 为标准编码。
- 前端将 Base64 解码为 Blob 并 `URL.createObjectURL`；文档关闭、切换或重新渲染时 revoke。

**Errors**: `NO_WORKSPACE`、`INVALID_PATH`、`OUTSIDE_WORKSPACE`、`NOT_A_FILE`、`NOT_FOUND`、
`FILE_TOO_LARGE`、`UNSUPPORTED_MEDIA_TYPE`、`IO_ERROR`。

### 1.7 `begin_edit`

为当前文档建立编辑会话；这是进入编辑模式的唯一后端入口。

```json
// Request
{ "path": "D:\\notes\\guide\\intro.md", "expectedHash": "9f86d0..." }

// Response
{ "sessionId": "6f9619ff-8b86-d011-b42d-00c04fc964ff", "eol": "lf", "hadBom": false }
```

**Behavior**: 校验路径 → 重新读取磁盘并计算哈希 → 与 `expectedHash` 比较（不一致返回 `CONFLICT`）
→ 若无其他活动会话则创建会话。
**Errors**: `NO_WORKSPACE`、`OUTSIDE_WORKSPACE`、`NOT_A_FILE`、`NOT_FOUND`、`DECODE_ERROR`、
`CONFLICT`、`EDIT_SESSION_ACTIVE`、`IO_ERROR`。

### 1.8 `save_document`

显式保存当前文档。**唯一写入口**。

```json
// Request
{ "sessionId": "6f9619ff-8b86-d011-b42d-00c04fc964ff", "content": "# 新标题\n" }

// Response
{ "hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", "sizeBytes": 21, "savedAt": 1764800001000 }
```

**Behavior**:
1. 会话必须存在且活动；否则 `NO_EDIT_SESSION`。
2. 从会话读取目标路径（不接受前端路径）。
3. 重新读取磁盘并计算哈希；与 `baseHash` 不一致 → `CONFLICT`，不写盘，会话保持。
4. 按会话的 `eol` 与 `hadBom` 编码内容。
5. 同目录临时文件写入 → `fsync` → 原子替换原文件（Windows 下对占用错误有限重试）。
6. 更新 `baseHash`，返回新哈希。

**Errors**: `NO_EDIT_SESSION`、`CONFLICT`、`EDIT_SESSION_MISMATCH`、`FILE_TOO_LARGE`、
`IO_ERROR`。失败时原文件必须保持不变。

### 1.9 `end_edit`

结束编辑会话；幂等。

```json
// Request
{ "sessionId": "6f9619ff-8b86-d011-b42d-00c04fc964ff" }

// Response
null
```

**Behavior**: 清除匹配的会话；未知 ID 返回成功。前端在退出编辑、切换文档、关闭窗口前调用。

## 2. Events

后端通过 `tauri::Emitter` 发送；前端用 `listen` 订阅并按 `scanId` 过滤。

### 2.1 `scan://started`

```json
{ "scanId": "uuid", "rootPath": "D:\\\\notes", "startedAt": 1764800000000 }
```

### 2.2 `scan://batch`

```json
{
  "scanId": "uuid",
  "entries": [
    { "id": "guide", "parentId": null, "kind": "directory", "name": "guide", "relativePath": "guide" },
    { "id": "guide/intro.md", "parentId": "guide", "kind": "file", "name": "intro.md", "relativePath": "guide/intro.md" }
  ],
  "directoriesScanned": 12,
  "filesFound": 34
}
```

- 批次大小由后端控制（约 200 条/批），避免高频 IPC。
- 条目可能重复（目录先作为路径出现，后作为节点出现）；前端按 `id` 去重合并。
- 批次内不保证排序；排序在 `finished` 后统一执行。

### 2.3 `scan://warning`

```json
{ "scanId": "uuid", "path": "D:\\\\notes\\\\locked", "reason": "permission_denied" }
```

### 2.4 `scan://finished`

```json
{
  "scanId": "uuid",
  "directoriesScanned": 120,
  "filesFound": 347,
  "warningCount": 2,
  "elapsedMs": 812
}
```

### 2.5 `scan://cancelled`

```json
{ "scanId": "uuid", "filesFound": 120, "elapsedMs": 300 }
```

### 2.6 `scan://failed`

```json
{ "scanId": "uuid", "error": { "code": "IO_ERROR", "message": "根目录不可访问", "details": null } }
```

## 3. 类型定义（前端）

```ts
type TreeEntryKind = "directory" | "file";

// 线上 DTO：对应 data-model.md 的 TreeNode；hasMarkdown 由前端计算，不在线上传输。
interface TreeEntry {
  id: string;
  parentId: string | null;
  kind: TreeEntryKind;
  name: string;
  relativePath: string;
}

interface DocumentContent {
  path: string;
  relativePath: string;
  content: string;
  hash: string;
  eol: "lf" | "crlf";
  hadBom: boolean;
  sizeBytes: number;
  modifiedAt: number;
}

interface ImageData {
  mime: string;
  sizeBytes: number;
  dataBase64: string;
}

interface AppError {
  code: string;
  message: string;
  details?: unknown;
}
```

## 4. 安全约束

- 所有接收路径的 command 必须在后端重新校验；前端传入的路径不可信。
- `save_document` 的目标路径只能来自 EditSession，不能来自请求体。
- `read_image` 只接受工作区相对路径，必须复用路径校验并拒绝符号链接；不返回非图片 MIME。
- 命令返回的错误不得包含越界路径的完整内容；`details` 仅用于冲突哈希等非敏感信息。
- 不注册文件创建、删除、移动、重命名、任意读写、shell 执行等 command。
- 不注册自定义 URI scheme 或通用 fs 插件；所有特权操作均通过上述 command 白名单。
