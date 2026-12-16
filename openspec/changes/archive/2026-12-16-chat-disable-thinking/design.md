# 设计：文档问答关闭思考模式

## Context

文档问答与连接测试共用 `src-tauri/src/ai/service.rs` 的 `exec_chat`，通过 genai 0.7.7 调用 OpenAI / Anthropic / Gemini 三类适配器。此前 `ChatOptions` 只设置 `max_tokens`，请求不带任何推理参数，模型是否思考完全取决于其默认行为；回答仅取 `response.texts()`，思考内容不会展示，但仍会消耗等待时间与输出额度。

## Decisions

### D1 统一使用 genai 零推理强度

在 `exec_chat` 构造 `ChatOptions::default().with_max_tokens(max_tokens).with_reasoning_effort(ReasoningEffort::Zero)`，连接测试与问答同时生效。genai 对非零推理强度会按模型名后缀解析（如 `-high`），显式 `Zero` 优先于后缀解析，可避免模型名中的关键字意外开启思考。

### D2 DeepSeek 官方端点切换专用适配器

genai 的 `AdapterKind::OpenAI` 在零推理强度下只发送 `reasoning_effort: "none"`，而 DeepSeek 官方接口使用原生 `thinking: {"type":"disabled"}`。`service_target` 对主机为 `deepseek.com` 或其子域的端点改用 `AdapterKind::DeepSeek`（genai 自带并对该字段有测试覆盖）；其他 OpenAI 兼容服务商保持 `AdapterKind::OpenAI`，继续使用 `reasoning_effort: "none"`。端点路径拼接逻辑不变，仍基于用户已确认的端点。

### D3 各协议实际行为

- OpenAI 兼容：`reasoning_effort: "none"`。
- DeepSeek 官方：`thinking: {"type":"disabled"}`，不下发 `reasoning_effort`。
- Anthropic：零推理语义，默认关闭；模型默认开启思考时下发 `thinking: {"type":"disabled"}`。
- Gemini：genai 对 `Zero` 不下发 `thinkingConfig`（2.5 Pro 不支持 0 预算），仅保证不主动启用思考；此限制记录在提案与设计中，不在本次强改。

## Non-Goals

- 不增加用户可切换的思考强度设置，不展示思考过程。
- 不改变上下文组装、历史消息顺序、裁剪规则与错误映射。
- 不修改翻译链路（其独立请求已显式关闭思考）。

## Risks

- 个别第三方 OpenAI 兼容网关可能忽略或不接受 `reasoning_effort: "none"`；该字段为通用 OpenAI 推理参数，若遇到拒绝再按服务商做专用适配。
- 通过代理域名访问 DeepSeek 的端点不会命中官方主机判断，将退回通用参数。

## Tests

- `ai::service` 单元测试断言 OpenAI 兼容请求体含 `"reasoning_effort":"none"`。
- 断言 DeepSeek 官方端点选中 `AdapterKind::DeepSeek`，普通端点仍为 `AdapterKind::OpenAI`，并覆盖域名伪装与本地端点不误判。
