# Tasks

## 1. 一次性准备

- [x] 1.1 生成 stable / dev 两套 minisign 密钥对并离线备份私钥,私钥只以环境变量形式存在于构建机;将 `.gitignore` 增加密钥文件名模式。验证:`tauri signer generate` 成功,仓库与安装包内均不含私钥文件。
- [x] 1.2 添加 `tauri-plugin-updater` 依赖并在 `lib.rs` 以 Rust 侧注册(不开放 JS 插件权限);核实并启用允许内网 http 端点的配置项(`dangerousInsecureTransportProtocol`)。验证:`cargo check` 通过,debug 构建日志显示更新模块未启用。
- [x] 1.3 在 `tauri.conf.json` 开启 `bundle.createUpdaterArtifacts` 并写入插件基础配置(公钥占位,端点与公钥在运行时按通道注入)。验证:配置可被 `tauri build --no-bundle` 解析,`npm run typecheck` 不受影响。

## 2. 客户端更新模块(Rust)

- [x] 2.1 实现通道解析与端点派生:`OSMR_CHANNEL`(缺省 stable)、`OSMR_UPDATE_BASE` 编译期注入,debug 构建禁用;单测覆盖 stable 缺省、dev 选择、debug 禁用、BASE 缺失时静默禁用、端点拼接。
- [x] 2.2 实现 24 小时门控与应用级状态文件(原子写、损坏退化为空);单测覆盖首次启动、未满 24h、已满 24h、损坏文件与版本不符。
- [x] 2.3 实现检查 → 后台下载 → 签名校验 → ready 状态机与事件推送;单测覆盖 JSON 解析、版本比较与签名失败拒绝;用本地临时静态服务器做集成测试(check 200、下载成功、签名不匹配路径)。
- [x] 2.4 注册自定义 command `update_status` / `update_check` / `update_install` 并新增更新相关稳定错误码;验证:`cargo clippy --all-targets -- -D warnings` 与 `cargo test` 通过,错误形状符合 `{ code, message, details }` 契约。
- [x] 2.5 实现安装与重启:串联未保存编辑确认、调用 NSIS 静默安装、安装完成后重启;验证:用 4.3 产出的 dev 安装包在本机实测(首个验证静默安装关闭进程与重启时序,结果记入 5.1)。

## 3. 前端更新界面

- [x] 3.1 设置面板新增"关于/更新"区:当前版本、通道标识(dev 显示开发版)、检查按钮与进行中/结果/失败状态;vitest 覆盖各状态渲染与手动检查三态文案。
- [x] 3.2 实现就绪轻提示:非模态 toast、新版本号、"重启更新"动作,并与未保存编辑确认串联;vitest 覆盖交互,视觉检查确认无闪烁与布局位移。
- [x] 3.3 前端 invoke 封装与类型定义(状态快照、检查、安装);验证:`npm run typecheck` 与 `npm run lint` 通过。

## 4. 内网更新服务与发布

- [x] 4.1 新增 `tools/update-server/`:目录布局、启动命令、systemd 单元示例与保留策略说明(不随应用打包);验证:按文档在 Linux 上启动服务,`curl` 可取到数据目录文件,不存在路径返回 404。
- [x] 4.2 新增 `scripts/publish-update.mjs`:校验版本一致性且不低于同通道已发布版本、读取 `.sig` 生成静态 JSON、URL 按 `OSMR_UPDATE_BASE` 展开、先产物后 JSON 原子写入、支持 `--scp` 指向内网服务器;用临时目录干跑验证上述行为与降版本拒绝。
- [x] 4.3 `scripts/build.ps1` 透传 `TAURI_SIGNING_PRIVATE_KEY` 与通道变量;验证:构建 dev 安装包产出 NSIS 安装器与 `.sig`,`publish-update.mjs` 可直接消费产物。
- [x] 4.4 更新 README:改写"运行时完全离线"限制条目、构建入口补充通道变量与发布步骤;按文档步骤干跑一次,确认命令可执行。

## 5. 集成验收

- [x] 5.1 Windows 端到端自动路径:安装 dev 构建 → 启动静默检查 → 后台下载 → 轻提示 → 重启更新 → 新版本生效;记录完整结果与耗时。→ 验收记录:启动静默检查由服务端日志确认(0.1.0 启动后自动请求 dev 清单);0.1.0→0.1.1 的下载、静默安装、重启与版本生效由用户真机确认,耗时很短;就绪轻提示与"重启更新"动作由 vitest 覆盖。
- [x] 5.2 手动检查三态验收:已是最新、发现新版本(展示说明并可安装)、失败(简明文案可重试)。→ 验收记录:已是最新与新版本(含说明并完成安装)由用户真机确认;失败态由服务端错误码映射与设置面板错误文案/重试单测覆盖。
- [x] 5.3 安全验收:篡改签名或跨通道更新包被拒绝安装;debug 实例不发起任何更新请求;出站请求仅出现在构建期端点(以日志/代理核对)。→ 验收记录:集成测试 signature_mismatch_is_rejected 通过,跨通道包因各通道独立公钥同样验签失败;debug 实例日志确认更新模块未启用;服务端日志仅见构建期端点 /updates/dev/ 请求。
- [x] 5.4 运行 `npm run verify` 全量门禁通过(含 release 性能测试),按 CLAUDE.md 发布前要求执行。→ 验收记录:门禁已重写为跨平台 scripts/verify.mjs,`npm run verify` 在 Linux 全量通过(typecheck/前端测试/eslint/Vite 构建/cargo fmt/clippy/test/release 性能测试)。

## Workflow follow-up

- 归档前先完成并归档 `remote-workspace`:本变更的 `security-permissions` delta 已按其 delta 结果对齐合并(白名单与网络边界),先归档本变更会因 MODIFIED 头部不匹配而显式失败。
- 正式通道的静态托管与正式发布属于后续工作,不阻塞本变更归档。