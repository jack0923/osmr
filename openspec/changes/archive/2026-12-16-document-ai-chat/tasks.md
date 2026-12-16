# Tasks

## 1. 后端：问答命令与模型调用链

- [x] 1.1 在 `src-tauri/src/ai/service.rs` 抽出共享的「解析当前配置 → 已确认端点/协议 → 系统凭据密钥 → 安全网络客户端」辅助函数，供连接测试与问答复用，保持错误码映射与密钥不回显语义不变。验证：`cargo test -p osmr ai::` 通过，且既有连接测试 mock 用例仍全绿。
- [x] 1.2 在 `src-tauri/src/ai/service.rs` 新增问答对话函数：接收问题、上下文文本与历史消息，按 `genai` 三协议发起单次对话，返回助手文本与裁剪标记；实现 D6 上下文预算裁剪（保留开头结构、选中段及邻域优先）且不接收任何路径/工作区身份参数。验证：Rust 单测覆盖三协议请求形状、裁剪保序与裁剪标记、错误码映射与响应不含密钥。
- [x] 1.3 新增 `src-tauri/src/commands/ai_chat.rs`：暴露 `ai_chat_ask` 命令，校验配置/密钥/端点已就绪（未就绪分别返回 `AI_NOT_CONFIGURED` 等错误码），调用问答函数并返回助手文本与裁剪标记；在 `commands/mod.rs` 注册模块，并在 `src-tauri/src/lib.rs` 的 `generate_handler!` 加入该命令。验证：`cargo test -p osmr commands::ai_chat` 通过；`npm run verify:quick` 的 Rust 切片（fmt/clippy/test）通过。
- [x] 1.4 增加命令注册静态校验测试：断言 `generate_handler!` 包含 `ai_chat_ask`、命令面未新增通用文件/网络 API，且问答命令走白名单。验证：新增测试通过（不依赖仅测文件关联的 `tests/tauri-config.test.ts`）。

## 2. 前端：类型、API、就绪状态与会话 hook

- [x] 2.1 在 `src/types/ipc.ts` 新增问答消息与请求/响应 DTO（纯文本消息数组、上下文文本、助手文本、裁剪标记），在 `src/api/commands.ts` 增加 `aiChatAsk` 包装函数。验证：`npm run typecheck` 通过。
- [x] 2.2 新增 `src/features/chat/useAiReadiness.ts`：仅通过本地只读 IPC（`aiConfigGet` + `aiEndpointGet(true)`）判断服务商、模型、密钥与端点确认是否齐备，不调用 `aiCatalogRefresh`、不联网；文档切换与配置保存后可刷新。验证：新增测试断言就绪判定结果正确且未触发任何目录刷新/联网调用。
- [x] 2.3 新增 `src/features/chat/useDocumentChat.ts`：管理按文档身份隔离的消息列表与代数标记、进行中标志 `inFlight`、失败态与重试（仅重发失败提问）；发送时由文档内容与选区拼装原始上下文（不做前端裁剪）；切换文档或重置会话时丢弃旧代数的在途响应；不持久化到 localStorage。验证：新增 `tests/document-chat-hook.test.ts`，覆盖追加消息、进行中禁重复发送、重试仅重发、切文档清空、旧代请求返回被丢弃与上下文不含路径。

## 3. 前端：悬浮对话框与入口 UI

- [x] 3.1 新增 `AiChatDialog` 悬浮对话框组件：三段式结构（标题栏拖拽区、消息区、输入发送区）、`position: fixed` 定位、默认尺寸固定并随视口 clamp、Pointer Events 拖拽并按视口 clamp、默认停靠右下、显示/隐藏不进入文档布局流、输入区常驻外发提示、按裁剪标记显示「仅引用部分内容」、使用 `--role-*` token 与 lucide 图标、支持键盘与 ARIA、遵循减少动态效果。验证：新增 `tests/ai-chat-dialog.test.tsx`，覆盖拖拽边界、显示隐藏不改正文布局、键盘可达、外发提示与裁剪标注呈现及消息气泡按序呈现。
- [x] 3.2 在 `DocumentView.tsx` 标题区为 Markdown 只读态加入「问文档」按钮（YAML 与编辑模式不出现），点击时按 `useAiReadiness`：就绪则打开对话框，否则给出引导配置的简短提示且不发请求。验证：新增/扩展组件测试覆盖就绪与未就绪两条路径、YAML/编辑模式无入口及零请求断言。
- [x] 3.3 扩展 `ReadingMenuContent`：仅在 Markdown 只读态且模型配置就绪时显示「问 AI」条目（未就绪隐藏），点击后打开对话框并把选中段设为本轮重点上下文；无选区时不可用；YAML 只读态与编辑态保持原有条目，复制/全选语义与选区不被破坏。验证：扩展 `tests/reading-context-menu.test.tsx`，覆盖 Markdown/YAML 分支、未就绪隐藏、选中段传入与选区保持。
- [x] 3.4 将对话框位置状态提升到文档视图之上（App 层 context），会话消息状态绑定文档身份；切换文档保持位置、重置会话。验证：组件测试覆盖跨文档位置保持与会话清空。

## 4. 集成与质量门禁

- [ ] 4.1 端到端手动验证：配置模型并确认端点后，分别经按钮和右键拖选提问，确认外发提示、多轮追问、进行中禁用发送、失败可读与重试、超长裁剪标注、拖拽、切文档位置保持与在途回答丢弃；未配置时零请求；YAML 与编辑模式无入口。验证：`npm run tauri dev` 下按规格逐场景操作通过。
- [x] 4.2 运行质量门禁与规格校验。验证：`npm run verify:quick` 通过，且 `openspec validate document-ai-chat` 通过（不新增警告/错误）。
