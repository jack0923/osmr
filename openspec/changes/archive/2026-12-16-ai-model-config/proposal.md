# Proposal

## Why

后续的 AI 智能阅读需要可用的模型能力，但当前应用只有构建期固定的翻译引擎，用户无法接入自己的大模型服务。若让用户自行填写服务地址、协议与完整模型标识，配置负担高且容易出错；应用需要一套聚合式模型配置基础，让用户只做「选服务商、填 API Key、选模型」三件事。

## What Changes

- 设置面板新增「模型」分组：选择服务商 → 选择模型（预设或自定义模型 ID）→ 保存 API Key → 测试连接。
- 内置构建期供应商目录：DeepSeek、智谱 GLM、Kimi、通义千问、豆包、硅基流动、OpenAI、Anthropic、Gemini；每家预置服务地址与常用模型，界面不要求用户填写地址或协议。
- 模型提供预设列表并允许输入自定义模型 ID，覆盖豆包接入点、服务商新模型等目录尚未收录的情况。
- 生效配置（服务商 + 模型）存应用级配置文件；API Key 存系统凭据管理器，不写入配置文件、日志或错误信息；凭据管理器不可用时退化为仅本次会话可用，并明确提示。
- 「测试连接」经 Rust 后端向所选服务商发送一条固定问候，仅验证地址、密钥与模型是否可用；未点击测试时不产生任何 AI 网络请求，测试也不发送文档内容。
- 网络边界保持后端独占：AI 请求只发往内置目录中构建期固定的服务商地址，前端仍无直接网络能力，不提供自定义服务地址。
- 本期只做配置与连通性验证，不接入阅读、翻译或摘要功能，不改动正文阅读行为。
- 参考 `@earendil-works/pi-ai` 的聚合目录与统一调用思路，但不引入其 Node SDK（语言栈不符、依赖过重且与前端无网络约束冲突）；传输层采用 Rust 聚合库 `genai` 0.7.7（OpenAI 兼容、Anthropic Messages、Gemini 原生协议），目录、配置、密钥与 UI 仍由应用自己维护。

## Capabilities

### New Capabilities

- `ai-model-config`: 聚合式模型供应商目录、设置面板中的模型配置项、应用级配置持久化、API Key 安全存储与连接测试。

### Modified Capabilities

- `settings-panel`: 分组导航新增「模型」分组，承载服务商、模型与密钥配置；打开时的默认分组与「恢复默认」范围保持不变。
- `security-permissions`: 出站网络白名单增加用户显式触发「测试连接」时发往内置模型服务商固定端点的请求；命令白名单增加 AI 目录读取、配置读写、密钥写入/清除与连接测试；保持前端无直接网络能力、密钥不落明文。

## Impact

- 前端：`src/components/SettingsDialog.tsx`（新增分组）、新增 `src/features/settings/useAiModel.ts`、`src/api/commands.ts`、`src/types/ipc.ts`、`src/styles/app.css`。
- Rust：新增 `src-tauri/src/ai/`（供应商目录、genai 传输封装、配置与密钥、测试服务）与 `src-tauri/src/commands/ai.rs`；`persistence.rs`（应用级 `ai.json`）、`state.rs`（AI 密钥存取器）、`error.rs`（AI 错误码）、`lib.rs`（命令注册）。
- 依赖：新增 `genai = 0.7.7`（`default-features = false`，复用现有 `reqwest` rustls-no-provider 与 `rustls` ring）；不引入 Node SDK。
- 测试：新增 Rust 目录、配置校验、genai 传输封装的单测与本地 mock 请求集成测试，以及前端模型分组交互测试；更新 `tests/settings.test.tsx` 的分组断言；补充 Windows 交叉编译验证。
- 隐私：仅「测试连接」时联网，发送固定问候；文档内容与工作区信息不参与；API Key 只进系统凭据管理器。
- 数据迁移：无。首次保存时创建 `ai.json`；旧版本忽略该文件，不影响运行。