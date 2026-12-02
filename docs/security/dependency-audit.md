# 依赖审计记录

**特性**: `001-markdown-browser-editor`  
**日期**: 2026-12-03

## 1. npm

命令：

```bash
npm audit --registry=https://registry.npmjs.org
```

结果：**found 0 vulnerabilities**。

首次审计发现开发依赖 `vitest@3.x` 及其传递依赖 `tinypool` / `@vitest/mocker` 存在
moderate / critical 级别的已知漏洞（GHSA-5gmw-xhrv-c9v3、GHSA-82fw-gwwq-j7x9、
GHSA-qxg6-89mg-rqv8）。这些仅影响本地测试工具链，不影响运行时；仍将其升级为
`vitest@5.1.2`（修复版本），升级后复测为 0 漏洞，全部 27 个前端测试通过。

生产依赖审计（`npm audit --omit=dev`）同样为 **0 vulnerabilities**。

为满足 Tauri CLI 的 JS/Rust 主次版本一致性检查，`@tauri-apps/api`、`plugin-dialog`、
`plugin-opener` 已分别固定为 `2.11.1`、`2.7.3`、`2.5.5`，与 `Cargo.lock` 中的
`tauri 2.11.6`、`tauri-plugin-dialog 2.7.3`、`tauri-plugin-opener 2.5.5` 对齐；
固定后再次执行 `npm audit` 仍为 **0 vulnerabilities**。

## 2. cargo

工具：`cargo-audit 0.23.0`（从官方 crates.io 源码包安装）。
数据库：RustSec `advisory-db` 本地克隆（2026-12-03，经系统代理获取），
已放置于 `~/.cargo/advisory-db`，可离线复用。

命令：

```bash
cargo audit --no-fetch --file src-tauri/Cargo.lock
```

### 首次审计（发现问题）

| 公告 | Crate | 版本 | 严重度 | 修复 |
|------|-------|------|--------|------|
| RUSTSEC-2026-0194 | quick-xml | 0.38.4 | 7.5 high | >= 0.41.0 |
| RUSTSEC-2026-0195 | quick-xml | 0.38.4 | 7.5 high | >= 0.41.0 |
| RUSTSEC-2026-0009 | time | 0.3.45 | 6.8 medium | >= 0.3.47 |

依赖链：`tauri-utils 2.9.3 → plist 1.8.0 → quick-xml 0.38.4 / time 0.3.45`；
`cookie/wry → time 0.3.45`。

### 修复与复测

`plist 1.10.5` 要求 `quick-xml 0.42.0` 与 `time >= 0.3.47`，因此：

```bash
cargo update -p plist --precise 1.10.5
cargo update -p time --precise 0.3.55
```

复测结果：**0 vulnerabilities，退出码 0**（quick-xml 0.42.0、time 0.3.55、plist 1.10.5）。

### 剩余警告（11 条，已接受）

- `chrono`、`proc-macro-error`、`unic-char-property`、`unic-char-range`、`unic-common`、
  `unic-ucd-ident`、`unic-ucd-version`：unmaintained，无可用修复版本（多为构建期/URL 解析传递依赖）。
- `zbus_names`、`zvariant`、`zvariant_derive`、`glib`：Linux 桌面依赖（Cargo.lock 包含但
  Windows 目标不编译），其中 glib 的不健全性仅影响 Linux 平台。
- 以上均无已修复版本；记录为发布前复检项，不阻断 Windows 交付。

## 3. 依赖精简与运行时安全

- 直接依赖清单见 `src-tauri/Cargo.toml` 与 `package.json`；无 HTTP 客户端、遥测或
  网络请求库直接依赖。
- `mime_guess`、`base64`、`uuid`、`sha2`、`tempfile`、`walkdir` 均为纯本地工具库。
- Tauri 核心的 `reqwest` 仅对移动端目标编译，Windows 构建不包含该运行时能力
  （见 `docs/security/offline-audit.md` §3.1）。
- 发布前应同时运行 `cargo tree --duplicates` 检查重复版本，并复核新增依赖。
