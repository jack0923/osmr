# Tasks: Markdown 桌面浏览与编辑

**Input**: Design documents from `/specs/001-markdown-browser-editor/`

**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/

**Tests**: 本清单包含测试任务。项目宪法 v3.0.0 的 Principle V 要求路径校验、HTML 清洗、沙箱策略、
目录扫描、文档解析、保存与冲突处理先写失败测试再实现，因此测试不是可选项。

**Organization**: 任务按用户故事分组，每个故事可独立实现与验证。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

本特性为 Tauri 双端应用：Rust 后端在 `src-tauri/`，React 前端在 `src/`，前端测试在 `tests/`，
本地门禁脚本在 `scripts/`。

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: 初始化 Tauri 2 + React/TypeScript 项目骨架、安全基线与本地门禁

- [X] T001 创建项目骨架：`src-tauri/src/{main.rs,lib.rs}`、`src/{main.tsx,App.tsx}`、`package.json`、`vite.config.ts`，目录结构按 plan.md §Project Structure
- [X] T002 [P] 在 `src-tauri/Cargo.toml` 配置 Rust 依赖：tauri、tauri-plugin-dialog、tauri-plugin-opener、serde、serde_json、thiserror、walkdir、sha2、tempfile、pulldown-cmark、ammonia、mime_guess、base64、uuid（不再需要 percent-encoding）
- [X] T003 [P] 在 `package.json` 配置前端依赖：react、react-dom、@tauri-apps/api、@tauri-apps/plugin-dialog、@tauri-apps/plugin-opener、@codemirror/state、@codemirror/view、@codemirror/lang-markdown、@codemirror/commands、@tanstack/react-virtual
- [X] T004 [P] 配置 `src-tauri/tauri.conf.json`：主窗口、`devUrl`（http://localhost:1420）、`frontendDist`、`use_https_scheme: false`、应用标识与图标
- [X] T005 在 `src-tauri/tauri.conf.json` 配置生产 CSP 与 devCsp（依赖 T004）：`img-src 'self' blob:`，不包含任何自定义 scheme；`connect-src` 含 `ipc: http://ipc.localhost`；生产禁止内联脚本
- [X] T006 [P] 配置 `src-tauri/capabilities/default.json`：`core:default`、`core:window:allow-destroy`、`dialog:allow-open`、`opener:allow-open-url`（仅 http/https）
- [X] T007 [P] 配置 `rustfmt.toml`、clippy 检查、ESLint/Prettier 与 npm scripts（dev/build/typecheck/test/lint）
- [X] T008 [P] 配置 `vitest.config.ts` 与 `tests/setup.ts`（jsdom、React Testing Library）
- [X] T009 在 `package.json` 定义门禁脚本：`typecheck`、`test`（`vitest run`）、`build`、`verify`（调用 `scripts/verify.ps1`）
- [X] T010 创建 `scripts/verify.ps1`：在 Windows 上依次执行 `npm run typecheck`、`npm test`、`npm run build`、`cargo fmt --manifest-path src-tauri/Cargo.toml -- --check`、`cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings`、`cargo test --manifest-path src-tauri/Cargo.toml`；任一步失败即退出非零
- [X] T011 验证 `npm run tauri dev` 可启动空壳窗口，`npm test`、`cargo test`、`npm run verify`（脚本见 `scripts/verify.ps1`）可运行（依赖安装后离线可执行）

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: 所有用户故事共享的状态、错误、路径安全、编码与 IPC 基础设施

**⚠️ CRITICAL**: 本阶段完成前不得开始任何用户故事

- [X] T012 [P] 先写失败测试：`src-tauri/tests/path_guard.rs` 覆盖 `data-model.md` `Workspace.rootPath` 的规范化、`..` 穿越、工作区外路径与符号链接拒绝（FR-004、FR-018）
- [X] T013 实现 `src-tauri/src/security/path_guard.rs`：路径规范化、按组件前缀校验 `data-model.md` `Workspace.rootPath`、拒绝符号链接（使 T012 通过）
- [X] T014 [P] 先写失败测试：`src-tauri/tests/encoding.rs` 覆盖 `data-model.md` `DocumentContent.content`、`DocumentContent.hadBom`、`DocumentContent.eol`、`DocumentContent.sizeBytes` 的 BOM、CRLF、非法 UTF-8 与 64MiB 上限（FR-022）
- [X] T015 实现 `src-tauri/src/encoding.rs`：UTF-8/BOM 与 LF/CRLF 读写、大小上限（使 T014 通过）
- [X] T016 [P] 实现 `src-tauri/src/state.rs` 的 `data-model.md` `AppState.workspace`、`AppState.scan`、`AppState.editSession`
- [X] T017 [P] 实现 `src-tauri/src/error.rs` 的 `data-model.md` `AppError.code`，包含 `UNSUPPORTED_MEDIA_TYPE` 等全部错误码
- [X] T018 [P] 按 `contracts/ipc-commands.md` §3 定义 `src/types/ipc.ts` 的 TS 类型（含 `ImageData`；`TreeEntry` 作为 `TreeNode` 的线上 DTO，`hasMarkdown` 由前端计算）
- [X] T019 [P] 实现 `src/api/commands.ts` 类型化 invoke 封装（含 `read_image`）与 `src/api/events.ts` 扫描事件订阅
- [X] T020 [P] 实现 `src/lib/errors.ts`：将 `data-model.md` `AppError.code` 映射为中文提示，含 `UNSUPPORTED_MEDIA_TYPE`
- [X] T021 实现 `src/App.tsx` 与 `src/styles/app.css` 基础布局（侧栏 + 内容区 + 空状态），并在 `src-tauri/src/lib.rs` 注册 dialog/opener 插件
- [X] T022 [P] 创建 `src-tauri/tests/common/mod.rs` 测试夹具（临时目录、Markdown 样例、CRLF/BOM/图片样例）

**Checkpoint**: 基础设施就绪，用户故事可以开始

---

## Phase 3: User Story 1 - 打开文件夹并按层级浏览 Markdown (Priority: P1) 🎯 MVP

**Goal**: 用户选择文件夹后递归扫描 Markdown，增量构建层级树，以只读模式渲染文档与本地图片

**Independent Test**: 打开含嵌套 `.md`/`.markdown`/`.html`/隐藏目录的样例文件夹，验证树内容、层级、只读渲染、本地图片、外链与远程资源阻断

### Tests for User Story 1 ⚠️

> **NOTE: 先写这些测试并确认失败，再进入实现**

- [X] T023 [P] [US1] 先写失败测试：`src-tauri/tests/scan.rs` 覆盖 `data-model.md` `TreeNode.kind`、`ScanJob.filesFound`、`ScanJob.warnings`，验证仅识别 `.md`/`.markdown`、大小写不敏感、跳过隐藏项/符号链接/`.html`、不可读目录告警（FR-002、FR-004、FR-005、FR-029）
- [X] T024 [P] [US1] 先写失败测试：`src-tauri/tests/markdown_sanitize.rs` 覆盖脚本/事件属性/`javascript:` 清除、远程与 `data:` 图片移除、本地图片输出 `data-local-image` 且无 `src`、任务复选框保留、http(s) 链接保留（FR-009、FR-011）
- [X] T025 [P] [US1] 先写失败测试：`tests/tree.test.ts` 覆盖 `data-model.md` `TreeNode.id`、`TreeNode.parentId`、`TreeNode.kind`、`TreeNode.hasMarkdown` 的扁平化、目录优先排序与空目录剪枝（FR-003）
- [X] T026 [P] [US1] 先写失败测试：`src-tauri/tests/image_command.rs` 覆盖 `data-model.md` `Workspace.rootPath` 与 `AppError.code`，验证 `read_image` 拒绝绝对路径/`..`/工作区外路径/符号链接/非图片扩展名/超过 32MiB，并返回正确 MIME 与 Base64（FR-004、FR-011）

### Implementation for User Story 1

- [X] T027 [US1] 实现 `src-tauri/src/scan.rs`：walkdir 递归扫描、隐藏项/符号链接过滤、批次与取消，维护 `data-model.md` `ScanJob.scanId`、`ScanJob.workspaceRoot`、`ScanJob.status`、`ScanJob.cancelFlag`、`ScanJob.directoriesScanned`、`ScanJob.filesFound`、`ScanJob.warnings` 与 `TreeNode.id`、`TreeNode.kind`、`TreeNode.name`、`TreeNode.relativePath`、`TreeNode.parentId`、`TreeNode.hasMarkdown`（使 T023 通过）
- [X] T028 [US1] 实现 `src-tauri/src/commands/workspace.rs` 的 `open_workspace`、`scan_workspace`、`cancel_scan`，维护 `data-model.md` `Workspace.rootPath`、`Workspace.displayPath`、`Workspace.openedAt`、`Workspace.status`
- [X] T029 [US1] 实现 `src-tauri/src/markdown.rs`：pulldown-cmark GFM 解析 + ammonia 白名单清洗 + 本地图片输出 `data-local-image` 占位（不输出 `src`），使用 `data-model.md` `DocumentContent.path`、`DocumentContent.content`（使 T024 通过）
- [X] T030 [US1] 实现 `src-tauri/src/commands/render.rs` 的 `render_markdown` command
- [X] T031 [US1] 按 `contracts/image-command.md` 实现 `src-tauri/src/commands/image.rs` 的 `read_image`，复用 `data-model.md` `Workspace.rootPath` 校验并返回 `{ mime, sizeBytes, dataBase64 }`（使 T026 通过）
- [X] T032 [US1] 实现 `src-tauri/src/commands/document.rs` 的 `read_document`，返回 `data-model.md` `DocumentContent.path`、`DocumentContent.relativePath`、`DocumentContent.content`、`DocumentContent.hash`、`DocumentContent.eol`、`DocumentContent.hadBom`、`DocumentContent.sizeBytes`、`DocumentContent.modifiedAt`
- [X] T033 [US1] 在 `src-tauri/src/lib.rs` 注册 US1 的 6 个 command：open_workspace、scan_workspace、cancel_scan、read_document、render_markdown、read_image
- [X] T034 [P] [US1] 实现 `src/lib/tree.ts`：按 `data-model.md` `TreeNode.id`、`TreeNode.parentId`、`TreeNode.kind`、`TreeNode.name`、`TreeNode.relativePath`、`TreeNode.hasMarkdown` 构建/排序/剪枝可见行（使 T025 通过）
- [X] T035 [US1] 实现 `src/components/WorkspaceTree.tsx`：使用 `@tanstack/react-virtual` 虚拟化渲染 `data-model.md` `TreeNode.id`、`TreeNode.kind`、`TreeNode.name`、`TreeNode.parentId`（依赖 T034）
- [X] T036 [P] [US1] 实现 `src/components/DocumentView.tsx` 只读渲染与文件头，绑定 `data-model.md` `DocumentView.document`、`DocumentView.mode`（默认 `readonly`）与 `DocumentContent.relativePath`
- [X] T037 [P] [US1] 创建 `src/components/EmptyState.tsx`：工作区为空、无 Markdown、加载失败等状态
- [X] T038 [P] [US1] 创建 `src/components/ModeBadge.tsx`：绑定 `data-model.md` `DocumentView.mode`，显示只读标识
- [X] T039 [P] [US1] 实现 `src/lib/images.ts` 与 `tests/images.test.ts`：查询 `img[data-local-image]`、调用 `read_image`、Base64 转 Blob URL、按 `data-model.md` `DocumentView.document` 生命周期缓存与 revoke
- [X] T040 [US1] 实现 `src/features/workspace/useWorkspace.ts`：文件夹选择、`open_workspace`、扫描事件、进度/警告、刷新与取消，消费 `data-model.md` `ScanJob.scanId`、`ScanJob.status`、`ScanJob.directoriesScanned`、`ScanJob.filesFound`、`Workspace.displayPath`、`Workspace.status`
- [X] T041 [US1] 实现 `src/features/document/useDocument.ts` 的只读打开流程，维护 `data-model.md` `DocumentView.document`、`DocumentView.mode` 与 `DocumentContent.hash`
- [X] T042 [US1] 在 `src/App.tsx` 集成树、只读视图、`EmptyState`、`ModeBadge`、图片解析与扫描进度/警告提示（FR-007、FR-008、FR-010）
- [X] T043 [US1] 在 `src/components/DocumentView.tsx` 拦截链接点击：仅 http(s) 调用 opener，其余 `preventDefault`（FR-011）
- [X] T044 [US1] 运行 US1 全部测试，并按 `quickstart.md` S1、S2、S6 手动验证

**Checkpoint**: US1 可独立演示——打开文件夹、浏览层级树、只读阅读文档与本地图片

---

## Phase 4: User Story 2 - 显式进入编辑模式并安全保存 (Priority: P2)

**Goal**: 默认只读；显式点击“编辑”进入当前文档编辑模式；显式保存、冲突检测、未保存提示

**Independent Test**: 只读状态下保存被拒绝；进入编辑修改并保存后文件更新；外部修改触发冲突且不覆盖；切换/关闭时拦截未保存修改

### Tests for User Story 2 ⚠️

- [X] T045 [P] [US2] 先写失败测试：`src-tauri/tests/edit_session.rs` 覆盖 `data-model.md` `EditSession.sessionId`、`EditSession.documentPath`、`EditSession.baseHash`、`EditSession.eol`、`EditSession.hadBom`、`EditSession.createdAt`，验证无会话拒绝保存、唯一活动会话、会话不匹配、起始哈希冲突（FR-013、FR-017、FR-018）
- [X] T046 [P] [US2] 先写失败测试：`src-tauri/tests/save_atomic.rs` 覆盖 `data-model.md` `EditSession.baseHash` 与 `DocumentContent.hash`、`DocumentContent.eol`、`DocumentContent.hadBom`，验证冲突不写盘、BOM/换行恢复、保存失败原文件不损坏、原子替换（FR-019、FR-020、FR-022）
- [X] T047 [P] [US2] 先写失败测试：`tests/mode.test.tsx` 覆盖 `data-model.md` `DocumentView.mode`、`DocumentView.isDirty`、`DocumentView.isSaving`、`DocumentView.conflict` 的默认只读、显式编辑、脏状态与无自动保存（FR-016、FR-021、SC-003）

### Implementation for User Story 2

- [X] T048 [US2] 实现 `src-tauri/src/security/edit_session.rs`，管理 `data-model.md` `EditSession.sessionId`、`EditSession.documentPath`、`EditSession.baseHash`、`EditSession.eol`、`EditSession.hadBom`、`EditSession.createdAt` 与 `AppState.editSession`（使 T045 通过）
- [X] T049 [US2] 在 `src-tauri/src/commands/document.rs` 实现 `begin_edit` 与 `end_edit`
- [X] T050 [US2] 实现 `save_document`：仅凭会话写入、`data-model.md` `EditSession.baseHash` 哈希冲突检测、按 `EditSession.eol`/`EditSession.hadBom` 编码、同目录临时文件 + 原子替换（使 T046 通过）
- [X] T051 [US2] 在 `src-tauri/src/lib.rs` 注册 `begin_edit`、`save_document`、`end_edit`
- [X] T052 [P] [US2] 实现 `src/components/MarkdownEditor.tsx`：CodeMirror 6 Markdown 源编辑
- [X] T053 [US2] 在 `src/components/DocumentView.tsx` 增加编辑模式与控件（编辑/保存/退出），绑定 `data-model.md` `DocumentView.mode`、`DocumentView.editorText`、`DocumentView.baselineText`、`DocumentView.isDirty`、`DocumentView.isSaving`
- [X] T054 [US2] 在 `src/features/document/useDocument.ts` 实现模式状态机与 `data-model.md` `DocumentView.document`、`DocumentView.mode`、`DocumentView.editorText`、`DocumentView.baselineText`、`DocumentView.isDirty`、`DocumentView.isSaving`、`DocumentView.conflict`（使 T047 通过）
- [X] T055 [P] [US2] 创建 `src/components/UnsavedChangesDialog.tsx`，依据 `data-model.md` `DocumentView.isDirty` 提供保存/放弃/取消
- [X] T056 [US2] 在 `src/App.tsx` 拦截窗口关闭事件：先 `preventDefault`，确认后调用 `destroy()`（FR-021）
- [X] T057 [US2] 创建 `src/components/ConflictDialog.tsx` 并在 `src/components/DocumentView.tsx` 集成，读取 `data-model.md` `DocumentView.conflict`，允许重新加载磁盘版本或取消保存（FR-020）
- [X] T058 [US2] 在 `src/features/document/useDocument.ts` 实现编辑预览：调用 `render_markdown` 并做 300ms 防抖；超大文档显示降级提示（FR-015）
- [X] T059 [US2] 验证只读模式下无可用保存入口且后端返回 `NO_EDIT_SESSION`，运行 US2 测试与 `quickstart.md` S3、S4、S7

**Checkpoint**: US2 可独立演示——默认只读、显式编辑、安全保存与冲突处理

---

## Phase 5: User Story 3 - 在文档内查找 (Priority: P3)

**Goal**: 在当前文档内查找文本，显示完整计数、静态高亮上限 5,000，并支持上一个/下一个遍历全部匹配

**Independent Test**: 打开较长文档，验证计数、高亮上限、循环导航、无结果状态，并在只读/编辑两种模式下可用

### Tests for User Story 3 ⚠️

- [X] T060 [P] [US3] 先写失败测试：`tests/find.test.ts` 覆盖 `data-model.md` `FindSession.query`、`FindSession.scope`、`FindSession.matches`、`FindSession.activeIndex`、`FindSession.matchCount`；验证大小写不敏感、空查询、无结果、循环导航，以及匹配数 >5,000 时只静态高亮前 5,000、计数完整、当前项始终高亮（FR-024~028）

### Implementation for User Story 3

- [X] T061 [US3] 实现 `src/lib/find.ts`：大小写不敏感匹配引擎，维护 `data-model.md` `FindSession.query`、`FindSession.scope`、`FindSession.matches`、`FindSession.activeIndex`、`FindSession.matchCount`，静态高亮上限 5,000（使 T060 通过）
- [X] T062 [P] [US3] 实现 `src/components/FindBar.tsx`：输入、完整匹配总数、静态高亮数量提示（超过 5,000 时显示“已高亮 5,000 / 总数 N”，当前项单独高亮）、上一个/下一个、关闭
- [X] T063 [US3] 在 `src/components/DocumentView.tsx` 实现只读视图的 DOM 文本高亮：最多 5,000 个静态 `<mark>`，当前匹配始终额外高亮（即使超出上限）；清除旧高亮并滚动到当前项
- [X] T064 [US3] 在 `src/components/MarkdownEditor.tsx` 实现 CodeMirror 装饰高亮：最多 5,000 个静态装饰，当前匹配始终以独立装饰（或选区）高亮并定位，即使超出上限
- [X] T065 [US3] 在 `src/features/find/useFind.ts` 集成查找状态，切换文档/重新渲染时重置，并标注作用域（源文本/可见文本）（FR-028）
- [X] T066 [US3] 运行 US3 测试与 `quickstart.md` S5，验证 1MB 文档首个匹配 ≤200ms（SC-004）

**Checkpoint**: 三个用户故事均可独立验证

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: 性能、安全、离线、范围与交付质量验证

- [X] T067 [P] 增加扫描性能测试/基准 `src-tauri/tests/perf_scan.rs`：1,000 个 Markdown 文件多层目录 3 秒内完成（SC-001）
- [X] T068 [P] 增加渲染性能测试/基准 `src-tauri/tests/perf_render.rs`：1MB ≤1 秒、10MB ≤3 秒可交互（SC-002）
- [X] T069 [P] 增加查找性能测试 `tests/find.perf.test.ts`：1MB 文档首个匹配 ≤200ms，并覆盖 5,000 高亮上限（SC-004）
- [X] T070 [P] 增加 10,000 条目目录树滚动性能测试 `tests/tree.perf.test.ts`：虚拟化后滚动 ≤16ms/帧（宪法 IV）
- [ ] T071 [P] 离线与遥测审计：检查依赖中无网络客户端/遥测 SDK，断网运行主流程，将结果记录到 `docs/security/offline-audit.md`（宪法 I）
- [X] T072 安全验证：补充 `src-tauri/tests/image_command.rs` 的越界/符号链接/MIME/大小测试，检查 CSP 与脚本清洗，执行 `quickstart.md` S7（FR-004、FR-011、FR-017）
- [X] T073 范围验证：检查 `src-tauri/src/lib.rs` 无创建/删除/移动/重命名 command、`src/components/WorkspaceTree.tsx` 不列 HTML、`src/App.tsx` 无导出入口（FR-023、FR-029~031、SC-007）
- [X] T074 在 `src/App.tsx` 与 `src/components/FindBar.tsx` 实现无障碍与快捷键：`Ctrl+F` 查找、`Ctrl+S` 保存、`Esc` 关闭查找/对话框，焦点管理与 ARIA 标签
- [X] T075 在 `src/styles/app.css` 与 `src/components/` 打磨 UI：加载态、空状态、扫描警告、只读/编辑标识、窄窗口布局
- [X] T076 在 Windows 上离线运行 `npm run verify`（`scripts/verify.ps1`）并将结果记录到 `docs/validation/local-gate.md`
- [ ] T077 按 `quickstart.md` S1~S7 完整手动验证，并执行轻量可用性协议（建议 5 名首次使用者），结果记录到 `docs/validation/usability.md`（SC-006）
- [X] T078 按 `src-tauri/tauri.conf.json` 的 bundle 配置执行 `npm run tauri build` 生成 Windows 安装包并做安装/启动冒烟测试
- [X] T079 [P] 更新 `README.md`：运行/测试命令、`npm run verify` 门禁、已知限制（单文档、UTF-8、查找高亮上限 5,000、HTML/导出不支持）
- [X] T080 [P] 依赖审计：运行 `cargo audit` 与 `npm audit`，将结果记录到 `docs/security/dependency-audit.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: 无依赖，可立即开始
- **Foundational (Phase 2)**: 依赖 Setup；阻塞所有用户故事
- **User Stories (Phase 3~5)**: 依赖 Foundational
  - US1、US2、US3 可并行（若人力允许），或按 P1 → P2 → P3 顺序
- **Polish (Phase 6)**: 依赖所需用户故事完成

### User Story Dependencies

- **US1 (P1)**: Foundational 后可开始；无其他故事依赖
- **US2 (P2)**: Foundational 后可开始；复用 US1 的文档读取与渲染，但编辑/保存可独立验证
- **US3 (P3)**: Foundational 后可开始；需要已打开文档，但查找逻辑可独立测试

### Within Each User Story

- 测试先写并确认失败（宪法 Principle V）
- 后端模型/安全模块 → command → 前端状态 → UI
- 每个故事完成后运行对应测试与 quickstart 场景

### Parallel Opportunities

- Phase 1 中 T002~T008 可并行（T005 依赖 T004；T009/T010 顺序执行）
- Phase 2 中 T012、T014、T016~T020、T022 可并行（T013 依赖 T012；T015 依赖 T014）
- US1 中 T023~T026 测试可并行；T034、T036~T039 可并行；T035 依赖 T034
- US2 中 T045~T047 测试可并行；T052、T055 可并行
- US3 中 T060 与 T062 可并行
- Polish 中 T067~T071、T079、T080 可并行
- 不同用户故事可由不同开发者并行

---

## Parallel Example: User Story 1

```bash
# 测试先行，可并行编写：
Task: "T023 [US1] scan tests in src-tauri/tests/scan.rs"
Task: "T024 [US1] markdown sanitize tests in src-tauri/tests/markdown_sanitize.rs"
Task: "T025 [US1] tree tests in tests/tree.test.ts"
Task: "T026 [US1] image command tests in src-tauri/tests/image_command.rs"

# 前端独立组件可并行：
Task: "T034 [US1] tree lib in src/lib/tree.ts"
Task: "T036 [US1] DocumentView in src/components/DocumentView.tsx"
Task: "T037 [US1] EmptyState in src/components/EmptyState.tsx"
Task: "T038 [US1] ModeBadge in src/components/ModeBadge.tsx"
Task: "T039 [US1] image resolution in src/lib/images.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. 完成 Phase 1: Setup（含 `scripts/verify.ps1`）
2. 完成 Phase 2: Foundational
3. 完成 Phase 3: US1
4. **STOP and VALIDATE**：运行 `npm run verify`，按 quickstart S1/S2/S6 独立验证浏览能力
5. 可演示后再进入编辑与查找

### Incremental Delivery

1. Setup + Foundational → 基础与本地门禁就绪
2. US1 → 验证 → 交付只读浏览 MVP
3. US2 → 验证 → 交付安全编辑
4. US3 → 验证 → 交付文档内查找
5. Polish → 性能/安全/离线/打包验证

### Parallel Team Strategy

- 团队先共同完成 Setup + Foundational
- 之后：开发者 A 负责 US1；开发者 B 负责 US2 的后端会话与保存；开发者 C 负责 US3 查找
- 前端组件与后端 command 按契约并行，最后在 App 层集成

---

## Requirement Coverage Map

| Requirement | Tasks |
|-------------|-------|
| FR-001 | T040, T042 |
| FR-002 | T023, T027 |
| FR-003 | T023, T025, T027, T034, T035 |
| FR-004 | T012, T013, T023, T026, T027, T031, T072 |
| FR-005 | T023, T027 |
| FR-006 | T023, T027, T040, T042 |
| FR-007 | T040, T042 |
| FR-008 | T042 |
| FR-009 | T024, T029, T030, T032, T036 |
| FR-010 | T036, T042 |
| FR-011 | T024, T029, T031, T033, T043, T072 |
| FR-012 | T036 |
| FR-013 | T045, T048, T049, T053 |
| FR-014 | T053, T054 |
| FR-015 | T052, T053, T058 |
| FR-016 | T047, T050, T053, T054 |
| FR-017 | T045, T048, T050, T059 |
| FR-018 | T045, T048, T050 |
| FR-019 | T046, T050 |
| FR-020 | T046, T050, T057 |
| FR-021 | T047, T054, T055, T056 |
| FR-022 | T014, T015, T032, T050 |
| FR-023 | T073 |
| FR-024 | T060, T061, T062 |
| FR-025 | T060, T061, T062, T063, T064 |
| FR-026 | T060, T062 |
| FR-027 | T060, T061 |
| FR-028 | T061, T065 |
| FR-029 | T023, T073 |
| FR-030 | T073 |
| FR-031 | T073 |
| SC-001 | T067 |
| SC-002 | T068 |
| SC-003 | T045, T059 |
| SC-004 | T066, T069 |
| SC-005 | T046, T050 |
| SC-006 | T077 |
| SC-007 | T023, T073 |

## Notes

- `[P]` 任务 = 不同文件、无未完成依赖
- `[Story]` 标签用于追踪用户故事
- 每个用户故事应可独立完成与验证
- 测试必须先失败再实现
- 每完成一个任务或逻辑组后提交（当前目录尚未初始化 git 时先忽略）
- 本地门禁 `npm run verify` 是 v3.0.0 宪法的主要质量门禁；CI 可选
- 避免：模糊任务、同文件冲突、破坏独立性的跨故事依赖
