# OpenSpecMarkdownReader

这是一款桌面应用，专注于对 SDD（规则驱动开发）下 OpenSpec 工具集生成的 Markdown 文档和 YAML 配置进行优化展示，帮助用户更便捷、清晰地审阅繁杂分散的文档内容，聚焦阅读，降低阅读与认知负担；同时，它也能为普通 Markdown 文件提供友好的阅读体验。

> 更名说明：应用曾以其他名称发布。identifier 与存储命名空间已随本版本变更，旧版的外观设置、扫描排除项与工作区记录不会延续；升级前请先卸载旧版安装包。

## 环境要求

- Windows 10 或更高版本（WebView2 Runtime）
- Rust 1.89+（`rustc --version`；`edition = "2024"`）
- Node.js 22+ 与 npm

## 运行

```bash
npm install
npm run tauri dev        # 开发模式：热更新（日常调试）
npm run build:app        # 仅生成 release exe（发布产物验证）
npm run build:installer  # 生成 release exe + Windows 安装包（NSIS）
```

`npm run tauri dev` 提供热更新调试环境：前端（`src/`）改动经 Vite HMR 即时生效，Rust
（`src-tauri/`）改动由 tauri 自动增量重建并重启（通常数秒），dev 实例可与已运行的
release exe 并存。日常调试用 dev 模式替代重建 exe；`build:app` 仅用于验证发布产物。

> 首次打包时 Tauri 会下载 NSIS 工具链。若 GitHub 不可达，可设置系统代理，或使用
> `TAURI_BUNDLER_TOOLS_GITHUB_MIRROR=https://ghfast.top` 后重试。
> `npm run build:app` 不触发 NSIS，不需要该工具链；它使用 `--no-bundle`，不生成安装包。

## 构建入口

| 入口                      | 产物                                    | 说明                |
| ------------------------- | --------------------------------------- | ------------------- |
| `npm run build:app`       | Windows release exe（跳过 NSIS）        | 发布产物验证        |
| `npm run build:installer` | 上述 exe + NSIS 安装包                  | 发布用              |

- 构建入口为跨平台 Node 脚本 `scripts/build.mjs`：Windows 原生构建，其余平台用
  `cargo-xwin` 交叉编译 Windows 目标（产物在 `src-tauri/target/x86_64-pc-windows-msvc/release/`）。
- 在 Windows 原生构建前请**关闭正在运行的 OpenSpecMarkdownReader**，否则 exe 被占用会拒绝覆盖。
- 前端输入未变化时会跳过前端构建（内容哈希门控），无变更构建通常在数秒内完成。
- `npm run build` 仍只构建前端（发布门禁使用）；`npm run tauri build` 仍为 Tauri
  原始命令。
- 构建耗时基准可通过 `npm run bench:build` 采集：

```bash
npm run bench:build -- -Label optimized -Scenarios no-change,frontend,rust
```

### 更新通道与发布

安装包与更新通道在构建期固定；`build:installer` 需要对应通道的签名私钥。
先设置环境变量，再执行构建（PowerShell / bash 任选）：

```bash
export OSMR_CHANNEL=dev                                   # stable（缺省）或 dev
export OSMR_UPDATE_BASE="http://<内网主机>:8730"           # 检查/下载端点前缀
export TAURI_SIGNING_PRIVATE_KEY="/path/to/osmr-dev.key"  # 构建机密钥，不入库
npm run build:installer
# PowerShell: $env:OSMR_CHANNEL="dev" 等，再执行同一 npm 命令
```

- `OSMR_UPDATE_BASE` 缺失时应用静默禁用更新，设置面板注明此构建不参与更新；
  `OSMR_CHANNEL=dev` 且注入更新配置的构建在设置面板标识为开发版，并使用 dev
  通道独立的端点与验签公钥。
- 构建产出 NSIS 安装包与同名 `.sig`。stable / dev 两套私钥只以环境变量形式
  存在于构建机，必须离线备份：私钥丢失后已安装用户无法自动升级。
- 发布时把安装包与签名写入静态更新目录（先产物、最后原子替换 `latest.json`）：

```bash
node scripts/publish-update.mjs --artifact <setup.exe> --channel dev \
  --base http://<内网主机>:8730 --out /srv/osmr-updates --notes "一句话说明"
# 或直接发布到内网主机：--scp user@host:/srv/osmr-updates
```

- 发布脚本校验 `Cargo.toml` / `package.json` / `tauri.conf.json` 三处版本一致，
  且不低于同通道已发布版本；产物先落盘、`latest.json` 最后原子替换。
- 本地验收可用仓库自带的零依赖静态服务启动更新目录（默认 `.update-server/`，
  跨平台，不列目录并逐请求打印日志）：

```bash
npm run updater -- --dir /srv/osmr-updates
```

- 内网静态更新服务的目录布局、启动方式与保留策略见 `tools/update-server/`；
  正式通道接入时只需把同一目录放到 https 静态托管并替换 `OSMR_UPDATE_BASE`。

## 本地门禁

两级门禁与单切片命令均由 `scripts/verify.mjs` 提供（Node 实现，Linux 与 Windows 通用）：

| 命令 | 时机 | 内容 |
| --- | --- | --- |
| `npm run verify:quick` | **每次提交前** | 按未提交 diff（含未跟踪文件）选择切片，只跑与本次改动相关的检查 |
| `npm run verify` | **发布前**（build:app / build:installer / bench 前） | 无条件全量：typecheck → 前端测试 → eslint → Vite 生产构建 → cargo fmt/clippy/test → release 性能测试 |
| `npm run verify:frontend` / `verify:rust` / `verify:perf` | 按需 | 单独运行一个切片 |

提交门禁的 diff 判定：

- 改动含 `src/`、`tests/` 或前端配置 → `npm run typecheck` → `npm test`（Vitest）→ `npm run lint`（eslint）；改动含 `vite.config.*` / `index.html` 时追加 `npm run build`（Vite 生产构建）。
- 改动含 `src-tauri/` 的 Rust 代码、集成测试或 Cargo 配置 → `cargo fmt --check` → `cargo clippy --all-targets -- -D warnings` → `cargo test`。
- 改动命中热路径（`src-tauri/src/scan.rs`、`markdown.rs`、`tests/perf_scan.rs`、`tests/perf_render.rs`）→ 自动追加 `cargo test --release --test perf_render --test perf_scan`（SC-001/SC-002 性能预算，按发布构建度量）；`perf_watch` 不在自动命中列表内，仅在 `npm run verify`、`verify:perf` 或带 `--with-perf` 的 quick 切片中随 release 性能测试运行；其他 Rust 改动必要时用 `npm run verify:quick -- --with-perf` 强制。
- 仅文档 / OpenSpec / 脚本改动 → 全部跳过（打印改动清单）。`tauri.conf.json`、capabilities 等配置不在 quick 覆盖内，由发布门禁与 `build:app` 兜底。
- 任一步失败即返回非零状态；测试全部离线可运行。

prettier 未纳入门禁（仓库历史文件未全量格式化），新代码请保持 prettier 风格。

## 架构与安全

- `src-tauri/`：全部文件系统、扫描、Markdown 渲染与写入逻辑。
  - 路径统一规范化并按组件校验位于授权工作区内，拒绝 `..` 与符号链接。
  - Markdown 由 `pulldown-cmark` 解析，`ammonia` 白名单清洗；本地图片以
    `data-local-image` 占位，经 `read_image` command 读取为 Blob URL。
  - 写入只能通过编辑会话：`begin_edit` 建立会话，`save_document` 仅接受会话 ID 与文本，
    路径/编码取自后端；保存前做 SHA-256 冲突检测，使用同目录临时文件 + 原子替换。
  - 只读模式由后端强制（无会话即 `NO_EDIT_SESSION`）；远程工作区一律返回 `REMOTE_READ_ONLY`。
  - 远程路径沿用同一约束体系：POSIX 绝对路径、拒 `..`、按组件包含判定，符号链接按 SFTP 属性拒绝。
  - CSP 禁止脚本与远程资源；命令白名单收敛，不启用 fs 插件或自定义 URI scheme；网络仅由 Rust 后端发起，限于用户配置的远程工作区（SSH/SFTP）、构建期固定的更新端点、点击「翻译」时构建期固定的翻译端点、构建期固定端点的聚合模型目录（models.dev）、模型测试/发现与文档问答时经目录解析或协议固定默认且已确认的所选服务商端点，以及账号模型查询时的所选服务商端点。
- `src/`：React UI，仅通过类型化 `invoke` 与后端交互，不直接接触文件系统。
  - 目录树层级展示（扁平化可见行）+ `@tanstack/react-virtual` 虚拟滚动。
  - CodeMirror 6 源文本编辑；查找同时覆盖只读可见文本与编辑源文本。

## 远程工作区

「打开工作区」选择器同时提供本地文件夹与远程服务器入口：

- 连接记录只保存主机、端口、用户名与认证方式等非敏感元数据（`connections.json`）；密码与密钥短语写入 Windows 凭据管理器，凭据管理器不可用时仅保存在本次会话并明确提示，任何路径都不落盘明文。
- 首次连接会展示服务器指纹，确认后随连接锁定（TOFU）；此后指纹变更一律拒绝并提示，不提供绕过开关。
- 远程工作区与本地一样扫描、监听与读取：目录浅扫 + 脏目录定点对账，前台聚焦约 3 秒、失焦约 15 秒感知变更；断线重连后执行一次全量对账。文档与图片均经后端受控通道读取，前端不接触连接对象，也不具备网络能力。
- 远程工作区只读：编辑入口隐藏。读取响应携带远端签名（mtime/size），为后续写能力的冲突检测预留接口。
- 打开失败的连接或路径不会改变当前工作区，也不写入最近记录；启动自动恢复失败时安静回退空状态，并把该条目标记为不可用。

开发期可用只读 SFTP 测试服务器做手工验收（账号 `tester` / `secret`，远程路径 `/`）：

```bash
cd src-tauri
cargo run --example fixture_sftp_server -- 127.0.0.1:2222 D:\path\to\workspace
```

## 自动更新

- 启动后延迟数秒静默检查；距上次检查（无论成败）不足 24 小时不重复请求，失败
  完全静默，不打断阅读。
- 发现新版本后后台下载并由构建期公钥验签；就绪后以非模态轻提示告知，点击
  “重启更新”先执行未保存编辑确认，再静默安装并重启。
- 设置面板「更新」分组展示当前版本与通道，可手动检查；已是最新、发现新版本
  （展示说明并可安装）与失败（简明文案可重试）都有明确结果；新版本就绪时该分组
  入口显示就绪标识。
- 通道在构建期固定：`stable`（默认）与 `dev` 各自使用独立密钥对与端点前缀；
  `tauri dev` 的 debug 实例完全不参与更新。自动更新仅面向 Windows。
- 更新包签名与安装均由后端完成，前端不具备任何网络或插件更新权限。

## 模型设置

设置面板的「模型」分组用于选择服务商、保存 API Key 和选择模型；服务地址由在线目录提供，界面不提供地址输入。

- 服务商与模型目录由 Rust 后端从 [models.dev](https://models.dev) 获取并缓存在本地，不在应用中维护固定名单。打开模型设置时，缓存缺失或超过 24 小时会自动刷新，也可手动刷新；刷新失败时保留已有缓存。仅展示应用支持的协议及有效条目，模型级协议和地址覆盖也会被处理。
- 已保存密钥的当前服务商可在地址获得确认后查询账号可用模型，并与公共目录合并；自定义模型 ID 仍可使用。空白、超长或含非法字符的模型 ID 会被拒绝。
- 生效配置（服务商 + 模型）保存在应用数据目录的 `ai.json`，应用级、不按工作区隔离，跨启动保留；文件损坏、版本不符或服务商已不在目录时按未配置处理。
- API Key 只写入系统凭据管理器（Windows 凭据管理器，命名空间 `osmr.ai`），不进入配置文件、日志、错误信息或界面回显；凭据管理器不可用时密钥仅保存在本次会话，界面明确提示「仅本次会话有效」。密钥可随时替换或清除。
- 首次向某服务商地址发送密钥前，界面会展示服务商和地址并要求确认；地址变化时需要重新确认。携密请求只允许经验证的 HTTPS 地址（含系统 TUN/fake-IP 代理使用的保留虚拟地址），不跟随重定向；显式 HTTP 代理使目标校验无法保证时拒绝携密请求并提示。公共目录获取不发送 API Key。
- 「测试连接」经 Rust 后端向所选服务商发送一条固定问候，不发送文档内容；请求超时 30 秒、不自动重试。打开、滚动或切换文档不会因已配置模型而产生 AI 请求。

## 文档 AI 问答

Markdown 只读文档可在阅读纸面顶部书签切换「原文 / AI提问」，或在拖选文字后经右键「问 AI」进入问答视图；YAML 文档与编辑模式不提供入口。

- 仅由用户显式发送问题触发；打开、滚动或切换文档不会发起问答请求。模型未配置、密钥未保存或端点未确认时只给出简短提示，不发起请求。
- 上下文为当前文档正文全文；右键选中文字提问时在全文基础上附加选中段作为本轮重点。正文超出上下文预算时按确定性策略裁剪并标注「文档较长，仅引用部分内容」，选中段优先保留；请求不包含文件路径、工作区标识或远程连接信息。
- 问答与原文互斥呈现在同一阅读纸面内，切回原文恢复离开前的阅读位置；回答按与文档相同的 Markdown 管线渲染。
- 请求经 Rust 后端发往当前所选服务商已确认的端点，固定关闭思考模式；输入区常驻提示「提问会将当前文档内容发送给所选模型服务商。」，发送前不再额外弹窗确认。
- 支持同一文档内多轮追问；进行中禁用重复发送并显示「正在回答…」，失败保留已有对话并可重试，重试仅重发失败提问。

## 字体设置

顶栏“设置”打开设置面板，按类型以左侧分组导航呈现：「外观」选择外观模式与中英文字体，
「模型」配置大模型服务商与密钥，「翻译」说明翻译引擎与内容外发范围，「更新」
检查版本，「关于」查看字体许可。

- 外观模式支持跟随系统 / 浅色 / 深色（默认跟随系统），选择立即生效，并与中英文字体设置一并保存在本机外观设置 `osmr.appearance.v1` 中，跨重启保留。
- 默认中文字体为 **HarmonyOS Sans SC**，默认英文字体为 **JetBrains Mono**。
- 两款默认字体随安装包内嵌（`src/assets/fonts/`），在未安装字体、完全离线的干净
  Windows 环境仍然生效；字体资源原始大小约 16.6 MB，压缩后的安装包约 12.5 MB。
- 可选字体列表包含内嵌默认字体与本机已安装字体；系统字体通过无参数的
  `list_system_fonts` command 只读枚举，不返回路径或字体内容。
- 中文字体与英文字体独立设置；中文缺字时按脚本回退到内嵌默认字体。代码块与行内代码
  始终等宽：所选英文字体不是等宽字体时回退到内嵌 JetBrains Mono。
- 选择立即生效并随外观设置保存，跨重启保留；切换字体不会修改文档或触发保存。
- HarmonyOS Sans 按许可原样分发，设置面板「关于」分组显示使用声明与许可全文；
  JetBrains Mono 使用 SIL OFL 1.1。字体许可详见 `src/assets/fonts/LICENSES/`。

## 已知限制（v1）

- 单窗口、单活动文档；不提供标签页或并排视图。
- 仅支持 UTF-8（可含 BOM）；保留原 BOM 与 LF/CRLF 风格。
- 文档读取上限 64 MiB，图片读取上限 32 MiB。
- 仅支持 `.md` / `.markdown` / `.yml` / `.yaml`；不浏览独立 HTML 文件，不提供导出。
  YAML 配置以只读、结构感知的文本视图展示（不提供编辑）。
- 不提供文件创建、删除、移动或重命名。
- 查找大小写不敏感且仅在单个文本节点内匹配；静态高亮上限 5,000，
  匹配总数与上一个/下一个导航不受上限影响。
- 仅列出自定义图片扩展名白名单内的图片；本地与远程图片都经受控通道读取。
- 本地工作区除更新检查/下载、打开模型设置时的模型目录刷新（models.dev）、用户显式点击「翻译」的固定翻译端点、点击「测试连接」与查询账号模型时的所选服务商端点，以及用户显式发送文档问答时的已确认模型服务商端点外不发起网络请求；远程工作区的网络仅由后端访问用户配置的服务器；更新请求只发往构建期固定的通道端点。远程 URL 与 `data:` 图片在渲染阶段被移除。
- 自动更新仅面向 Windows；已升级到新版本的用户不能自动降级，回退需手工安装旧安装包。
- 远程工作区只读，v1 不提供远程编辑、保存或冲突处理；远程目录浏览尚未提供（打开时输入远程路径）。
- 字体设置仅支持字体族，不提供字号、字重、行距或字体文件导入；明暗外观由独立的「外观模式」（跟随系统 / 浅色 / 深色）控制。
- 内嵌默认字体会明显增大安装包；字体列表来自系统字体目录，系统字体被卸载后回退默认。

## 目录索引

- `src/assets/fonts/`：内嵌默认字体、许可全文与来源/SHA-256 记录。
- `scripts/verify.mjs`：本地门禁（跨平台 Node 实现）。
- `scripts/publish-update.mjs`：生成并发布更新静态清单（`latest.json`）。
- `scripts/update-server.mjs`：本地验收用的零依赖静态更新服务（`npm run updater`）。
- `tools/update-server/`：内网静态更新服务的目录布局、systemd 单元与保留策略。
- `scripts/build.mjs`、`scripts/build-frontend.mjs`、`scripts/bench-build.ps1`、`build.cmd`：
  跨平台构建入口、前端内容哈希门控与构建耗时基准。

## 许可证

[MIT](LICENSE) © 2026 OpenSpecMarkdownReader contributors

字体许可：HarmonyOS Sans Fonts License Agreement（© Huawei Device Co., Ltd.）与
SIL Open Font License 1.1（JetBrains Mono），全文见 `src/assets/fonts/LICENSES/`。

仓库地址：<https://github.com/jack0923/osmr>
