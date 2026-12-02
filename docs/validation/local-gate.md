# 本地门禁记录

**特性**: `001-markdown-browser-editor`  
**日期**: 2026-12-03  
**命令**: `npm run verify`（`scripts/verify.ps1`）  
**结果**: **PASS** — “All gate checks passed.”

## 门禁步骤与结果

| 步骤 | 命令 | 结果 |
|------|------|------|
| 1 | `npm run typecheck` | PASS |
| 2 | `npm test`（Vitest 5.1.2） | PASS — 6 个测试文件 / 27 个测试 |
| 3 | `npm run build`（tsc + Vite 7） | PASS — index 806.06 kB（gzip 271.27 kB），仅有 >500 kB chunk 提示 |
| 4 | `cargo fmt --check` | PASS |
| 5 | `cargo clippy --all-targets -- -D warnings` | PASS — 0 warnings |
| 6 | `cargo test` | PASS — 55 个测试（含 4 个单元测试） |
| 7 | `cargo test --release --test perf_render --test perf_scan` | PASS — 3 个 release 性能测试 |

## 测试覆盖摘要

- **Rust（58 个 = 55 debug + 3 release 性能）**：工作区路径规范化/越界/`..`/符号链接拒绝；BOM、CRLF、非法 UTF-8 与
  64 MiB 上限；扫描扩展名过滤、隐藏项、符号链接、取消与告警；Markdown 清洗（脚本、事件属性、
  `javascript:`、远程/`data:`/越界图片、任务列表、表格、http(s) 链接）；`read_image`
  路径/MIME/大小/符号链接校验；编辑会话唯一性、哈希冲突、原子保存、BOM/EOL 恢复、
  只读文件保存失败保护；扫描与渲染性能预算。
- **前端（27 个）**：树扁平化、目录优先排序、空目录剪枝；大小写不敏感查找、完整计数与
  5,000 高亮上限、循环导航；`data-local-image` → Blob URL 解析、缓存与 revoke；
  默认只读、显式编辑、脏状态、无自动保存、保存冲突提示；1MB 查找与 10k 行扁平化性能。

## 性能测量

性能预算按**发布构建**度量（`cargo test --release`），因为 SC-002 描述的是
用户实际运行的应用，而 debug/测试 profile 的优化级别不同。

- 扫描 1,000 个 Markdown 文件：0.70s（预算 3s，SC-001）。
- 1MB 渲染：通过（预算 1s，SC-002）。
- 10MB 渲染：通过（预算 3s，SC-002）。宿主机同时运行其他租户/杀毒等进程，
  门禁期间总 CPU 占用约 40–57%；渲染是单线程的，因此测试在预热后测量
  **进程 CPU 时间**（空闲机上与墙钟一致），取 3 次的最快值，并同时输出墙钟样本。
- 1MB 文档查找引擎：<200ms（SC-004，Vitest 性能测试）。
- 10,100 行目录树扁平化：<16ms（宪法 IV，Vitest 性能测试）。

## 发布构建与冒烟测试（2026-12-03）

- `npm run tauri build`：前端的 TypeScript/Vite 构建通过；Rust release 构建通过。
  最终安装包在 Cargo 依赖安全升级（plist/quick-xml/time）与门禁复测通过后重新生成。
- NSIS 工具链首次下载时 GitHub 直连超时，使用 `TAURI_BUNDLER_TOOLS_GITHUB_MIRROR=https://ghfast.top`
  完成；随后通过系统代理（`127.0.0.1:7897`）直连官方 GitHub 重新下载 `nsis_tauri_utils`
  并成功打包，两种方式产物一致。
- 安装包：`src-tauri/target/release/bundle/nsis/MDReader_0.1.0_x64-setup.exe`
  （2,619,009 字节 / 2.50 MiB，SHA-256
  `7c55156ffe92bc59a8a7c9e962297223c66ad9329b00dea2ff805d32ad77cc26`）。
- 启动冒烟：`target/release/mdreader.exe` 运行，主窗口标题 `MDReader`。
- 静默安装：`setup.exe /S /D=<临时目录>` 退出码 0，安装 `mdreader.exe` 与 `uninstall.exe`。
- 已安装程序启动：主窗口标题 `MDReader`。
- 静默卸载：`uninstall.exe /S` 退出码 0，安装目录被移除。
- 开发模式：`npm run tauri dev` 启动 Vite（`http://localhost:1420`）并运行
  `target/debug/mdreader.exe`，窗口标题 `MDReader`。

> 说明：CLI 2.13 与 Rust `tauri` 2.11.6 之间存在 `__TAURI_BUNDLE_TYPE` 补丁警告；
> 本项目不使用 updater，安装、启动与卸载均正常。JS 包已按 CLI 要求与 Rust crate
> 主次版本对齐。

## 备注

- 门禁离线运行，仅依赖已安装的 npm 依赖与 Cargo 缓存。
- release 性能步骤首次执行需要编译 release 依赖（本机约 3–6 分钟），后续为增量执行。
- 性能断言使用 release 构建；debug `cargo test` 不包含性能预算断言。
- `dist/` 由 `npm run build` 生成；`cargo test` 的 Tauri 上下文编译依赖该目录存在，门禁顺序已覆盖。
