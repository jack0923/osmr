# 文档问答改为与原文互斥的原位阅读

## Why

当前「问文档」以悬浮可拖拽对话框呈现：面板固定 380×480，使用 11–13px 的界面小字号，与正文 17px 的阅读排版割裂；浮层压在正文之上，长回答在小框里滚动，阅读体验与「阅读舒适优先」的产品底线冲突。需要废弃浮层风格，让问答与原文在同一张阅读纸面上互斥呈现、字号排版一致。

## What Changes

- **BREAKING** 废弃悬浮可拖拽对话框：移除浮层定位、拖动与右下角停靠行为；问答不再覆盖正文。
- 问答改为与原文互斥的原位视图：同一时刻只显示原文或问答，问答占用与原文相同的阅读纸面与正文排版（字体、字号、行高、颜色、行宽、页边距、标题主线），不出现第二套小字号界面字体。
- 阅读纸面上方靠左以低强调胶囊式 tab 提供「原文 / AI提问」切换：与纸面左缘对齐、上下留白均等、保持易点击高度，默认透明弱化，选中项仅用略深于底色的中性底提示、不使用主题强调色，不抢占正文视觉，取代标题区的「问文档」按钮与切换控件。
- 助手回答经与文档相同的 Markdown 渲染管线（pulldown-cmark + ammonia 白名单）转为安全 HTML，在 `.markdown-body` 排版内呈现；代码块、列表、标题、加粗与原文外观一致。
- 视图切换即时完成、无闪烁、无布局位移、无滚动跳变；切回原文时保留原文此前的阅读位置。
- 删除不再需要的悬浮位置机制（`chatPosition` 与 `ChatDialogContext`）。
- 保持不变：显式触发与就绪判定、右键选中段提问、多轮上下文、进行中禁重复发送、按文档隔离会话、切换文档丢弃在途回答、请求不含本地身份、固定关闭思考、外发提示、网络只经后端。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `document-ai-chat`: 把「悬浮对话框可拖拽且不干扰阅读」改为「与原文互斥的原位阅读视图」；新增纸面上方胶囊式视图切换（「原文 / AI提问」）、与正文一致的排版、助手回答的 Markdown 渲染，以及切换无跳变与阅读位置保持；对话消息呈现方式随之调整。

## Impact

- 代码：`src/components/AiChatDialog.tsx`（重写为原位问答视图，去掉 fixed 定位与拖拽）、`src/features/chat/chatPosition.ts` 与 `ChatDialogContext.tsx`（移除）、`src/components/DocumentView.tsx`（问答视图与原文互斥挂载、标题区切换、阅读位置保持）、`src/styles/app.css`（移除 `.ai-chat-*` 浮层样式，问答正文复用 `.markdown-body` 排版）、`src/api/commands.ts` 与 Rust 后端 `markdown.rs`（为 `render_markdown` 增加内联文本渲染模式，复用同一安全净化管线、不解析本地图片）。
- 规格：`openspec/specs/document-ai-chat/spec.md` 增量；`visual-style` 约束继续适用，不新增第二套阅读视觉语言。
- 测试：更新 `ai-chat-dialog.test.tsx`、`ai-chat-document-view.test.tsx`、`ai-chat-registration.test.ts`、`document-chat-hook.test.ts`、`visual-style.test.ts`，并覆盖回答 Markdown 渲染与净化。
- 行为：浮层交互消失，问答与原文在标题切换、共享纸面；助手回答中的代码块/列表/标题按正文样式呈现。
- 约束：不新增第三方依赖，Markdown 复用既有 ammonia 白名单与 CSP，联网仍只由后端发起，请求体不含路径/工作区身份。
