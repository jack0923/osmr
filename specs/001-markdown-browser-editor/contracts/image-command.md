# Contract: `read_image` Command & Blob URL Flow

**Feature**: `001-markdown-browser-editor` | **Date**: 2026-12-03

本地图片不再通过自定义 URI scheme 提供。`render_markdown` 只输出占位标记，前端通过
`read_image` Tauri command 读取图片字节，再以 Blob URL 写入 `<img src>`。

## 1. Command

```ts
invoke<ImageData>("read_image", { path: "guide/assets/a.png" })

interface ImageData {
  mime: string;
  sizeBytes: number;
  dataBase64: string;
}
```

- `path`：**工作区相对路径**，使用 `/` 分隔，例如 `guide/assets/a.png`。
- 响应中的 `dataBase64` 为标准 Base64；前端解码为 `Uint8Array` 后创建 `Blob`。
- 该 command 是只读操作，不需要编辑会话。

## 2. 路径校验顺序

1. 当前存在活动工作区；否则 `NO_WORKSPACE`。
2. `path` 非空、不是绝对路径、不含 `..` 组件；否则 `INVALID_PATH`。
3. 将 `path` 拼接到工作区根目录，`canonicalize` 成功；否则 `NOT_FOUND`。
4. 规范化结果按路径组件比较，必须位于工作区根目录内；否则 `OUTSIDE_WORKSPACE`。
5. `symlink_metadata` 表明目标不是符号链接；否则 `NOT_A_FILE`。
6. 目标是普通文件；否则 `NOT_A_FILE`。
7. 扩展名在允许列表内（大小写不敏感）；否则 `UNSUPPORTED_MEDIA_TYPE`。
8. 文件大小 ≤ 32 MiB；否则 `FILE_TOO_LARGE`。
9. 读取字节并返回 MIME 与 Base64；读取失败返回 `IO_ERROR`。

## 3. MIME 白名单

| 扩展名 | MIME |
|--------|------|
| `.png` | `image/png` |
| `.jpg` / `.jpeg` | `image/jpeg` |
| `.gif` | `image/gif` |
| `.webp` | `image/webp` |
| `.bmp` | `image/bmp` |
| `.ico` | `image/x-icon` |
| `.avif` | `image/avif` |
| `.svg` | `image/svg+xml` |

MIME 仅由扩展名映射，不做内容嗅探；永远不会返回 `text/html` 或 `application/javascript`。

## 4. 渲染占位契约

`render_markdown` 对合法本地图片输出：

```html
<img data-local-image="guide/assets/a.png" alt="图" title="可选标题" width="..." height="...">
```

- **不输出 `src`**，浏览器不会发起任何文件或网络请求。
- `data-local-image` 的值是工作区相对路径，已通过渲染阶段校验。
- ammonia 白名单需允许 `img` 的 `data-local-image`、`alt`、`title`、`width`、`height` 属性；
  生成结果中不包含 `src`。
- 远程 `http(s)`、`data:`、`file:`、越界或缺失图片不输出 `<img>`，保留 `alt` 文本。

## 5. 前端解析与 Blob URL 生命周期

1. 注入清洗后的 HTML 后，查询 `img[data-local-image]`。
2. 对每个图片调用 `read_image({ path })`。
3. Base64 → `Uint8Array` → `Blob([bytes], { type: mime })` → `URL.createObjectURL(blob)`。
4. 设置 `img.src = objectUrl`，移除 `data-local-image`；失败时保留 `alt` 并显示错误占位。
5. 缓存键为 `documentPath + imagePath`；同一文档的编辑预览重渲染复用缓存，避免重复读取。
6. 文档切换、关闭、工作区切换或图片重新加载时，对所有缓存 URL 调用 `URL.revokeObjectURL`。
7. 渲染阶段已移除的图片不会出现在 DOM 中，无需前端处理。

## 6. CSP

```json
"img-src": "'self' blob:"
```

- 不需要 `data:`、`mdasset:` 或任何自定义 scheme。
- 远程图片即使通过原始 HTML 注入，也会被 CSP 阻止。
- 前端只把应用创建的 Blob URL 写入 `src`。

## 7. 安全不变量

1. `read_image` 是图片读取的唯一入口，且只接受工作区相对路径。
2. 路径在 command 内重新校验；不信任渲染阶段或前端的结果。
3. 不跟随符号链接；规范化后必须仍位于工作区根目录内。
4. 只返回白名单图片 MIME；不返回 HTML、脚本或任意二进制。
5. 不提供目录列表、写入、删除或重命名能力。
6. 错误响应不包含越界路径的完整内容。
7. 不注册自定义 URI scheme；不启用通用 fs 插件。
