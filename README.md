# MDReader

本地优先的 Windows 桌面 Markdown 浏览器与编辑器（Tauri 2 + React 19 + Rust）。

打开一个文件夹后，应用递归扫描 `.md` / `.markdown` 文件并以可折叠层级树展示；扫描覆盖
所有目录，包括 `.claude` 等以 `.` 开头的隐藏目录，仅跳过符号链接；文档默认以
**只读**模式渲染，点击“编辑”后才会进入当前文档的编辑模式并显式保存；支持当前文档内查找。
所有扫描、解析、渲染与写入都在本机完成，运行时不联网、不收集遥测。

## 环境要求

- Windows 10 或更高版本（WebView2 Runtime）
- Rust 1.99+（`rustc --version`）
- Node.js 22+ 与 npm

## 运行

```bash
npm install
npm run tauri dev        # 开发模式
npm run build:app        # 仅生成 release exe（日常重建）
npm run build:installer  # 生成 release exe + Windows 安装包（NSIS）
```

> 首次打包时 Tauri 会下载 NSIS 工具链。若 GitHub 不可达，可设置系统代理，或使用
> `TAURI_BUNDLER_TOOLS_GITHUB_MIRROR=https://ghfast.top` 后重试。
> `npm run build:app` 不触发 NSIS，不需要该工具链；它使用 `--no-bundle`，不生成安装包。

## 构建入口

| 入口                      | 产物                                    | 说明                |
| ------------------------- | --------------------------------------- | ------------------- |
| `npm run build:app`       | `src-tauri/target/release/mdreader.exe` | 日常重建，跳过 NSIS |
| `npm run build:installer` | 上述 exe + NSIS 安装包                  | 发布用              |
| 双击 `build.cmd`          | 与 `build:app` 相同                     | 不打开终端时使用    |

- 构建前请**关闭正在运行的 MDReader**，否则 Windows 会因 exe 被占用而拒绝覆盖。
- 前端输入未变化时会跳过前端构建（内容哈希门控），无变更构建通常在数秒内完成。
- `npm run build` 仍只构建前端（供质量门禁使用）；`npm run tauri build` 仍为 Tauri
  原始命令。
- 构建耗时基准可通过 `npm run bench:build` 采集：

```bash
npm run bench:build -- -Label optimized -Scenarios no-change,frontend,rust
```

## 本地门禁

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
  - CSP 禁止脚本与远程资源；仅白名单 10 个 command，不启用 fs 插件或自定义 URI scheme。
- `src/`：React UI，仅通过类型化 `invoke` 与后端交互，不直接接触文件系统。
  - 目录树扁平化 + `@tanstack/react-virtual` 虚拟滚动。
  - CodeMirror 6 源文本编辑；查找同时覆盖只读可见文本与编辑源文本。

## 字体设置

顶栏“设置”打开个性化面板，可分别选择中文字体与英文字体：

- 默认中文字体为 **HarmonyOS Sans SC**，默认英文字体为 **JetBrains Mono**。
- 两款默认字体随安装包内嵌（`src/assets/fonts/`），在未安装字体、完全离线的干净
  Windows 环境仍然生效；字体资源原始大小约 16.6 MB，压缩后的安装包约 12.5 MB。
- 可选字体列表包含内嵌默认字体与本机已安装字体；系统字体通过无参数的
  `list_system_fonts` command 只读枚举，不返回路径或字体内容。
- 中文字体与英文字体独立设置；中文缺字时按脚本回退到内嵌默认字体。代码块与行内代码
  始终等宽：所选英文字体不是等宽字体时回退到内嵌 JetBrains Mono。
- 选择立即生效并保存在应用数据目录，跨重启保留；切换字体不会修改文档或触发保存。
- HarmonyOS Sans 按许可原样分发，设置面板显示使用声明与许可全文；JetBrains Mono 使用
  SIL OFL 1.1。字体许可详见 `src/assets/fonts/LICENSES/`。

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
- 字体设置仅支持字体族，不提供字号、字重、行距、主题或字体文件导入。
- 内嵌默认字体会明显增大安装包；字体列表来自系统字体目录，系统字体被卸载后回退默认。

## 目录索引

- `src/assets/fonts/`：内嵌默认字体、许可全文与来源/SHA-256 记录。
- `scripts/verify.ps1`：本地门禁。
- `scripts/build.ps1`、`scripts/build-frontend.mjs`、`scripts/bench-build.ps1`、`build.cmd`：
  构建入口、前端内容哈希门控与构建耗时基准。

## 许可证

[MIT](LICENSE) © 2026 MDReader contributors

字体许可：HarmonyOS Sans Fonts License Agreement（© Huawei Device Co., Ltd.）与
SIL Open Font License 1.1（JetBrains Mono），全文见 `src/assets/fonts/LICENSES/`。

仓库地址：<https://gitee.com/mnongclub/mdreader>
