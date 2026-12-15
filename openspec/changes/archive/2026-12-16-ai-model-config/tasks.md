# Tasks

## 1. 凭据模块抽取与 AI 密钥命名空间（Rust）

- [x] 1.1 将 `remote/credentials.rs` 的通用凭据实现上移为 `security/secrets.rs`，`KeyringBackend` / `Credentials` 参数化 keyring service，并更新远程模块的导入与既有测试；验证 `cargo test --manifest-path src-tauri/Cargo.toml` 中凭据与远程相关测试全部通过。
- [x] 1.2 为 `AppState` 增加 `ai_credentials`（`osmr.ai`），改为手写 `Default` 同时初始化远程（`osmr.remote`）与 AI 两个凭据实例；验证 `cargo test --manifest-path src-tauri/Cargo.toml` 与 `npm run verify:rust` 通过。

## 2. 供应商目录、错误码与配置持久化（Rust）

- [x] 2.1 新增 `ai` 模块与 `catalog.rs`，落地九家供应商、genai 适配器映射、固定 base URL 与预设模型；验证目录单测通过（id 唯一且 kebab-case、base URL 均为 https 且以 `/` 结尾、九家适配器映射完整、预设非空、`keyUrl` 为 http(s)）。
- [x] 2.2 在 `error.rs` 增加 `AI_NOT_CONFIGURED`、`AI_AUTH_FAILED`、`AI_MODEL_REJECTED`、`AI_REQUEST_FAILED`、`INVALID_AI_CONFIG` 并补充序列化断言；验证错误码单测通过。
- [x] 2.3 在 `persistence.rs` 增加应用级 `ai.json` 读写与容错；验证单测覆盖跨重启保留、损坏/版本不符读为未配置、未知服务商读为未配置、配置文件不含密钥。
- [x] 2.4 实现服务商、模型 ID 与 API Key 的校验纯函数（未知服务商、空白/控制字符/长度上限）；验证单测覆盖全部合法与非法输入。

## 3. 连接测试与 Tauri 命令（Rust）

- [x] 3.1 在 `src-tauri/Cargo.toml` 添加 `genai = { version = "=0.7.7", default-features = false }`，复用现有 `reqwest` rustls-no-provider 与 `rustls` ring；验证 `cargo test --manifest-path src-tauri/Cargo.toml` 通过，且依赖树不含 aws-lc。
- [x] 3.2 在 `ai/service.rs` 实现共享 reqwest 客户端（30 秒超时、ring provider、`OSMR/0.1` UA）与 genai Client，用 `ServiceTarget` 注入固定 base URL、keyring 密钥与自定义模型 ID；用本地最小 TCP mock server 验证 OpenAI 兼容 / Anthropic / Gemini 的请求路径、认证头与请求体、环境变量不生效、401/404 状态映射与错误不含密钥；验证 `cargo test` 通过。
- [x] 3.3 在 `commands/ai.rs` 实现目录读取、配置读取/写入、密钥写入/清除、连接测试六个命令，并在 `lib.rs` 注册；验证命令测试在未打开工作区时全部通过，`npm run verify:rust` 通过。

## 4. 前端类型、命令封装与数据层

- [x] 4.1 在 `src/types/ipc.ts` 与 `src/api/commands.ts` 增加 AI 相关类型与六个命令封装；验证 `npx tsc --noEmit` 通过。
- [x] 4.2 新增 `src/features/settings/aiModel.ts`（预设查找、模型/密钥输入规范化、错误码到文案）；验证对应 vitest 单测覆盖合法与非法输入、错误文案映射。
- [x] 4.3 新增 `useAiModel` hook（目录/配置加载、串行保存、密钥状态、测试状态）；验证 hook 测试覆盖加载失败可重试、快速切换后最后一次选择生效、测试仅由显式调用触发。

## 5. 设置面板「模型」分组与集成

- [x] 5.1 新增 `AiModelPanel`：服务商与模型选择、自定义模型输入、密钥保存与清除、连接测试、状态与隐私提示；验证组件测试覆盖各控件、Enter/失焦提交与 Escape 放弃输入。
- [x] 5.2 `SettingsDialog` 接入「模型」tab（顺序：外观、模型、翻译、更新、关于），底栏「恢复默认」仍仅在外观分组；验证更新后的 `tests/settings.test.tsx` 分组断言通过。
- [x] 5.3 增加 `.settings-ai-*` 样式，沿用语义 token；验证 `npm run verify:frontend` 通过，并在最小窗口人工确认无横向溢出、切换分组无高度跳变。
- [x] 5.4 扩展 `tests/settings.test.tsx` 覆盖规格场景：切换服务商刷新模型、自定义模型提交与拒绝、密钥已保存 / SessionOnly / 清除、测试成功/失败/禁用、修改配置不触发测试；验证 `npx vitest run tests/settings.test.tsx` 通过。
- [x] 5.5 更新 README 的设置面板与隐私说明（分组、密钥存储位置、联网时机）；验证文档描述与实现一致。

## 6. 集成与人工验证

- [x] 6.1 运行 `npm run verify:quick`，确认前端与 Rust 切片全部通过且未命中性能热路径。
- [x] 6.2 使用 `npm run tauri dev` 人工验证：配置至少一家 OpenAI 兼容服务商与 Anthropic（如用户提供真实密钥）并测试成功；再验证无效密钥、错误模型、断网三类失败提示；确认打开设置、切换分组、保存配置均不联网。
- [x] 6.3 按现有 cargo-xwin 流程验证 Windows 目标可编译：`XWIN_ARCH=x86_64 XWIN_HTTP_RETRIES=8 npm run tauri -- build --no-bundle --runner cargo-xwin --target x86_64-pc-windows-msvc`；确认 genai + ring 无 aws-lc 相关编译错误（仅需编译成功，不要求运行）。
- [x] 6.4 若本变更进入发布构建，先运行 `npm run verify` 全量门禁并记录结果。（本次未进入发布构建，条件未触发；如需发布再补跑全量门禁。）

## Workflow follow-up

- 实现完成、评审通过后，按 OpenSpec 流程运行 verify 检查并归档本变更。
- 归档后确认 `openspec/specs/security-permissions`、`settings-panel` 与新能力 `ai-model-config` 的主规格已更新。