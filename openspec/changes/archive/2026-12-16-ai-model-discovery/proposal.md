# Proposal

## Why

当前「模型」分组的供应商与预设模型是构建期硬编码目录，模型迭代快，目录上线不久即显陈旧，且无法反映用户账号实际可用的模型；每次更新型号都必须改代码发版。需要以成熟的在线目录与官方模型发现替代硬编码，使服务商与模型列表持续保持最新。

## What Changes

- 移除构建期的供应商列表与预设模型硬编码表。模型目录改为从公开聚合目录 `models.dev`（`https://models.dev/api.json`，OpenCode / pi-ai 同源的活跃开源目录）在线获取，按应用支持的协议（OpenAI 兼容、Anthropic、Gemini）过滤出可用供应商与模型，并缓存到应用数据目录。
- 新增显式「刷新模型列表」操作（命令 `ai_catalog_refresh`）。打开「模型」分组时若本地缓存不存在或过期（TTL 24 小时）则后台自动刷新一次，失败静默回退缓存；显式刷新失败给出可读提示。首次无缓存时展示可重试的加载/空态。
- 当前所选且已保存 API Key 的服务商：刷新时额外尝试调用其 `/models` 端点（OpenAI 兼容、Anthropic、Gemini），把发现到的模型合并进列表并缓存；不查询其他已保存密钥的服务商。模型列表并集不保证账号有权调用所有模型。
- 复用现有 `reqwest` + `serde` 直接获取、逐条容错解析目录，不引入 `models-dev-rs`；项目不维护具体供应商或模型 ID 清单。目录获取失败或整体无效时保留旧缓存。
- 协议适配：按目录条目的 `npm` / `api` 字段映射到 genai 适配器；无法支持的协议（如 Bedrock、Vertex、Responses API 等）不进入可用目录。目录中 `api` 为空的内置协议（OpenAI、Anthropic、Google）使用协议固定默认端点。
- 保留自定义模型 ID 输入：目录未收录或账号专属接入点仍可直接填写；已保存但不在最新列表中的模型 ID 继续有效，不被目录覆盖。
- 「获取 API Key」链接改用目录提供的文档链接（存在时显示）。
- 安全边界更新：目录来源固定为 `models.dev`；目录中的地址视为不可信数据而非天然可信，发送密钥前须由用户确认服务商与实际目标端点，端点改变后重新确认；禁止不安全地址与跨目标重定向。支持模型级协议及端点覆盖，使用相同的安全门禁；界面仍不提供任意地址入口。
- 兼容性：含 `ai-model-config` 的版本尚未发布，无需数据迁移；`ai.json` 中若服务商已不在目录中按现有容错口径读为未配置。

## Capabilities

### New Capabilities

（无新能力；沿用现有 `ai-model-config` 与 `security-permissions`。）

### Modified Capabilities

- `ai-model-config`: 供应商与模型目录由构建期内置改为在线聚合目录 + 官方 `/models` 在线发现与本地缓存；「内置目录开箱可用」等场景改为在线获取 + 缓存兜底；新增刷新/缓存过期/发现合并要求；禁止地址输入入口的要求保留。
- `security-permissions`: 命令白名单新增 `ai_catalog_refresh`；网络白名单新增模型目录刷新与官方模型发现请求，更新零网络与端点范围场景。

## Impact

- 前端：`src/components/AiModelPanel.tsx`、`src/features/settings/useAiModel.ts`、`src/features/settings/aiModel.ts`、`src/api/commands.ts`、`src/types/ipc.ts`、`src/styles/app.css`。
- Rust：`src-tauri/src/ai/catalog.rs`（改为在线目录、缓存与协议映射）、`src-tauri/src/ai/service.rs`（官方 `/models` 发现封装）、`src-tauri/src/commands/ai.rs`（新增 `ai_catalog_refresh` 并扩展目录视图）、`src-tauri/src/persistence.rs`（或独立模块：`ai-catalog.json` 缓存读写）、`src-tauri/src/error.rs`、`src-tauri/src/lib.rs`。
- 依赖：复用现有 `reqwest` 与 `genai`；为安全判断系统代理，将已是间接依赖的 `hyper-util` 与 HTTP URI 类型声明为直接依赖；不引入目录 SDK。
- 数据：新增 `<app_data_dir>/osmr/ai-catalog.json` 缓存（含 `fetchedAt` 与过滤后的目录子集）；`ai.json` 形状不变。
- 测试：Rust 目录解析/过滤/缓存/过期/TTL/官方 `/models` 解析与 mock 集成测试；前端 hook 与面板测试（刷新、缓存过期自动刷新、失败回退、自定义模型保留）。
- 隐私与安全：目录刷新只请求固定聚合目录端点；官方发现仅带认证头请求所选服务商 `/models`；均不携带文档内容、路径或工作区信息。
