# 文档问答关闭思考模式

## Why

文档问答此前未向服务商下发思考/推理参数，模型默认开启思考时会增加等待时间、消耗输出额度，且在 2048 输出上限下可能只返回思考内容导致答复为空。问文档只需要最终答复，应固定关闭思考并明确写入规格。

## What Changes

- 文档问答请求统一显式关闭思考模式，不再依赖模型默认策略。
- DeepSeek 官方端点改用原生 `thinking: disabled` 字段关闭思考；其他 OpenAI 兼容服务商使用通用 `reasoning_effort: "none"`；Anthropic 协议按适配器的零推理语义处理。
- 连接测试与文档问答共用调用链，同步关闭思考，使连通性验证更快且不占用思考额度。
- 回答气泡仍只呈现最终正文，不呈现思考过程。

## Capabilities

### Modified Capabilities

- `document-ai-chat`: 新增「问答固定关闭思考模式」需求，约束问答请求的推理参数与回答呈现范围。

## Impact

- 代码：`src-tauri/src/ai/service.rs`（`exec_chat` 选项、`service_target` 的 DeepSeek 适配器选择及对应单元测试）。
- 行为：所有经由文档问答发往模型服务商的请求附带关闭思考的协议参数；不影响文档上下文组装、多轮历史、错误映射与前端界面。
- 已知限制：genai 0.7.7 的 Gemini 适配器对零推理强度不下发 `thinkingConfig`，对 Gemini 仅保证不主动启用思考。
