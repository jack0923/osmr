<!--
Sync Impact Report
==================
Version change: 2.0.0 → 3.0.0
Bump rationale: MAJOR — Principle V 的质量门禁由"CI 至少覆盖 Windows"重定义为
"本地 Windows 门禁 MUST 通过，远程 CI 改为可选增强"；非协商的强制机制发生变化，
2.x 下"必须存在 CI"的合规前提不再成立。

Modified principles:
- V. 测试优先与可验证质量 — 本地 Windows 门禁成为 MUST；远程 CI 改为可选增强
  （若启用仍需至少覆盖 Windows）

Modified sections:
- 开发工作流与质量门禁 — 新增"本地门禁"条目，定义 `npm run verify` 的覆盖范围与失败阻断规则

Added principles:
- (none)

Added sections:
- (none)

Removed sections:
- (none)

Follow-up TODOs:
- (none — 无待定占位符)
-->

# MDReader Constitution

## Core Principles

### I. 本地优先与离线可用 (Local-First & Offline)

所有核心功能 MUST 在完全离线下可用：打开、解析、渲染、编辑与保存本地 Markdown 文件不得依赖网络。
应用 MUST NOT 收集遥测或分析数据，MUST NOT 将文件内容、路径或使用记录发送到任何外部服务。
远程资源（图片、字体、样式、脚本、iframe）默认 MUST 被阻断；仅在用户对当前文档显式授权后才可放行。
文档中的 http(s) 链接 MUST 交由系统浏览器打开，MUST NOT 在应用内导航。

**Rationale**: 本应用处理用户磁盘上的私人文档。默认离线与默认阻断远程资源，是防止数据外泄与
远程代码执行的第一道防线，也让应用行为可预测、可审计。

### II. 不可信内容隔离渲染 (NON-NEGOTIABLE)

被打开的 Markdown 文档 MUST 被视为不可信输入，Markdown 中的内联 HTML 同样不可信。
渲染 MUST 在 WebView 沙箱中完成，并施加严格 CSP：默认禁止脚本执行、禁止加载远程资源。
前端 WebView MUST NOT 直接获得文件系统、进程或任意网络访问能力；所有特权操作 MUST 通过显式声明、
参数校验的 Tauri command 白名单暴露。
HTML 清洗（sanitization）MUST 作为纵深防御的一层，MUST NOT 被视为唯一防护。
任何放宽沙箱的策略变更 MUST 附带威胁分析与安全测试，并经过明确评审。

**Rationale**: 能渲染任意 HTML 的桌面应用，本质上是把浏览器攻击面搬进了拥有本地权限的进程。
XSS 在这里意味着文件读取甚至代码执行，因此隔离是架构前提而非可选加固。

### III. 最小权限文件访问 (Least-Privilege File Access)

应用 MUST 只访问用户显式打开的文件或目录（文件对话框、拖放、命令行参数）：
只读访问用于打开与浏览，写入仅允许编辑模式下的显式保存。
用户打开目录后，应用 MUST 仅在该授权根目录内递归扫描、识别 Markdown 文件，并按目录层级构建可导航的树。
所有路径 MUST 规范化，并校验位于用户授权的根目录之内，以阻断 `..` 穿越与符号链接逃逸。
文件 MUST 默认以只读模式打开，界面 MUST 明确标识当前模式；编辑 MUST 由用户显式动作
（例如点击"编辑"按钮）触发，MUST NOT 在打开时默认进入。
只读模式下，后端 MUST NOT 暴露或执行任何写入命令，MUST NOT 仅依赖前端禁用输入控件。
编辑模式 MUST 按文档隔离，MUST NOT 隐式扩散到其他文档；切换文档或关闭时 MUST 回到只读模式。
编辑模式下的写入 MUST 仅作用于当前打开的文件，且 MUST 采用显式保存；
保存 MUST 原子落盘（临时文件 + 重命名），并 MUST 检测文件是否被外部修改，冲突时 MUST 阻止覆盖并提示用户。
存在未保存修改时，切换文档或退出 MUST 提示确认，MUST NOT 静默丢弃。
应用 MUST NOT 修改、移动、删除、重命名用户文件（保存当前文档内容除外），
MUST NOT 在用户文档目录写入缓存或配置。
应用 MUST NOT 扫描或索引用户未显式打开的目录；扫描结果 MUST 限定在本次授权的根目录范围内，
MUST NOT 形成跨目录的全局索引。

**Rationale**: 用户打开文件夹与点击"编辑"都是明确的授权动作，权限只应随这些动作按最小范围开放。
默认只读把误改风险降到最低；写入只作用于当前文档、只能显式保存，才能同时控制数据损坏风险与漏洞影响面。

### IV. 大内容下的响应性 (Responsiveness Under Large Content)

任何文件读取、解析、目录列举、扫描或保存 MUST NOT 阻塞 UI 线程；大文件 MUST 采用流式或分块处理，
长列表与目录树 MUST 虚拟化渲染；目录扫描 MUST 增量呈现结果并保持界面可交互。
编辑模式的输入 MUST 保持流畅；保存 MUST 异步执行，并在完成或失败时给出明确反馈。
打开文档或文件夹时 MUST 呈现可见的加载状态；操作超过 200ms 时 MUST 显示进度或提供取消。
性能预算（在基准机器上验证：Windows 10，4 核 CPU / 8GB 内存）：
1MB Markdown 首次渲染 ≤ 1s；10MB 文件可交互 ≤ 3s；目录含 10,000 个条目时滚动 ≤ 16ms/帧。
超出上述规模的内容 MUST 优雅降级（提示、分块加载），而非卡死或崩溃。

**Rationale**: 文件浏览器面对的用户内容是开放集合，大文件与大目录是常态而非边界情况；
响应性是可用性的门槛。

### V. 测试优先与可验证质量 (Test-First & Verifiable Quality)

路径校验、HTML 清洗、沙箱策略、目录扫描、文档解析、保存与冲突处理 MUST 先写失败测试，
再写实现（Red-Green-Refactor）。
新增任何输入面（新文件格式、新渲染特性、新 command、新写入路径）MUST 附带对应的安全测试与集成测试。
测试 MUST 覆盖：只读模式下写命令不可用、编辑模式按文档隔离、原子保存与外部修改冲突。
测试 MUST 可在本地离线运行。
项目 MUST 提供一条可在 Windows 上离线执行的本机门禁命令（例如 `npm run verify`），
覆盖格式检查、静态分析、测试与前端构建；门禁未通过时 MUST NOT 合入。
远程 CI 为可选增强；若启用 CI，至少覆盖 Windows；跨平台目标启用后 MUST 覆盖 macOS/Linux。

**Rationale**: 最难通过人工评审发现的问题恰恰集中在路径与解析边界上；写入路径的引入进一步放大了
数据损坏与越权写入的风险，只有固化为自动化测试，才能在后续迭代中保持安全不变量。
对单人/本地优先项目，本地门禁是主要强制点；远程 CI 可以后补，但不能替代本地门禁。

## 技术约束与范围

- **技术栈**：Tauri 2.x（Rust 后端 + 系统 WebView；Windows 上为 WebView2）。前端采用 Web 技术栈，
  构建与打包遵循 Tauri 官方流程。
- **平台**：Windows 10+ 为第一优先目标；核心逻辑 MUST 保持平台无关，不得依赖仅限 Windows 的 API，
  以便后续支持 macOS/Linux。
- **功能范围**：浏览与渲染 Markdown（CommonMark + GFM）；打开文件夹后自动扫描并识别其中的
  Markdown 文件（至少 `.md`，可含 `.markdown`），按目录层级树展示；目录树导航；文档内查找；
  文件默认以只读模式打开，用户显式进入编辑模式后可编辑并显式保存。
  MUST NOT 修改、移动、删除或重命名文件（显式保存当前文档除外）；独立 HTML 文件浏览与导出功能
  暂不实现，MUST NOT 提供相应入口。
- **依赖治理**：依赖 MUST 保持精简、活跃维护并经过安全审计；任何运行时依赖 MUST NOT 默认联网或收集数据。
- **本地状态**：设置、缓存与最近打开记录 MUST 存放在系统应用数据目录，MUST NOT 写入用户文档目录。

## 开发工作流与质量门禁

- **规格驱动**：每个功能 MUST 先经 `/speckit-specify` → `/speckit-plan` → `/speckit-tasks`
  产出规格与计划，再进入实现；计划 MUST 通过 Constitution Check。
- **复杂度说明**：任何偏离本宪法的设计 MUST 在计划中以书面形式说明理由与替代方案；
  未获批准则 MUST 采用更简单的设计。
- **本地门禁**：`npm run verify`（或等价脚本）MUST 在 Windows 上离线运行，覆盖 `cargo fmt --check`、
  `cargo clippy -D warnings`、`cargo test`、前端类型检查、前端测试与前端构建；未通过 MUST NOT 合入。
- **评审**：所有变更评审 MUST 校验宪法合规；触及沙箱、路径处理、写入路径或依赖引入的变更
  MUST 由至少一名评审者专门审查安全影响。
- **提交**：提交信息 SHOULD 遵循 Conventional Commits，便于生成变更记录。

## Governance

本宪法优先于其他一切实践与约定；与本宪法冲突的代码、文档或流程 MUST 被修正或移除。

**修订程序**：修订 MUST 以书面提案发起，说明动机、影响范围与迁移方案，经项目所有者批准后生效，
并将 Sync Impact Report 附于修订提交中。

**版本策略**：语义化版本。MAJOR：不兼容的治理变更或原则移除/重定义；
MINOR：新增原则或章节、实质性扩展指引；PATCH：澄清、措辞修正等不改变语义的修订。

**合规审查**：每个功能计划在 Constitution Check 中逐条核对本宪法；评审者 MUST 拒绝不合规变更；
原则条目 MUST 可测试——无法验证的条款应改写或删除。

**Version**: 3.0.0 | **Ratified**: 2026-12-03 | **Last Amended**: 2026-12-03
