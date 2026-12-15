# Design

## Context

- 现状（承接 ai-model-config）：`src-tauri/src/ai/catalog.rs` 以 `pub static PROVIDERS` 硬编码九家供应商的固定 base URL 与预设模型；`ai_catalog` 命令把静态目录以 DTO 返回前端；`useAiModel` 并行读取目录与配置；`ai_config_set` / `ai_key_set` 只接受目录内 provider id；`ai.json` 存生效配置、`osmr.ai` keyring 存密钥；连接测试用 `genai` + 共享 reqwest（30s 超时、ring、`OSMR/0.1` UA）。
- 公开聚合目录 `models.dev`（`https://models.dev/api.json`，MIT 开源，OpenCode / pi-ai 同源）实测可达、结构为 `{ "<providerId>": { id, name, api?, npm, env, doc, models: { "<modelId>": { id, name, release_date, modalities, … } } } }`，当前含 330 家供应商（其中 289 家 `@ai-sdk/openai-compatible`、7 家 `@ai-sdk/openai`、9 家 `@ai-sdk/anthropic`、google 为 `@ai-sdk/google`），模型信息（gpt-6.x、deepseek-v4、glm-5.4、kimi-k3、gemini-4 等）更新及时。
- 请求需要尊重系统代理（本机开发环境经 127.0.0.1:7897）；当前 reqwest 依赖未启用 `system-proxy` 特性。
- 含 `ai-model-config` 的版本尚未发布，provider id 命名空间切换无正式版本历史数据负担。
- 2026-12-15 临时 spike：`models-dev-rs` 0.1.0 可在本机 Rust 1.97 下解析真实目录，但最低要求 Rust 1.94，高于项目声明的 1.89；单条 provider 字段类型异常可导致全目录解析失败。故复用既有 `reqwest` + `serde` 自行解析所需字段，不引入该库；不维护具体供应商或模型清单。真实目录存在模板地址、本地 HTTP 地址及模型级 `provider.api`，不能假设每条均可直接使用。

## Goals / Non-Goals

**Goals:**

- 供应商与模型列表完全由在线目录驱动，应用内不再维护静态供应商/模型清单；协议能力映射（OpenAI 兼容 / Anthropic / Gemini）作为代码能力保留。
- 刷新机制成熟可控：本地缓存 + 24h TTL、打开分组过期后台刷新、显式「刷新模型列表」、失败回退缓存、刷新进行中不重复请求。
- 当前所选且已保存密钥的服务商可经 `/models` 做账号级发现，结果并入列表并缓存；不主动查询其他服务商。
- 目录及其服务地址均视为不可信；发送密钥前确认目标，变更后重新确认，并约束 URL、解析及重定向。

**Non-Goals:**

- 不把 `models.dev` 的全部元数据（价格、上下文、模态等）搬进界面；只取展示所需的名称与模型标识/名称。
- 不引入新的目录 SDK 或 Node SDK；为代理检测可将 reqwest 已使用的 `hyper-util` 和 HTTP URI 类型声明为直接依赖，不把缓存或列表暴露给前端之外的持久化面。
- 不做后台定时轮询（仅打开面板过期刷新 + 显式刷新）。
- 不自动在保存密钥时拉取官方列表（由刷新触发，保持「保存密钥不联网」）。

## Decisions

### D1 目录来源：models.dev 单一固定端点 + 协议过滤

- 固定端点常量 `https://models.dev/api.json`（构建期绑定，HTTPS）。
- 解析为 `CatalogProvider { id, name, protocol, base_url, doc_url?, models: Vec<CatalogModel> }`：
  - 协议映射按 `npm`：`@ai-sdk/openai-compatible` 与 `@ai-sdk/openai` → OpenAI 兼容（`AdapterKind::OpenAI`）；`@ai-sdk/anthropic` → Anthropic；`@ai-sdk/google` → Gemini；其余（bedrock、azure、cohere、vertex、responses 等）丢弃。
  - `base_url`：取目录 `api` 字段（去尾斜杠后补 `/`）；仅 OpenAI、Anthropic、Google 的对应原生条目缺失地址时使用各自协议默认端点，其他缺失地址条目跳过，禁止按协议把其他供应商密钥发往默认端点。拒绝非 HTTPS、URL 凭据、片段、模板占位符及非法地址；具体网络限制见 D5。
  - 模型级 `provider.api` / `provider.npm`：优先使用模型级声明的端点和协议，缺省字段沿用供应商级值；仅保留本应用支持且有效的协议与 HTTPS 地址。所选模型的实际协议和规范化端点共同决定请求方式，模型级端点与供应商端点一样必须经过 D5 校验和用户确认；不支持的模型级协议或不安全的地址跳过。发现请求使用供应商级端点，不沿用模型级覆盖。
  - 模型过滤：`modalities.output` 含 `text` 且 id 不含 `embedding`（排除纯图片/TTS/嵌入模型）；按 `release_date` 降序（新模型在前，切换服务商默认选中最新模型）；`label = name`（缺失回退 id）。
  - `doc_url` 取 `doc`（仅 http/https），作为面板「服务商文档」链接（取代原「获取 API Key」，目录不提供独立密钥申请链接）。
- 复用 `reqwest` 获取、`serde_json::Value` 分离条目并用 `serde` 校验所需字段；单个无效 provider 或 model 跳过并保留其余有效条目。顶层非法、超限、解析失败或没有任何有效供应商时视为整体失败，不覆盖旧缓存；对响应大小、条目数量及字符串长度设置上限。使用测试数据覆盖单条损坏与整体失败，避免依赖线上测试。
- 不引入 `models-dev-rs`：实测可解析当前目录，但其 1.94 MSRV 高于项目声明的 1.89，且单条字段类型异常使全目录报错；库也不负责本项目的刷新调度、持久化及地址信任控制。
- 为什么不用各官方 `/models` 作为唯一来源：未配置密钥的供应商无法查询，且 OpenAI 兼容 `/models` 只给裸 id；聚合目录提供开箱全量 + 可读名称，官方发现作为账号级补充（D3）。
- provider id 改为 models.dev 的 provider key（如 `zhipuai`、`moonshotai-cn`、`alibaba-cn`、`volcengine`、`siliconflow-cn`、`deepseek`、`openai`、`anthropic`、`google`）。未发布，无迁移。

### D2 缓存与刷新：`ai-catalog.json` + TTL 24h

- 新持久化文件 `<app_data_dir>/osmr/ai-catalog.json`（与 `ai.json` 同级，经 `PersistenceStore` 版本化信封 + 原子写）：
  ```json
  {
    "version": 1,
    "fetchedAt": 1765...,
    "providers": [
      { "id", "name", "protocol", "baseUrl", "docUrl", "models": [{ "id", "label" }] }
    ],
    "discovered": {
      "<providerId>": { "fetchedAt": 1765..., "models": [{ "id", "label" }] }
    }
  }
  ```
  只保存过滤后子集与所需字段（约数百 KB），不落盘 7 MB 原始目录与原始元数据。
- 读取容错口径同 `ai.json`：文件缺失/损坏/版本不符 → 视为无缓存；无效 provider 条目跳过。
- TTL 常量 `CATALOG_TTL_MS = 24h`；`AiCatalogView.stale = fetchedAt 缺失或 now - fetchedAt > TTL` 由后端计算。
- 刷新编排 `refresh_catalog`（`ai/refresh.rs`）：
  1. `try_lock` 语义的刷新闸门（`AppState.catalog_refresh: tokio::sync::Mutex<()>`）：若等待期间已有其他刷新完成（`fetchedAt` 变化）直接返回最新缓存，不重复请求；否则执行刷新。
  2. GET 目录端点（共享 reqwest 客户端，30s 超时、UA 不变）；解析+过滤失败或网络失败 → 保留旧缓存；无旧缓存则返回 `AI_CATALOG_FAILED`。
  3. 仅对当前所选、已保存密钥且端点已确认的服务商尝试发现（D3）；发现失败不影响目录。合并后写缓存（更新 `fetchedAt` 与 `discovered`），其他服务商既有发现缓存保留。
- 联网时机：`ai_catalog` 命令只读缓存不联网；`ai_catalog_refresh`（async）才联网。前端在打开模型分组且 `stale` 时后台调用一次，并始终提供显式刷新入口。
- 备选：应用启动时刷新——会让「未打开设置的会话」也联网，与最小网络面冲突；打开面板时刷新已覆盖「维持最新」。

### D3 官方 `/models` 在线发现（账号级）

- 仅对当前所选、已保存密钥且目标端点已确认的服务商、仅在刷新目录时尝试；三种协议解析：
  - OpenAI 兼容：`GET {base_url}models`，`Authorization: Bearer <key>` → `{ data: [{ id }] }`。
  - Anthropic：`GET {base_url}models?limit=1000`，`x-api-key: <key>`、`anthropic-version: 2023-06-01` → `{ data: [{ id, display_name }] }`。
  - Gemini：`GET {base_url}models?pageSize=1000`，`x-goog-api-key: <key>` → `{ models: [{ name: "models/<id>", displayName, supportedGenerationMethods }] }`；过滤 `generateContent`，id 去 `models/` 前缀。
- 合并：官方结果与目录模型按 id 取并集（label 优先目录 `name`，否则 `display_name` 或 id）；不把并集标称为账号实际可用，列表中目录模型不保证账号有权限。
- 失败（网络、401、格式非法、key 缺失）静默：不覆盖已缓存的 discovered、不影响目录其余内容、错误文本不含密钥（复用现有脱敏口径）；结果条数上限（如 2000）防止异常大响应。
- 备选：每个协议引入 SDK 的 models API——genai 0.7.7 无统一列表 API；手写 3 个端点（各 ~20 行 + 测试）更可控。

### D4 命令面与视图形状

- `ai_catalog() -> AiCatalogView`（只读缓存，不联网）：
  ```ts
  interface AiCatalogView {
    providers: AiProvider[];      // { id, name, models: {id,label}[], keyUrl: string|null }
    fetchedAt: number | null;
    stale: boolean;
  }
  ```
  `providers[].models` 已合并 discovered（后端完成），前端不接触 `baseUrl`、`protocol`、`discovered` 原始字段。
- `ai_catalog_refresh() -> AiCatalogView`（async，联网，返回刷新后视图）。新增错误码 `AI_CATALOG_FAILED`（目录获取/解析失败）。
- `ai_config_get` / `ai_config_set` / `ai_key_set` / `ai_key_clear` / `ai_model_test` 签名不变；provider 合法性改按当前缓存目录判定（目录缺失时配置按未配置处理；`ai_config_set` 拒绝未知 provider 返回 `INVALID_AI_CONFIG`）。`read_ai_config` 只做形状/模型格式校验，provider 归属校验留在命令层对照目录执行。
- 新增受限确认命令：前端按当前 provider 查询后端生成的待确认规范化端点并展示，用户确认时将 provider 与待确认端点一起提交；后端重新读取当前目录、原子比对目标并只记录匹配的确认，拒绝过期或前端篡改的地址。确认存于版本化应用级文件，不含密钥；测试与发现仍由后端独立核验确认。目录 DTO 本身不暴露端点。
- `ai_model_test` 取所选模型的有效端点和协议构造 `ServiceTarget`；自定义模型没有目录条目时使用供应商级端点和协议。目标端点必须通过 D5 确认门禁。
- DTO 类型 `ModelPreset` 更名 `AiModel { id, label }`；`AiProvider.presets` 更名 `models`（未发布，无需兼容层）。

### D5 网络与代理

- `reqwest` 依赖新增 `system-proxy` 特性（`default-features = false` 下显式启用），让目录获取等请求能够遵循系统代理；携密的发现与测试在显式 HTTP/环境代理命中时拒绝，在系统 TUN/fake-IP 代理场景下放行（TUN 不会由 hyper-util 的代理匹配器暴露）。是否影响翻译应单独回归验证；不引入额外 TLS 后端。
- 目录端点与原生服务商默认端点为构建期常量；provider 地址来自目录且不接受用户输入，但 HTTPS 不等于可信。首次向端点发送密钥（包括自动发现和连接测试）之前，显示供应商名称和规范化后的完整目标地址，由用户明确确认；按 provider + 规范化端点持久化确认，地址变更或确认缺失时不发送密钥，等待重新确认。自动刷新不得弹窗或发送未确认密钥。
- 拒绝非 HTTPS、URL 用户信息、片段、模板、无效端口与回环/私有/链路本地等非公网地址；系统 TUN/fake-IP 代理常见虚拟地址段（`198.18.0.0/15`、`2001:2::/48`）按整组解析视图单独允许，不视为普通公网地址，仍依赖 TLS 域名证书校验与禁止重定向；同一解析结果混用公网与虚拟地址时拒绝。连接时对解析出的所有目标地址执行校验并绑定经校验的连接，防 DNS 重绑定。禁用携密请求的重定向（目录获取仅允许受控的同源 HTTPS 重定向）。显式 HTTP/环境代理无法确保目标校验时，禁止携密请求并提示用户。日志不记录密钥。
- `ai_model_test` 与官方发现共用同一地址校验及确认门禁；UI 增加端点确认交互，不能只由前端决定是否允许发送。

### D6 前端：数据层与面板

- `useAiModel` 扩展：
  - 挂载：`aiCatalog()` + `aiConfigGet()` 并行；若 `stale` 则后台调用 `aiCatalogRefresh()`（不阻塞界面），成功后更新 providers/fetchedAt 并重新读取配置（provider 是否可识别可能变化）。
  - 状态：`catalogStatus: loading|ready|error`（无缓存且获取失败/加载中）、`refreshing`、`refreshError`（仅显式刷新失败）、`modelsEmpty` 判定。
  - `refreshModels()`：显式入口；进行中禁用；失败保留旧列表并显示可读错误；成功清除错误。
  - 保存/测试/密钥流程不变；`saveModel` 仍基于规范化与 provider 存在性；目录刷新绝不自动改写 `ai.json`。
- `AiModelPanel`：
  - 服务商下拉使用 `<optgroup>`：已保存密钥的服务商在前，其余在后；模型下拉 = 当前服务商 `models` + 「自定义模型 ID…」。
  - 工具行增加「刷新模型列表」按钮（对齐现有 button/link 样式）+ `role="status"` 状态（正在刷新…）与 `role="alert"` 错误；无缓存时展示空态文案与重试（复用显式刷新）。首次发送密钥前展示并确认目标端点；端点变化时重新确认，拒绝后不发送。
  - 已保存但不在列表中的模型 ID：仍按自定义显示当前值并可保留（不强制回退到首个模型；切换服务商才重置）。
  - 「获取 API Key」链接改为「服务商文档」，href 仅 http/https，经 opener 打开。
- 样式沿用 `.settings-ai-*` 语义 token，窄窗不横向溢出、切换分组不跳高（`.modal--stable` 既有约束）。

### D7 模块布局

- Rust：`ai/catalog.rs`（models.dev 解析/过滤/协议映射/视图 DTO）、`ai/refresh.rs`（目录获取 + 官方发现 + 刷新编排）、`ai/service.rs`（连接测试，取目录 provider 参数）、`commands/ai.rs`（新增 `ai_catalog_refresh`，调整 `ai_catalog`/配置校验）、`persistence.rs`（`ai-catalog.json` 读写）、`state.rs`（`catalog_refresh` 互斥闸门）、`error.rs`（`AI_CATALOG_FAILED`）、`lib.rs`（注册命令）。
- 前端：`useAiModel.ts`、`AiModelPanel.tsx`、`aiModel.ts`（模型查找与错误文案）、`api/commands.ts`、`types/ipc.ts`、`styles/app.css`。

## Risks / Trade-offs

- [models.dev 不可达或结构变更] → 缓存兜底；解析容错（缺字段条目跳过而非整体失败）；显式刷新失败有可读错误与重试；端点为构建期常量，失效时改常量即可。
- [provider 列表从 9 家扩到约 300 家，下拉变长] → 已保存密钥分组置顶 + 原生 select 键入定位；模型列表按新模型在前展示。
- [供应商 base URL 来自第三方目录，扩大端点信任面] → HTTPS 不保证归属；按 D5 限制目标与重定向、首次发送及地址变更须确认，不接受用户输入。
- [首次使用需联网获取目录，离线首启无列表] → 明确空态与重试；自定义模型 ID 仍可用（选择服务商后）；这是「不硬编码」的必然代价。
- [官方 `/models` 返回模型可能少于目录（或权限不全）] → 以并集合并，目录 label 优先；失败静默回退目录列表。
- [刷新期间同时点击/自动触发] → 后端互斥闸门 + 前端按钮禁用，不重复请求。
- [请求目录需经代理] → 启用 reqwest `system-proxy` 特性；失败走缓存兜底。

## Migration Plan

- 功能未发布，无数据迁移。旧开发环境的 `ai.json` 若 `providerId` 仍可在目录中匹配（如 `deepseek`）则沿用，否则按未配置处理；旧 provider id 下的 keyring 条目不会被读取（无害可清理）。
- 回滚：移除目录刷新命令与缓存文件即可回到静态目录方案；残留 `ai-catalog.json` 不干扰旧版本。

## Open Questions

- 是否需要在面板增加服务商搜索/筛选以应对约 300 家长尾（当前用分组 + 原生键入定位即可）；可在真实使用反馈后另立优化。
