# OpenSpecMarkdownReader 开发约定

OpenSpecMarkdownReader 是 Tauri 2 + React（Vite）桌面应用，专注 OpenSpec/SDD 文档审阅。

## 调试预览：一律使用热更新 dev 模式

预览代码改动**不要**通过 `npm run build:app` 重建 exe，统一使用：

```bash
npm run tauri dev
```

- 前端（`src/`）改动由 Vite HMR 即时生效，无需重启；CSS 与 React Fast Refresh 均保留应用状态。
- Rust（`src-tauri/`）改动由 tauri dev 监听并自动增量重建，以新进程重启 dev 实例，通常数秒；重启会丢失 dev 实例中未保存的编辑。
- dev 实例为 `src-tauri/target/debug/osmr.exe`，与已运行的 release exe 互不冲突、可并存；release 构建失败的原因通常与 dev 无关。
- dev 服务器固定端口 1420（strictPort）；`tauri dev` 启动失败时先检查端口占用（可能有残留 Vite 进程），并检查是否已有 dev 窗口在运行。
- 首次 `tauri dev` 需一次完整 dev 构建（较慢），之后均为增量。

agent 启动方式：用 Bash `run_in_background` 运行并重定向日志，监控日志确认 Vite 就绪（`ready in`）与 `Running target\debug\osmr.exe`；窗口界面效果由用户在桌面确认。dev 进程不会自行退出，验证完可结束它。

仅以下场景才构建 release：

- 验证发布产物 / 打安装包：`npm run build:app`（仅 exe）或 `npm run build:installer`（exe + NSIS）
- 性能预算测试（SC-001/SC-002 按 release 度量，见 README）
- 构建 release 前须先关闭正在运行的 release OpenSpecMarkdownReader（exe 被占用会覆盖失败）

## 质量门禁

提交前运行 `npm run verify:quick`：按未提交 diff（含未跟踪文件）精准选择切片，任一步失败即不提交。

- 改动含 `src/`、`tests/` 或前端配置 → 前端切片（typecheck → 前端测试 → eslint）；含 `vite.config.*`/`index.html` 时追加 Vite 生产构建。
- 改动含 `src-tauri/` 的 Rust 代码/集成测试/Cargo 配置 → Rust 切片（fmt → clippy → cargo test）。
- 改动命中扫描/渲染热路径（`src-tauri/src/scan.rs`、`markdown.rs`、`perf_*.rs` 测试）→ 自动追加 release 性能测试（SC-001/SC-002，按 release 度量）；其他 Rust 改动必要时用 `npm run verify:quick -- --with-perf` 强制。
- 仅文档/OpenSpec/脚本改动 → 自动跳过（打印改动清单）。

发布前（构建 release / 打安装包 / 性能基准前）运行 `npm run verify`：无条件全量验证（typecheck → 前端测试 → eslint → Vite 生产构建 → cargo fmt/clippy/test → release 性能测试）。

prettier 未纳入门禁（历史文件未全量格式化，`format:check` 基线为红）；新文件与改动文件请自行保持 prettier 风格。

## OpenSpec

涉及能力 spec（`openspec/specs/`）的应用行为变更必须走 OpenSpec 流程创建 change（proposal → spec delta → tasks），实现与归档使用 OpenSpec 对应 skill；纯脚本、文档或开发流程改动不建 change。