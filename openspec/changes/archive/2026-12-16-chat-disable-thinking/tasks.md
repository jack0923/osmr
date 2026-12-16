# 任务清单：文档问答关闭思考模式

## 1. 实现

- [x] 1.1 在 `src-tauri/src/ai/service.rs` 的 `exec_chat` 中为连接测试与问答统一设置 `ReasoningEffort::Zero`。
- [x] 1.2 在 `service_target` 中识别 DeepSeek 官方端点并切换 `AdapterKind::DeepSeek`，其他 OpenAI 兼容端点保持 `AdapterKind::OpenAI`。
- [x] 1.3 更新并新增服务层单元测试：OpenAI 兼容请求体含关闭思考参数、DeepSeek 端点适配器选择与域名判断边界。

## 2. 验证

- [x] 2.1 运行 `cargo fmt --check`、`cargo clippy --all-targets -- -D warnings` 与全部 `cargo test`。
- [x] 2.2 校验规格并通过 OpenSpec 归档同步主规格。
