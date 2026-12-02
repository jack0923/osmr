# Implementation Plan: Markdown 桌面浏览与编辑

**Branch**: `001-markdown-browser-editor` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-markdown-browser-editor/spec.md`

## Summary

构建一个 Windows 优先、架构可跨平台的桌面 Markdown 浏览器/编辑器：用户选择本地文件夹后，应用在授权根目录内递归扫描 `.md` / `.markdown` 文件并增量构建层级树；文件默认以只读模式渲染，用户显式点击“编辑”后进入当前文档的编辑模式并显式保存；支持当前文档内查找。独立 HTML 文件浏览与导出不实现。

技术路线：Tauri 2.x（Rust 后端 + React/TypeScript 前端）。所有文件系统与写入能力收敛到参数校验的 Tauri command；Markdown 解析与 HTML 清洗在 Rust 侧完成（pulldown-cmark + ammonia）；本地图片通过 `read_image` command 读取并由前端以 Blob URL 呈现；CSP 严格限制脚本与远程资源；写入采用编辑会话 + 内容哈希冲突检测 + 原子落盘。

## Technical Context

**Language/Version**: Rust 1.99（edition 2024）；TypeScript 5.x；Node.js 22.23

**Primary Dependencies**:
- 桌面壳：Tauri 2.x；`tauri-plugin-dialog`（文件夹选择）、`tauri-plugin-opener`（外链）
- Rust：`serde`/`serde_json`、`thiserror`、`walkdir`、`sha2`、`tempfile`、`pulldown-cmark`、`ammonia`、`mime_guess`、`base64`、`uuid`
- 前端：React 19、Vite 7、`@tauri-apps/api`、`@codemirror/state`、`@codemirror/view`、`@codemirror/lang-markdown`、`@codemirror/commands`、`@tanstack/react-virtual`
- 测试：`cargo test`、Vitest、React Testing Library、jsdom

**Storage**: 仅本地文件系统；无数据库；v1 不持久化应用设置或索引（读取时临时计算）

**Testing**: Rust 单元/集成测试覆盖路径越权、扫描过滤、Markdown 清洗、图片 command 校验、原子保存与冲突；Vitest + RTL 覆盖树扁平化、查找（含 5,000 高亮上限）、`data-local-image` 解析与 Blob URL 释放、模式与脏状态；本地门禁 `npm run verify` 在 Windows 上离线运行 `cargo fmt --check`、`cargo clippy -D warnings`、`cargo test`、前端类型检查/测试/构建；可选 `tauri-driver` + WebdriverIO 冒烟测试（v1 不阻塞交付）

**Target Platform**: Windows 10+（WebView2）为第一优先；核心逻辑保持平台无关，可在 macOS/Linux 复用

**Project Type**: desktop-app（Tauri 双端：`src-tauri/` Rust 后端 + `src/` Web 前端）

**Performance Goals**:
- 1,000 个 Markdown 文件的多层文件夹：3 秒内出现可交互目录树，扫描增量呈现
- 1MB 文档首屏渲染 ≤ 1 秒；10MB 文档 ≤ 3 秒可交互
- 目录树滚动 ≤ 16ms/帧（60fps）
- 文档内查找首个匹配 ≤ 200ms（1MB 文档）
- 10,000 个目录条目下树与扫描不阻塞 UI

**Constraints**:
- 完全离线；无遥测；远程资源默认阻断
- 严格 CSP；脚本默认禁止；不启用通用 fs 插件或自定义文件协议
- 只读模式由后端强制执行（无编辑会话即拒绝写入）
- 所有路径规范化并限制在授权工作区内；扫描不跟随符号链接
- 仅支持 UTF-8 文本；保留原始 BOM 与换行风格（LF/CRLF）
- 仅 Markdown 文档；不实现 HTML 文件浏览、导出、跨文件搜索

**Scale/Scope**: 单窗口、单活动文档；单工作区；31 条功能需求、3 个用户故事；目录规模 10k 条目、文档规模 10MB

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| 宪法条款 | 要求 | 设计证据 | 状态 |
|----------|------|----------|------|
| I. 本地优先与离线 | 核心功能离线；无遥测；远程资源默认阻断 | 无网络客户端依赖；CSP `img-src` 仅 `'self'` 与 `blob:`；远程图片在渲染阶段剔除；外链仅由用户点击后交系统浏览器 | PASS |
| II. 不可信内容隔离渲染 | 文档视为不可信；沙箱 + 严格 CSP；特权操作走白名单 command；清洗为纵深防御 | Rust 侧 pulldown-cmark + ammonia 白名单清洗；CSP 禁止脚本/远程资源；不启用 fs 插件或自定义协议；仅注册 9 个参数校验 command（含 `read_image`） | PASS |
| III. 最小权限文件访问 | 仅访问显式打开的目录；写入默认禁止；编辑需显式；原子保存；冲突检测；不越界 | `open_workspace` 记录规范化根目录；扫描不跟随符号链接；`read_image` 仅接受工作区相对路径并复用路径校验；`begin_edit` 建立编辑会话，`save_document` 仅凭会话写入；SHA-256 基线哈希检测外部修改；临时文件 + 重命名；不创建/删除/移动文件 | PASS |
| IV. 大内容响应性 | 不阻塞 UI；增量扫描；虚拟化；优雅降级 | `spawn_blocking` 扫描 + 批量事件 + 取消；树扁平化后虚拟滚动；Markdown 渲染在 Rust 线程；编辑预览防抖；大文档显示加载/降级提示 | PASS |
| V. 测试优先与可验证质量 | 安全关键路径先写失败测试；本地 Windows 门禁 MUST 通过；CI 可选 | Rust 测试覆盖路径/清洗/扫描/图片/保存/会话；前端测试覆盖模式/查找/图片；`npm run verify` 作为离线本地门禁 | PASS |
| 技术约束与范围 | Tauri 2.x；Windows 优先、架构跨平台；仅 Markdown；依赖精简；本地状态在应用数据目录 | 技术选型符合；仅 `.md`/`.markdown`；依赖清单精简且无联网运行时；v1 无持久化状态 | PASS |

**结论**：无宪法违规，无需在 Complexity Tracking 中记录例外。

**Post-Design Re-Evaluation（Phase 1 完成后）**：复查 `data-model.md`、`contracts/` 与 `quickstart.md`，
各门禁仍为 PASS，且设计强化了约束：

- 写入路径进一步收敛：`save_document` 只接受会话 ID，目标路径由后端会话决定，前端无法指定。
- 只读强制点明确为后端 EditSession；契约中定义 `NO_EDIT_SESSION` 错误码与验收场景。
- `read_image` command 仅接受工作区相对路径，复用路径校验、拒绝符号链接并限定图片 MIME；前端以 Blob URL 呈现，未引入自定义协议或新的网络能力。
- 数据模型不含持久化索引或缓存，符合“不写入用户文档目录”和最小权限。
- quickstart 的 S3/S4/S7 覆盖只读强制、冲突处理与越界访问，可作为 Phase 2 验收依据。

**Outstanding Gates**：无。I1 已通过 FR-025 澄清（静态高亮上限 5,000）解决；
D2 已按宪法 v3.0.0 转为本地 Windows 门禁，任务在本次 `/speckit-tasks` 中补充。

未发现需要 Complexity Tracking 的新增复杂度。

## Project Structure

### Documentation (this feature)

```text
specs/001-markdown-browser-editor/
├── plan.md              # 本文件
├── research.md          # Phase 0：技术决策与替代方案
├── data-model.md        # Phase 1：实体、状态与校验规则
├── quickstart.md        # Phase 1：端到端验证指南
├── contracts/
│   ├── ipc-commands.md  # 前端 ↔ Rust command 契约
│   └── image-command.md # 本地图片读取 command 契约
└── tasks.md             # Phase 2 输出（由 /speckit-tasks 生成）
```

### Source Code (repository root)

```text
src-tauri/
├── Cargo.toml
├── build.rs
├── tauri.conf.json
├── capabilities/
│   └── default.json
├── icons/
├── src/
│   ├── main.rs
│   ├── lib.rs                    # Builder、插件与 command 注册
│   ├── error.rs                  # AppError 与错误码
│   ├── state.rs                  # 工作区、扫描任务、编辑会话状态
│   ├── encoding.rs               # UTF-8/BOM/换行风格读写
│   ├── security/
│   │   ├── mod.rs
│   │   ├── path_guard.rs         # 规范化、根目录约束、符号链接拒绝
│   │   └── edit_session.rs       # 编辑会话生命周期与哈希基线
│   ├── commands/
│   │   ├── mod.rs
│   │   ├── workspace.rs          # open_workspace / scan_workspace / cancel_scan
│   │   ├── document.rs           # read_document / begin_edit / save_document / end_edit
│   │   ├── render.rs             # render_markdown
│   │   └── image.rs              # read_image
│   ├── scan.rs                   # 递归扫描、过滤、批次事件
│   └── markdown.rs               # pulldown-cmark + ammonia 渲染管线
└── tests/
    ├── common/
    │   └── mod.rs
    ├── path_guard.rs
    ├── encoding.rs
    ├── scan.rs
    ├── markdown_sanitize.rs
    ├── image_command.rs
    ├── save_atomic.rs
    ├── edit_session.rs
    ├── perf_scan.rs
    └── perf_render.rs

src/
├── main.tsx
├── App.tsx
├── api/
│   ├── commands.ts               # 类型化 invoke 封装
│   └── events.ts                 # 扫描事件订阅
├── components/
│   ├── WorkspaceTree.tsx
│   ├── DocumentView.tsx
│   ├── MarkdownEditor.tsx
│   ├── FindBar.tsx
│   ├── ModeBadge.tsx
│   ├── UnsavedChangesDialog.tsx
│   ├── ConflictDialog.tsx
│   └── EmptyState.tsx
├── features/
│   ├── workspace/useWorkspace.ts
│   ├── document/useDocument.ts
│   └── find/useFind.ts
├── lib/
│   ├── tree.ts                   # 扁平节点 → 可见行、排序、剪枝
│   ├── find.ts                   # 大小写不敏感匹配与高亮范围
│   ├── images.ts                 # data-local-image 解析、Blob URL 缓存
│   └── errors.ts                 # 错误码 → 中文提示
├── styles/
│   └── app.css
└── types/
    └── ipc.ts                    # 与 contracts 对齐的 TS 类型

scripts/
└── verify.ps1                    # Windows 本地门禁（npm run verify）

tests/
├── tree.test.ts
├── find.test.ts
├── images.test.ts
├── mode.test.tsx
├── find.perf.test.ts
└── tree.perf.test.ts
```

**Structure Decision**: 采用 Tauri 双端布局。`src-tauri/` 持有全部文件系统、渲染与安全逻辑；`src/` 仅负责交互与展示，不直接接触文件系统。文档产物与源码分离，契约先行，便于 `/speckit-tasks` 按层拆分任务。
验证与审计产物（`docs/security/offline-audit.md`、`docs/security/dependency-audit.md`、
`docs/validation/local-gate.md`、`docs/validation/usability.md`）由 Phase 6 生成，不预先创建。

## Complexity Tracking

无宪法违规项，无需例外说明。
