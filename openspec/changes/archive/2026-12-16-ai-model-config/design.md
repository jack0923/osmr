# Design

## Context

- 设置面板按「外观 / 翻译 / 更新 / 关于」分组；外观字体存前端 localStorage，翻译与更新均无用户可操作设置。模型配置需要成为第一个由用户填写、且会被后端读取和用于联网的设置。
- 后端是唯一的网络出口：翻译固定端点、更新固定端点、远程工作区连接均受 `security-permissions` 约束；前端无网络能力，命令面固定。模型请求必须沿用这一边界。
- 远程连接已有成熟的密钥处理先例：`keyring` 写系统凭据管理器、写入结果区分 `System` / `SessionOnly`、会话缓存兜底、密钥不进入连接记录。
- 持久化由 `PersistenceStore` 统一负责：应用级文件与工作区级容器均使用版本化 JSON、临时文件 + rename 原子写、单一 Mutex 串行化，读取损坏一律退化为空。
- 参考 `@earendil-works/pi-ai` 的「聚合目录 + 统一调用」形态，但传输层选用 Rust 聚合库 `genai` 0.7.7（MIT/Apache，edition 2024）。已用独立 spike 验证：`ServiceTarget` 可直接注入固定端点、keyring 密钥与自定义模型 ID，不读环境变量；OpenAI 兼容、Anthropic Messages、Gemini 原生三种协议均按预期构造请求；401 可通过 `Error::status()` 取得；`default-features = false` + 自有 reqwest `rustls-no-provider` + `rustls` ring 可编译。该版本为 0.7.7 稳定版，main 的 0.8.0-alpha 有破坏性改动，必须锁定版本。

## Goals / Non-Goals

**Goals:**

- 一次选择即完成配置：服务商 → 模型 → 密钥 → 可选测试，用户无需知道地址与协议。
- 供应商目录、端点与协议只存在于 Rust 侧，前端拿不到可替换的地址。
- 配置为应用级、无工作区依赖；密钥只进系统凭据管理器。
- 用 `genai` 的适配器覆盖九家服务商：OpenAI 兼容、Anthropic Messages 与 Gemini 原生协议，并由它处理各家模型参数差异。
- 连接测试走与未来 AI 阅读相同的端点、认证与响应判定路径，为后续能力打底。

**Non-Goals:**

- 不接入任何 AI 阅读功能（翻译、摘要、问答、改写），不发送文档内容。
- 不提供自定义 Base URL / 自定义供应商；端点保持构建期固定。
- 不做服务商模型列表的在线发现、OAuth 登录、Azure/Bedrock/Vertex 等企业部署形态。
- 不做多套配置档案、按工作区隔离或团队同步；仅保存一组生效配置。
- 本期不使用流式、工具调用或图片输入；只需一次最小请求（`genai` 的相应能力留待后续 AI 阅读）。

## Decisions

### D1 供应商目录由 Rust 内置，前端只拿非敏感元数据

新增 `src-tauri/src/ai/catalog.rs`，以静态表维护供应商：

```text
ProviderSpec {
  id, name, adapter, base_url, key_url?, preset_models: Vec<ModelPreset>
}
ModelPreset { id, label }
Adapter = DeepSeek | BigModel | Moonshot | Aliyun | OpenAi | Anthropic | Gemini
```

`adapter` 映射到 `genai::AdapterKind`；`OpenAi` 使用 `AdapterKind::OpenAI`，覆盖豆包、硅基流动等 OpenAI 兼容服务。`ai_catalog` 命令返回 `{ id, name, presets }` 与可选的获取密钥链接，**不返回 base URL、认证方式或适配器**。前端不拼接 URL，也不决定请求形状。

首版目录（base URL 与预设模型为初始值，实施时按各官方文档核对；已按 2026-12 官方文档更新预设，模型 ID 已允许自定义，目录过期不会堵死用户）：

| id | 名称 | genai 适配器 | 固定 Base URL | 预设模型 |
| --- | --- | --- | --- | --- |
| `deepseek` | DeepSeek | `DeepSeek` | `https://api.deepseek.com/v1/` | `deepseek-chat`、`deepseek-reasoner` |
| `zhipu` | 智谱 GLM | `BigModel` | `https://open.bigmodel.cn/api/paas/v4/` | `glm-4.7`、`glm-4.6` |
| `moonshot` | Kimi | `Moonshot` | `https://api.moonshot.cn/v1/` | `kimi-k2-turbo`、`kimi-k2-thinking` |
| `qwen` | 通义千问 | `Aliyun` | `https://dashscope.aliyuncs.com/compatible-mode/v1/` | `qwen3-max`、`qwen3-plus`、`qwen3-flash` |
| `doubao` | 豆包 | `OpenAI` | `https://ark.cn-beijing.volces.com/api/v3/` | `doubao-seed-1-8`（接入点 ID 用自定义模型填写） |
| `siliconflow` | 硅基流动 | `OpenAI` | `https://api.siliconflow.cn/v1/` | `deepseek-ai/DeepSeek-V3.2-Exp`、`Qwen/Qwen3-235B-A22B-Instruct-2507` |
| `openai` | OpenAI | `OpenAI` | `https://api.openai.com/v1/` | `gpt-5.1`、`gpt-5.1-mini` |
| `anthropic` | Anthropic | `Anthropic` | `https://api.anthropic.com/v1/` | `claude-opus-5-5`、`claude-sonnet-5-5`、`claude-haiku-5-5` |
| `gemini` | Google Gemini | `Gemini` | `https://generativelanguage.googleapis.com/v1beta/` | `gemini-3-pro`、`gemini-3-flash` |

- 为什么存 base URL 而不是完整请求 URL：`genai` 适配器会在 base URL 后拼接协议路径（OpenAI 兼容 `/chat/completions`、Anthropic `/messages`、Gemini `/models/{model}:generateContent`），因此目录存以 `/` 结尾的 base URL。地址仍是构建期常量，请求路径由适配器固定，运行时不接受任意地址，安全属性不变。
- 为什么不是前端常量：端点若在 JS 中，既扩大了可篡改面，也会让后续 AI 阅读多出一份地址来源；目录放 Rust 后，UI 与请求层天然同源。
- 版本策略：锁定 `genai = 0.7.7`；0.8.0-alpha 的流式 API 有破坏性改动，不跟随 main。升级视为独立变更。
- 备选：继续自写双协议适配（约百余行）。省一个依赖，但需自行处理 GPT-5 的 `max_completion_tokens`、推理模型的采样参数限制、Anthropic `max_tokens`/版本头、Gemini 原生协议等差异；spike 已证明 `genai` 能覆盖这些情况，故改用 `genai`。
- 备选：直接在前端使用 pi-ai。违反前端无网络约束，且 Node SDK 依赖无法打包进 Tauri 前端。

### D2 生效配置存应用级 `ai.json`，由后端校验与读取

- 位置：`<app_data_dir>/osmr/ai.json`，与 `registry.json`、`connections.json` 同级；不进入工作区目录。
- 形状：`{ "version": 1, "providerId": "deepseek", "modelId": "deepseek-chat" }`；不含任何密钥字段。
- `PersistenceStore` 新增 `read_ai_config` / `write_ai_config`，复用现有版本化信封、原子写与容错口径：文件缺失、解析失败、版本不符、服务商不在目录或模型非法，一律读为未配置。
- `ai_config_set(providerId, modelId)` 在写入前校验：服务商必须在目录中；模型 ID 去首尾空白后长度 1–200、不含控制字符与空白（允许 `/`、`.`、`-`、`_`、`:`、`@`）。写入成功即以新值生效。
- 为什么不用 localStorage（外观的设置方式）：模型配置未来必须由 Rust 后端在发起 AI 阅读时直接读取，不能依赖前端回传；同时密钥状态需要服务端派生，配置与密钥放在同一侧更容易保持一致性。
- 为什么不做按工作区隔离：模型是应用能力而非项目数据；换工作区不应让用户重新配置。

### D3 密钥存取抽取为共享模块，AI 使用独立 keyring 命名空间

把 `remote/credentials.rs` 的通用部分上移为 `src-tauri/src/security/secrets.rs`：

- `SecretBackend`、`CredentialPersistence`、`Credentials`（会话缓存 + 后端）保持不变；`KeyringBackend` 增加 `service` 字段，`Credentials::system(service)` 显式指定命名空间。
- 远程连接使用 `osmr.remote`（行为与现网一致）；AI 使用 `osmr.ai`，账户名即 provider id，按服务商分别保存。
- `AppState` 的手写 `Default` 初始化两个实例：`credentials`（远程）与 `ai_credentials`（AI）。`AppState::default()` 的既有调用方不受影响。
- 备选：在 `ai/` 下复制一份凭据实现。避免重复维护同一套密钥语义（会话语义、失败回退、不落盘保证），选择抽取。

命令与语义：

- `ai_key_set(providerId, secret)`：校验服务商与密钥（去首尾空白后非空、≤512 字符、无控制字符），写入 keyring；返回 `System` / `SessionOnly`。`SessionOnly` 时界面常驻提示「仅本次会话可用」。
- `ai_key_clear(providerId)`：删除会话缓存与系统条目，幂等。
- `ai_config_get`：返回 `{ providerId, modelId, configuredProviders }`；`configuredProviders` 由对目录内每家服务商查询 `load()` 得出（仅布尔，不含密钥）。设置面板打开时一次取得，用于切换服务商时正确显示「已保存 / 未保存」。
- 所有读取路径都不返回密钥原文；错误与日志不包含密钥。

### D4 连接测试：固定问候、固定端点、genai 传输

`ai_model_test` 为异步命令，读取已保存配置与当前服务商密钥；缺配置或密钥返回 `AI_NOT_CONFIGURED`。

- 依赖与客户端：新增 `genai = { version = "=0.7.7", default-features = false }`；复用应用现有 `reqwest`（`rustls-no-provider`）与 `rustls` ring。`ai/service.rs` 维护一个共享 `reqwest::Client`（30 s 超时、`OSMR/0.1` UA），并以其构建 `genai::Client`（`Client::builder().with_reqwest(...).build()`）；初始化时幂等安装 ring provider，保证先于翻译使用时 TLS 可用。
- 请求：用 `ServiceTarget` 直接指定本次调用，绕过 genai 的认证、端点与模型名推断：

  ```rust
  ServiceTarget {
      endpoint: Endpoint::from_static(spec.base_url),
      auth: AuthData::from_single(key),
      model: ModelIden::new(spec.adapter, model_id),
  }
  ```

  调用 `exec_chat(target, ChatRequest::from_user("ping"), Some(&ChatOptions::default().with_max_tokens(1024)))`。
- 已验证的行为：`ServiceTarget` 不会被环境变量覆盖（spike 中设置假 env key，实际请求使用注入 key）；自定义模型 ID 原样进入请求体；OpenAI 兼容适配器对 GPT-5 自动改用 `max_completion_tokens`；Anthropic 适配器发送 `x-api-key`、`anthropic-version: 2023-06-01` 与 `max_tokens`；Gemini 原生适配器发送 `x-goog-api-key` 与 `contents` / `generationConfig`。
- 成功判定：`exec_chat` 返回 `Ok(ChatResponse)` 即视为连接成功（HTTP 2xx 且响应可解析）。不要求文本非空，避免推理模型把 1024 token 耗在思考上时误判失败。
- 错误映射：用 `Error::status()` 取得 HTTP 状态。
  - 401 / 403 → `AI_AUTH_FAILED`（密钥无效或无权访问）。
  - 400 / 404 / 422 → `AI_MODEL_REJECTED`（模型不可用）。
  - 429 / 5xx / 无状态（网络、超时、解析失败） → `AI_REQUEST_FAILED`。
  - 缺少认证或配置 → `AI_NOT_CONFIGURED` / `INVALID_AI_CONFIG`。
  - genai 的错误 Display 可能包含响应体；只取截断后的上游说明，统一脱敏，绝不含请求头或密钥。
- 不做自动重试：测试由用户显式触发，失败原因立即可见；避免对错误密钥连续施压。
- 返回 `{ latencyMs }`，界面显示「连接成功 · 320 ms」。
- 传输层封装：`AiTransport` 包住 genai 调用；单测用假实现覆盖命令映射，另用一个最小 TCP mock server 做集成测试，验证实际 genai 路径（OpenAI 兼容 / Anthropic / Gemini、自定义模型 ID、env 不生效、401/404 映射、错误不含密钥）。不再维护 `ai/protocol.rs`。
- 版本头约束：genai 0.7.7 将 Anthropic `anthropic-version` 固定为 `2023-06-01`；基础对话可用。若后续需要 2026-10-21 的新特性，可通过 `ChatOptions::extra_headers` 覆盖版本头，但请求体形状仍由库决定，需评估或提交上游。

### D5 IPC、类型与错误码

前端命令（`src/api/commands.ts`）：

- `aiCatalog(): AiProvider[]`
- `aiConfigGet(): AiConfigView`
- `aiConfigSet(providerId, modelId): void`
- `aiKeySet(providerId, secret): AiKeySaveResult`
- `aiKeyClear(providerId): void`
- `aiModelTest(): AiTestResult`

`src/types/ipc.ts` 增加 `AiProvider`、`AiPresetModel`、`AiConfigView`、`AiKeySaveResult`、`AiTestResult`。所有命令不依赖已打开工作区。

`error.rs` 新增稳定错误码：

- `AI_NOT_CONFIGURED`：未选择服务商/模型或未保存密钥。
- `AI_AUTH_FAILED`：认证失败。
- `AI_MODEL_REJECTED`：模型不可用。
- `AI_REQUEST_FAILED`：网络、超时、限流、服务端错误或响应非法。
- `INVALID_AI_CONFIG`：服务商未知或模型/密钥格式非法。

错误 `details` 不携带密钥；上游消息只作为截断后的文本放进 `message`。

### D6 设置面板「模型」分组：一屏完成配置

新增 `src/components/AiModelPanel.tsx` 与 `src/features/settings/useAiModel.ts`（面板随设置弹窗挂载，关闭即卸载；打开时并行读取目录与配置，不联网）。

布局（沿用 `.settings-section`、`.settings-hint`、`.settings-error`、`.button` 等既有样式，新增少量 `.settings-ai-*` 字段样式）：

1. 顶部一句说明：「选择服务商并填入 API Key；密钥仅保存在系统凭据管理器。」
2. 服务商 `<select>`（原生）与模型 `<select>`（原生）并排；模型列表来自当前服务商预设，最后一项为「自定义模型 ID…」。
3. 选择自定义后出现文本输入，提交时机为 Enter 或失焦；非法输入保持原选择并就地提示；Escape 放弃本次输入。模型切换（含自定义提交）立即保存。
4. 密钥行：`type="password"` 输入 + 「保存密钥」按钮；已保存时显示「已保存」状态与「清除」链接，输入框不回显原文。保存成功清空输入；`SessionOnly` 时显示常驻提示。
5. 测试行：「测试连接」按钮 + `role="status"` 结果文本；已保存配置与密钥才可点。进行中禁用并显示「正在测试…」（用 `useDelayedBusy` 避免快速测试闪烁）；失败用 `role="alert"` 呈现可读原因。
6. 底部一句隐私说明：「测试连接会向所选服务商发送一条固定问候，不含文档内容。」
7. 有 `keyUrl` 的服务商显示「获取 API Key」链接，经既有 opener 插件只打开 http/https。

交互与稳定性：

- 切换服务商：模型重置为该服务商首个预设并保存；密钥状态按 `configuredProviders` 立即更新；不自动测试。
- 配置保存串行化（Promise 链 + 序列化去重），避免快速切换时旧响应覆盖新状态；保存失败保留本次会话选择并提示。
- 分组内容变化不改变弹窗高度/位置（既有 `modal--stable`）；新控件使用既有语义 token、原生控件与焦点样式，窄窗下不横向溢出。
- 标签顺序：外观、模型、翻译、更新、关于；「恢复默认」仍只在「外观」出现（现有条件不变）。

备选：把服务商与模型合并成一个下拉、或做成卡片选择。首版选择两个原生 `<select>`：交互最直接、键盘与读写屏语义完整，信息密度符合产品基线；后续 AI 阅读若需要切换模型，可复用同一目录做轻量菜单。

### D7 模块布局

Rust：

- `src-tauri/src/ai/mod.rs`：模块导出、配置校验（provider/model/key）、错误映射辅助。
- `src-tauri/src/ai/catalog.rs`：静态目录、genai 适配器映射与预设模型、按 id 查找。
- `src-tauri/src/ai/service.rs`：共享 reqwest/genai 客户端、`AiTransport` 封装、错误映射与 `ai_model_test` 的核心逻辑。
- `src-tauri/src/commands/ai.rs`：六个 Tauri 命令；取 `AppHandle` 的 store 与 `AppState.ai_credentials`。
- `src-tauri/src/security/secrets.rs`：由 `remote/credentials.rs` 上移的凭据模块；`security/mod.rs` 注册。
- `persistence.rs`：`ai.json` 读写方法；`state.rs`：`ai_credentials` 字段与手写 `Default`；`error.rs`：五个错误码；`lib.rs`：注册命令。

前端：

- `src/features/settings/aiModel.ts`：纯函数（模型/密钥输入规范化、错误码到文案、预设查找）。
- `src/features/settings/useAiModel.ts`：目录/配置加载、保存链路、密钥状态、测试状态。
- `src/components/AiModelPanel.tsx`：分组内容。
- `src/components/SettingsDialog.tsx`：新增 tab；`src/api/commands.ts`、`src/types/ipc.ts`、`src/styles/app.css`。

### D8 测试与验证

Rust 单测：

- 目录：id 唯一且 kebab-case、base URL 均为 https 且以 `/` 结尾、九家 genai 适配器映射完整、每家有非空预设、`keyUrl` 为 http(s)。
- 配置：合法读写跨重启；损坏/版本不符/未知服务商读为未配置；模型校验拒绝空、空白、控制字符、超长；配置文件不含密钥。
- 凭据：系统后端写入/读取/删除、后端失败回退会话缓存、模拟重启后会话密钥消失；抽取后远程凭据既有测试保持通过。
- 传输：假传输层覆盖命令映射；本地最小 TCP mock server 集成测试覆盖 OpenAI 兼容 / Anthropic / Gemini 的请求路径、认证头与请求体、自定义模型 ID、环境变量不生效、401/404 状态映射、错误文本不含密钥。
- 命令层：未打开工作区也能读取目录、保存配置、测试（测试用假传输层）。
- Windows 目标：按现有 cargo-xwin 流程对 `x86_64-pc-windows-msvc` 做一次编译验证，确认 genai + ring 无 aws-lc 依赖且能通过交叉编译。

前端测试：

- 设置面板出现「模型」tab；切换后呈现服务商、模型、密钥与测试控件；底栏「恢复默认」不出现。
- 切换服务商刷新预设；选择预设/自定义模型调用保存；空模型不保存。
- 保存密钥后显示已保存状态；`SessionOnly` 显示提示；清除后状态复位。
- 未配置时测试按钮禁用；点击测试成功/失败分别呈现状态与可读错误；切换配置不触发测试命令。
- 现有 `tests/settings.test.tsx` 的 commands mock 扩展新命令，分组断言更新为五个。

人工验证：

- `npm run tauri dev` 下用真实密钥验证至少一家 OpenAI 兼容服务商与 Anthropic；无密钥时验证错误路径（无效密钥、错误模型、断网）。密钥只由用户在桌面输入，不写入仓库或日志。
- 发布前按 CLAUDE.md 运行 `npm run verify`。

## Risks / Trade-offs

- [预设模型 ID 随服务商演进过期] → 允许自定义模型 ID；目录是单点静态表，随版本更新即可；失败提示指向「模型不可用」。
- [服务商协议差异由 genai 适配器吸收] → 测试仍只发最小公共请求（model、messages、max_tokens）；遇到适配器未覆盖的服务商差异，优先改走 OpenAI 兼容端点，必要时评估自写适配。
- [genai 0.7.7 为 pre-1.0，0.8.0-alpha 有破坏性改动] → 锁定 `=0.7.7`，传输层包在自有 `AiTransport` 内；升级单独立项，并用 mock 集成测试回归。
- [genai 将 Anthropic 版本头固定为 2023-06-01] → 基础对话可用；需要新版本特性时用 `ChatOptions::extra_headers` 覆盖并评估 payload 兼容性，或提交上游/另立变更。
- [feature 统一副作用] → `serde_json` 启用 `preserve_order`、`base64` 0.23 与 0.22 并存、`reqwest` 增加 stream/gzip/charset/http2；验证持久化序列化与全部测试无行为回归。
- [Windows 交叉编译未实测] → 按现有 cargo-xwin 流程对 `x86_64-pc-windows-msvc` 做编译验证；genai 不启用 aws-lc，沿用 ring。
- [genai 错误文本可能包含响应体] → 只取截断后的上游说明，统一脱敏，不渲染原始响应；错误与日志不含密钥。
- [Linux 开发环境 keyring 不可用] → 走既有 `SessionOnly` 回退并提示；测试连接仍可用；Windows 发布环境使用系统凭据管理器。
- [配置读取时逐个探测九家 keyring 可能慢] → 仅在打开设置时执行一次，且只读布尔；若实测明显卡顿，后续可改为按需查询当前服务商。
- [中转网关用户无法使用] → 明确非目标：首版只允许官方内置端点；如确有需求，另立 change 评估自定义地址与安全边界。
- [推理模型在 1024 token 内没有可见文本] → 判定只看 `exec_chat` 是否返回 Ok，不要求文本内容，避免把有效配置误判为失败。
- [密钥短暂存在于前端输入与 IPC 内存] → 与远程连接凭据同一信任模型：不持久化、不回读、不写日志；后端优先 keyring，失败才留在会话内存。

## Migration Plan

- 无数据迁移：首次保存时创建 `ai.json`；旧版本不识别该文件，忽略即可。回滚时移除命令、分组与 `genai` 依赖，残留 `ai.json` 与 `osmr.ai` keyring 条目不影响旧版本运行。
- 密钥命名空间 `osmr.ai` 与远程 `osmr.remote` 分离，互不清除。
- 依赖新增 `genai = 0.7.7`，复用现有 reqwest/rustls ring；发布前运行 `npm run verify`；仅开发验证时按 `verify:quick` 门禁执行。

## Open Questions

- 各服务商预设模型清单需在实施时按官方文档核对最新可用模型；清单增删不改变本设计结构与规格。
- genai 0.8 正式版发布后是否升级、以及是否会带来 Anthropic 版本头更新，留待后续独立变更评估。