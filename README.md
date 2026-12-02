# MDReader

本地优先的 Windows 桌面 Markdown 浏览器与编辑器（Tauri 2 + React 19 + Rust）。

打开一个文件夹后，应用递归扫描 `.md` / `.markdown` 文件并以可折叠层级树展示；文档默认以
**只读**模式渲染，点击“编辑”后才会进入当前文档的编辑模式并显式保存；支持当前文档内查找。
所有扫描、解析、渲染与写入都在本机完成，运行时不联网、不收集遥测。

## 环境要求

- Windows 10 或更高版本（WebView2 Runtime）
- Rust 1.99+（`rustc --version`）
- Node.js 22+ 与 npm

## 运行

```bash
npm install
npm run tauri dev      # 开发模式
npm run tauri build    # 生成 Windows 安装包（NSIS）
```

> 首次打包时 Tauri 会下载 NSIS 工具链。若 GitHub 不可达，可设置系统代理，或使用
> `TAURI_BUNDLER_TOOLS_GITHUB_MIRROR=https://ghfast.top` 后重试。

## 本地门禁（Constitution v3.0.0）

```bash
npm run verify
```

`scripts/verify.ps1` 依次运行：

1. `npm run typecheck`
2. `npm test`（Vitest + React Testing Library）
3. `npm run build`（Vite 生产构建）
4. `cargo fmt --check`
5. `cargo clippy --all-targets -- -D warnings`
6. `cargo test`（Rust 单元 + 集成测试）
7. `cargo test --release --test perf_render --test perf_scan`（SC-001/SC-002 性能预算）

任一步失败即返回非零状态。测试全部离线可运行；性能预算按发布构建度量。

单独运行：

```bash
npm run typecheck
npm test
npm run build
cargo test --manifest-path src-tauri/Cargo.toml

# SC-001 / SC-002 性能预算按发布构建度量
cargo test --release --manifest-path src-tauri/Cargo.toml --test perf_render --test perf_scan
```

## 架构与安全

- `src-tauri/`：全部文件系统、扫描、Markdown 渲染与写入逻辑。
  - 路径统一规范化并按组件校验位于授权工作区内，拒绝 `..` 与符号链接。
  - Markdown 由 `pulldown-cmark` 解析，`ammonia` 白名单清洗；本地图片以
    `data-local-image` 占位，经 `read_image` command 读取为 Blob URL。
  - 写入只能通过编辑会话：`begin_edit` 建立会话，`save_document` 仅接受会话 ID 与文本，
    路径/编码取自后端；保存前做 SHA-256 冲突检测，使用同目录临时文件 + 原子替换。
  - 只读模式由后端强制（无会话即 `NO_EDIT_SESSION`）。
  - CSP 禁止脚本与远程资源；仅白名单 9 个 command，不启用 fs 插件或自定义 URI scheme。
- `src/`：React UI，仅通过类型化 `invoke` 与后端交互，不直接接触文件系统。
  - 目录树扁平化 + `@tanstack/react-virtual` 虚拟滚动。
  - CodeMirror 6 源文本编辑；查找同时覆盖只读可见文本与编辑源文本。

## 已知限制（v1）

- 单窗口、单活动文档；不提供标签页或并排视图。
- 仅支持 UTF-8（可含 BOM）；保留原 BOM 与 LF/CRLF 风格。
- 文档读取上限 64 MiB，图片读取上限 32 MiB。
- 仅支持 `.md` / `.markdown`；不浏览独立 HTML 文件，不提供导出。
- 不提供文件创建、删除、移动或重命名。
- 查找大小写不敏感且仅在单个文本节点内匹配；静态高亮上限 5,000，
  匹配总数与上一个/下一个导航不受上限影响。
- 仅列出自定义图片扩展名白名单内的本地图片。
- 运行时完全离线；远程图片与 `data:` 图片在渲染阶段被移除。

## 目录索引

- `specs/001-markdown-browser-editor/`：规格、计划、数据模型、契约、任务与快速验证指南。
- `scripts/verify.ps1`：本地门禁。
- `docs/security/`：离线与依赖审计记录。
- `docs/validation/`：本地门禁与可用性记录。
- `site/`：无外部依赖的静态宣传单页与安装包下载。

## 许可证

[MIT](LICENSE) © 2026 MDReader contributors

仓库地址：<https://gitee.com/mnongclub/mdreader>
