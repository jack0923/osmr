# Phase 0 Research: Markdown 桌面浏览与编辑

**Feature**: `001-markdown-browser-editor` | **Date**: 2026-12-03

本文件记录实现计划中关键技术决策、理由与被否决的替代方案。所有决策均以项目宪法 v2.0.0 为约束。

## R1. 桌面壳与前端技术栈

- **Decision**: Tauri 2.x + React 19 + TypeScript 5 + Vite 7。
- **Rationale**: 宪法已将 Tauri 2.x 固定为技术栈；Windows 上使用 WebView2（Chromium），渲染一致性好。
  React 生态成熟，CodeMirror 6 与虚拟列表集成成本低；Vite 是 Tauri 官方支持的前端构建方案。
- **Alternatives considered**:
  - Electron：包体与内存占用大，且宪法已排除。
  - Svelte/Vue：同样可行，但无额外收益，团队与生态默认选 React。
  - 纯原生 Rust UI：Markdown 渲染与富交互控件生态不足，开发成本高。

## R2. Markdown 渲染与 HTML 清洗

- **Decision**: 在 Rust 侧用 `pulldown-cmark` 解析（启用 tables、strikethrough、tasklists、footnotes），
  再经 `ammonia` 白名单清洗后返回 HTML。前端只负责注入已清洗的 HTML。
- **Rationale**: 解析与清洗移出 WebView 主线程，天然满足响应性；单一渲染管线避免前后端规则漂移；
  ammonia 作为纵深防御层，与严格 CSP 形成双重防护。`ENABLE_TASKLISTS` 会生成
  `<input type="checkbox" disabled>`，需在 ammonia 中显式允许 `input`，并仅允许
  `type="checkbox"`、`checked`、`disabled`（使用 `add_tag_attribute_values` 限制 `type` 取值，
  避免通用属性白名单放宽为任意 `type`）。
- **Alternatives considered**:
  - markdown-it + DOMPurify（前端）：解析与 DOM 清洗占用主线程，10MB 文档容易卡顿；DOMPurify 在
    大 HTML 上成本高。
  - comrak：功能更全但依赖更重，本项目只需 GFM 子集。
  - 完全禁用内联 HTML：更严格，但会破坏 `<br>`、`<details>` 等常见写法；选择“允许但清洗”。

## R3. 本地图片服务：`read_image` command + Blob URL

- **Decision**: 在 Rust 侧注册 `read_image(path)` command。`path` 必须是工作区相对路径；
  后端将其解析到当前授权根目录，复用 path guard 做规范化、根目录约束与符号链接拒绝，
  再校验图片扩展名与大小上限后读取字节，返回 `{ mime, sizeBytes, dataBase64 }`。
  `render_markdown` 不输出可加载的图片 URL，而是输出
  `<img data-local-image="<工作区相对路径>" alt="...">` 占位；前端 `src/lib/images.ts`
  逐个调用 `read_image`，把 Base64 解码为 Blob 并创建 Blob URL 写入 `src`，
  在文档关闭、切换或重新渲染时调用 `URL.revokeObjectURL` 释放。
  远程图片、`data:` 图片、`file:` 与越界路径在渲染阶段直接移除。
- **Rationale**: 满足宪法 II“所有特权操作 MUST 通过显式声明、参数校验的 Tauri command 白名单暴露”；
  不再依赖自定义协议或 asset protocol。Blob URL 避免把大体积 Base64 直接嵌入 DOM 且可显式释放；
  CSP 只需允许 `blob:`。图片路径在渲染与读取两处分别校验，形成纵深防御。
- **Alternatives considered**:
  - 自定义 URI scheme（原 `mdasset`）：逐请求校验方便，但不是 Tauri command，违反宪法 II，否决。
  - asset protocol + `tauri-plugin-persisted-scope`：静态 glob 作用域难以精确表达“仅当前工作区”，
    且 scope 会在重启后保留，违背最小权限。
  - 渲染时直接返回 data URL：HTML 体积膨胀、重复渲染重复传输，且难以释放内存。
  - `file://`：被 WebView 安全策略阻止，且无法做细粒度校验。

## R4. 只读强制与编辑会话

- **Decision**: 后端维护“编辑会话”。`begin_edit(path, expected_hash)` 校验路径与当前磁盘哈希后
  创建唯一会话并返回 `session_id`；`save_document(session_id, content)` 只接受会话 ID，
  路径从会话中取得（不信任前端再传路径）；无活动会话时保存一律返回 `NO_EDIT_SESSION`；
  `end_edit` 结束会话。全局最多一个活动会话，切换文档必须结束旧会话。
- **Rationale**: 直接满足 FR-017“只读写能力由系统强制执行，不能只靠 UI 禁用”。
  即使前端被绕过，没有会话也无法写入；路径不从前端传入进一步消除越权写入面。
- **Alternatives considered**:
  - 仅前端禁用保存按钮：不满足宪法与 FR-017。
  - 为只读/编辑各编译一个二进制：发布与维护成本过高。
  - 依赖文件系统只读属性：会改变用户文件属性，且无法表达“按文档、按时刻”授权。

## R5. 递归扫描与增量事件

- **Decision**: Rust `walkdir`（`follow_links(false)`）在 `spawn_blocking` 中扫描；通过
  `tauri::Emitter` 发送批量事件：`scan://started`、`scan://batch`、`scan://warning`、
  `scan://finished`、`scan://cancelled`。前端按 `scan_id` 过滤。扫描规则：
  - 仅识别 `.md` / `.markdown`（大小写不敏感）
  - 跳过名称以 `.` 开头的文件与目录
  - 跳过所有符号链接
  - 不可读目录记录警告后继续
  - 同一时间仅允许一个扫描；新扫描取消旧扫描（`cancel_scan(scan_id)` 置取消标志）
- **Rationale**: 满足 FR-002/004/005/006/007；批量事件降低 IPC 频率；取消标志简单可靠。
- **Alternatives considered**:
  - `ignore` crate：自带 gitignore 语义，不符合“展示全部 md”的需求。
  - 前端扫描：WebView 无文件系统权限，违反最小权限。
  - 全量扫描后一次性返回：不满足“增量呈现”。

## R6. 原子保存与外部修改冲突检测

- **Decision**:
  - 打开文档时计算内容 SHA-256 作为基线哈希。
  - 保存前重新读取磁盘内容并计算哈希；与基线不一致则返回 `CONFLICT`，不写入。
  - 写入使用目标目录内的 `NamedTempFile`：写入 → `sync_all` → `persist(target)`（同盘原子重命名）；
    在 Windows 上对 `Access denied` 做有限次短重试，失败则保留临时文件并返回 `IO_ERROR`。
  - 保存成功后更新基线哈希；失败时会话保持有效，可重试或重新加载。
- **Rationale**: 内容哈希比 mtime 更可靠（可捕获保留时间戳的编辑器）；同目录临时文件避免跨卷；
  `persist` 在目标存在时原子替换。显式 `fsync` 弥补 `persist` 不保证持久化的缺口。
- **Alternatives considered**:
  - 仅比较 mtime/size：外部工具可保留 mtime，漏检冲突。
  - 直接 `fs::write`：中途失败会截断原文件。
  - 先备份再写：产生额外文件，违背“不在用户目录写缓存”。

## R7. 编码与换行风格保留

- **Decision**: 仅接受 UTF-8（可含 BOM）。读取时记录 BOM 是否存在与首个换行风格（CRLF/LF）；
  编辑时统一为 LF，保存时恢复 BOM 与原始换行风格。非法 UTF-8 返回 `DECODE_ERROR`，禁止写回。
  单文件读取上限 64MiB（超出返回 `FILE_TOO_LARGE`），防止内存耗尽。
- **Rationale**: 满足 FR-022 与“保存不得损坏原文件”；避免编辑器把 CRLF 文件整体改写为 LF。
- **Alternatives considered**:
  - `encoding_rs` 自动探测 GBK 等编码：范围扩大、误判风险高，v1 不做。
  - 原样保留混合换行：模型复杂；v1 按首个换行风格统一并在文档中说明。

## R8. 编辑器与文档内查找

- **Decision**:
  - 编辑器使用 CodeMirror 6（`@codemirror/lang-markdown`，纯文本源编辑）。
  - 查找使用自研引擎，不启用 CodeMirror 默认搜索面板：
    - 编辑模式：在当前源文本上做大小写不敏感匹配，用 CodeMirror `Decoration` 高亮，
      通过设置 selection + `scrollIntoView` 定位当前匹配。
    - 只读模式：对渲染后可见文本做匹配，用 `<mark>` 包裹文本片段并滚动定位。
  - 两种模式的匹配集合可能不同（源文本 vs 可见文本），在实现中明确提示“查找当前视图中的文本”。
- **Rationale**: CodeMirror 默认搜索高亮依赖搜索面板打开，且无法覆盖只读渲染视图；自研引擎可统一
  查找栏的计数与上一个/下一个行为。1MB 文本的线性扫描远低于 200ms 预算。
- **Alternatives considered**:
  - `@codemirror/search` 默认面板：只覆盖编辑模式，且高亮与面板耦合。
  - 浏览器原生 `window.find()`：无法控制高亮、计数和跨模式行为。
  - 跨文本节点匹配：实现复杂且收益低；v1 限定单个文本节点内匹配，并记录为已知限制。

## R9. 目录树虚拟化

- **Decision**: 前端把树节点按展开状态扁平化为可见行数组，用 `@tanstack/react-virtual` 虚拟滚动；
  目录优先、文件其次，名称大小写不敏感排序；扫描结束后剪除不含 Markdown 的目录。
- **Rationale**: 满足 IV 与 10k 条目滚动预算；扁平化 + 虚拟化比递归虚拟树简单可靠。
- **Alternatives considered**:
  - 不虚拟化：10k 节点 DOM 过大，滚动掉帧。
  - `react-window`：能力相近，tanstack 的 API 更适合动态行高。

## R10. 安全配置：CSP 与能力

- **Decision**:
  - `tauri.conf.json` 生产 CSP（对象形式）：
    - `default-src 'self'`
    - `script-src 'self'`
    - `style-src 'self' 'unsafe-inline'`（CodeMirror 动态注入样式所需）
    - `img-src 'self' blob:`
    - `font-src 'self' data:`
    - `connect-src ipc: http://ipc.localhost`
    - `object-src 'none'`、`base-uri 'self'`、`form-action 'none'`、`frame-src 'none'`
  - `devCsp` 仅额外放宽 Vite HMR：`connect-src` 加 `http://localhost:1420 ws://localhost:1420`；
    `script-src` 允许 `'unsafe-inline'` 仅供 React Refresh 预置脚本，生产环境保持严格。
  - Capability 最小化：`core:default`、`core:window:allow-destroy`（未保存确认后强关窗口）、
    `dialog:allow-open`（文件夹选择）、`opener:allow-open-url`（仅 `http://*` 与 `https://*`）。
  - 不启用 `tauri-plugin-fs`；不注册自定义 URI scheme；文件与图片访问全部走 command。
  - 自定义应用 command 默认对所有窗口开放，因此只注册必要的 9 个 command，
    并在每个 command 内做参数与路径校验。
  - 渲染 HTML 中的链接点击统一拦截：仅 `http(s)` 交给 opener，其余 `preventDefault`，
    禁止 WebView 内部导航。
- **Rationale**: 满足宪法 II 与 FR-011/017/029；多层防护（sanitizer + CSP + command 校验 + 图片 command 校验）。
- **Alternatives considered**:
  - 允许 `script-src 'unsafe-inline'`：显著扩大 XSS 影响，否决。
  - 使用自定义协议提供本地图片：不是 Tauri command，违反宪法 II，否决。
  - 启用 fs 插件并配置 scope：运行时工作区变化使 scope 管理复杂，且权限面更大。
  - 允许 WebView 内导航处理外链：会把应用变成浏览器，且难以约束远程内容。

## R11. 测试策略

- **Decision**:
  - Rust：`cargo test` 单元/集成测试（`src-tauri/tests/`），覆盖路径越权、符号链接、
    扫描过滤与排序、Markdown 清洗、图片 command 的路径/MIME/大小校验、编辑会话、
    哈希冲突、原子保存与 BOM/EOL。
  - 前端：Vitest + React Testing Library + jsdom，覆盖树扁平化/剪枝、查找匹配与计数、
    `data-local-image` 解析与 Blob URL 释放、只读/编辑状态机、脏状态与错误映射；Tauri IPC 用 mock。
  - v1 不引入 `tauri-driver` E2E 作为阻塞门禁；提供手动 quickstart 场景，
    后续可加 Windows 冒烟测试。
- **Rationale**: 安全不变量集中在 Rust，可用快速、稳定的本地测试覆盖；E2E 依赖原生文件夹对话框，
  在 CI 中脆弱且成本高。
- **Alternatives considered**:
  - 仅 E2E：定位失败原因困难，运行慢。
  - Playwright + 浏览器模拟：无法覆盖真实路径与协议安全边界。

## R12. 已知风险与缓解

| 风险 | 影响 | 缓解 |
|------|------|------|
| WebView2 运行时版本差异 | 渲染/性能差异 | 以 Windows 10+ WebView2 为目标；避免实验性 Web API |
| 超大文档渲染（>10MB） | 首屏超过预算 | Rust 渲染 + 加载状态；超过阈值提示并允许取消/降级 |
| 目录极深或存在链接环 | 扫描卡住 | 不跟随符号链接；批次事件 + 取消；不限制深度但受取消保护 |
| Windows 文件占用导致重命名失败 | 保存失败 | 有限重试 + 保留临时文件 + 明确错误，不破坏原文件 |
| 只读/编辑状态漂移 | 意外写入 | 后端会话为唯一写入口；前端状态仅用于展示 |
| 本地图片过多/过大 | 内存占用与预览延迟 | 32 MiB 单图上限；Blob URL 缓存按文档复用并及时 revoke；预览防抖 |
| 查找高亮大量匹配 | 只读视图卡顿 | 静态高亮上限 5,000（FR-025）；完整计数与导航覆盖全部匹配；当前项始终高亮；逐文本节点高亮 |

## 参考

- Tauri CSP：https://v2.tauri.app/security/csp/
- Tauri Capabilities：https://v2.tauri.app/security/capabilities/
- Tauri Commands：https://v2.tauri.app/develop/calling-rust/
- Tauri Opener 插件：https://v2.tauri.app/plugin/opener/
- `tempfile::NamedTempFile`：https://docs.rs/tempfile/latest/tempfile/struct.NamedTempFile.html
- `pulldown-cmark`：https://docs.rs/pulldown-cmark/latest/pulldown_cmark/
- `ammonia`：https://docs.rs/ammonia/latest/ammonia/
- CodeMirror Search：https://codemirror.net/docs/ref/#search
