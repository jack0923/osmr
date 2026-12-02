# 离线与遥测审计

**特性**: `001-markdown-browser-editor`  
**日期**: 2026-12-03  
**宪法条款**: I（本地优先与离线可用）

## 1. 审计范围

- Rust 依赖树（`src-tauri/Cargo.lock`）与前端生产依赖树（`npm ls --omit=dev`）
- 应用注册的 Tauri command 与插件
- CSP、HTML 清洗与图片加载路径
- 运行时网络入口（HTTP 客户端、遥测/分析 SDK、更新器）

## 2. 方法

1. 检查 `src-tauri/Cargo.lock` 中是否存在 HTTP 客户端/遥测类 crate，并确认其目标平台与调用方。
2. 检查前端生产依赖是否包含网络请求库或分析 SDK。
3. 审查 `src-tauri/src/lib.rs` 注册的全部 command 与插件清单。
4. 审查 `tauri.conf.json` 的 CSP 与 `capabilities/default.json` 的能力集。
5. 复查渲染管线：远程图片、`data:` 图片与外链的处理方式。

## 3. 结果

### 3.1 Rust 与前端依赖

- 应用直接依赖（`serde`、`sha2`、`walkdir`、`pulldown-cmark`、`ammonia`、`tempfile`、
  `base64`、`uuid`、`mime_guess`）均不发起网络请求，也不包含遥测。
- `Cargo.lock` 中出现的 `reqwest` / `hyper` 来源于 Tauri 核心，并且只对
  `cfg(any(target_os = "android", all(target_vendor = "apple", not(target_os = "macos"))))`
  目标启用（见 `tauri` crate 的 Cargo.toml），Windows 桌面构建不编译该依赖，也不会被任何
  command 调用。
- 前端生产依赖为 React、CodeMirror 6、`@tanstack/react-virtual`、`@tauri-apps/api` 与
  dialog/opener 插件；未发现 `axios`、`fetch` 封装、分析 SDK 或遥测客户端。

### 3.2 Tauri 命令与插件

`src-tauri/src/lib.rs` 仅注册 9 个 command：

`open_workspace`、`scan_workspace`、`cancel_scan`、`read_document`、`begin_edit`、
`save_document`、`end_edit`、`render_markdown`、`read_image`。

- 不注册文件创建/删除/移动/重命名、任意读写、shell 执行或 HTTP 请求类命令。
- 插件仅 `tauri-plugin-dialog` 与 `tauri-plugin-opener`。
  - dialog 仅暴露 `dialog:allow-open`（文件夹选择）。
  - opener 仅允许用户点击 http(s) 外链后调用系统默认浏览器（`opener:allow-open-url`，
    scope 限定 `http://*`、`https://*`）。
- 不启用 `tauri-plugin-fs`、更新器、HTTP 插件或自定义 URI scheme。
  （`tauri-plugin-dialog` 在编译期依赖 `tauri-plugin-fs` crate，但该插件未初始化，
  能力清单中也未授予任何 fs 权限，因此没有 fs command 暴露给前端。）

### 3.3 远程资源阻断

- 生产 CSP：`default-src 'self'`、`script-src 'self'`、`img-src 'self' blob:`、
  `connect-src ipc: http://ipc.localhost`、`object-src 'none'`、`frame-src 'none'`。
- `render_markdown` 在 Rust 侧移除远程图片、`data:` 图片、`file:` 与越界图片；本地图片不输出
  `src`，仅输出 `data-local-image` 占位，经 `read_image` 读取后以 Blob URL 显示。
- 文档中的 http(s) 链接不会在 WebView 内导航；点击时 `preventDefault` 并交系统浏览器。
- 应用自身不包含遥测、崩溃上报或使用统计代码。

## 4. 离线运行验证

- 自动化测试（Rust `cargo test`、前端 `npm test`）不执行任何网络请求，可离线运行。
- 构建期需要访问 crates.io / npm registry；运行期无网络依赖。
- 本次审计环境无法真正断网执行 GUI 冒烟测试，已将“断网运行 S1–S5 主流程”列为
  发布前的人工检查项（见 `docs/validation/usability.md`）。

## 5. 结论

静态审计通过：Windows 运行时不存在应用层网络客户端，无遥测，远程资源在渲染与 CSP
两层被阻断。唯一未完成的验证项是物理断网下的 GUI 冒烟测试，需由发布负责人在真实
Windows 环境执行。
