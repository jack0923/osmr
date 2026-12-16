## ADDED Requirements

### Requirement: 问答固定关闭思考模式

文档问答请求 SHALL NOT 主动启用模型思考；对提供显式思考开关的服务商 MUST 显式下发关闭参数，不得依赖模型默认策略；回答气泡 SHALL 仅呈现最终答复，不呈现思考过程。

#### Scenario: OpenAI 兼容服务商关闭思考

- **WHEN** 用户在已配置的 OpenAI 兼容服务商上发送文档问题
- **THEN** 请求携带关闭思考的参数（如 `reasoning_effort: "none"`），对话气泡只展示最终答复

#### Scenario: DeepSeek 官方端点使用原生字段关闭思考

- **WHEN** 所选服务商端点为 DeepSeek 官方端点且用户发送文档问题
- **THEN** 请求以原生 `thinking` 关闭字段（`{"type":"disabled"}`）关闭思考，而非仅依赖通用推理强度参数

#### Scenario: 思考内容不进入回答

- **WHEN** 模型返回中包含独立的思考或推理内容
- **THEN** 对话气泡只呈现最终正文，不展示思考过程
