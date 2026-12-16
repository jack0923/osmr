# 任务清单：文档问答改为与原文互斥的原位阅读

## 1. 后端：助手回答的内联安全渲染

- [x] 1.1 在 `src-tauri/src/markdown.rs` 抽出 `render_inline(source)`，复用 `render_with_image_placeholders`，图片占位回调恒为 `None`（仅保留 alt、不加载本地或远程图片），链接仍按 `is_http_url` 决定 `href`。
- [x] 1.2 在 `src-tauri/src/commands/render.rs` 新增 `render_markdown_inline(content: String) -> RenderResponse`，只接收纯文本、不触碰文件系统，注册进 `src-tauri/src/lib.rs` 的固定命令白名单。
- [x] 1.3 新增 Rust 单测：内联渲染保留代码块/标题/列表结构，脚本与远程图片被净化，命令签名不含路径参数。

## 2. 前端：渲染命令与缓存

- [x] 2.1 在 `src/types/ipc.ts` 与 `src/api/commands.ts` 增加 `renderMarkdownInline(content)` 包装，复用 `RenderResponse`。
- [x] 2.2 为助手消息按内容缓存渲染后的 HTML（文档会话切换时一并清空），渲染失败回退纯文本。

## 3. 前端：问答视图改造

- [x] 3.1 把 `src/components/AiChatDialog.tsx` 重写为无 `position: fixed`、无标题栏拖拽的原位问答视图：用户问题按纯文本换行呈现，助手回答以净化 HTML 注入 `.markdown-body` 内块，保留进行中、重试、裁剪标注、选中段重点与外发提示。
- [x] 3.2 问答视图的 http(s) 链接点击统一走 `DocumentView` 的受控 `onOpenExternal`，不导航 WebView。
- [x] 3.3 删除 `src/features/chat/chatPosition.ts` 与 `src/features/chat/ChatDialogContext.tsx`，移除 `src/main.tsx` 的 `ChatDialogProvider`。

## 4. 前端：互斥挂载、标题切换与位置保持

- [x] 4.1 在 `DocumentView` 增加 `chatView: "original" | "chat"` 状态：Markdown 只读态在原文与问答视图间二选一渲染，共用同一 `.document-view > .markdown-body` 纸面容器；右键「问 AI」直接进入问答视图。
- [x] 4.2 标题区在「问文档」进入后切换为与 `TranslationControl` 同款的「原文 / 问答」分段控件（`aria-pressed`），离开 Markdown 只读态时回到原文并清空视图状态。
- [x] 4.3 切换视图前记录原文 `scrollTop` 与首块锚点，切回时在同帧以锚点修正恢复滚动位置，保证无布局位移、无闪烁、无整页重载。

## 5. 样式

- [x] 5.1 在 `src/styles/app.css` 移除 `.ai-chat-*` 的浮层定位、拖拽与小字号/字体/颜色定义；问答正文继承 `--font-reading` 与正文 17px/1.8、正文色语义，行宽与页边距随 `--reading-width` 与纸面一致。
- [x] 5.2 新增/复用「原文 / 问答」分段控件样式（对齐 `translation-control`），确保主题切换与现有视觉角色一致。

## 6. 测试与验证

- [x] 6.1 更新 `tests/ai-chat-dialog.test.tsx`：断言问答视图无 `position: fixed`/拖拽、助手回答按正文排版渲染、外链受控。
- [x] 6.2 更新 `tests/ai-chat-document-view.test.tsx` 与 `ai-chat-registration.test.tsx`（如存在）：覆盖标题切换与两视图互斥、内联渲染命令注册且无路径参数、净化与代码块渲染。
- [x] 6.3 更新 `tests/document-chat-hook.test.ts` 与 `tests/visual-style.test.ts`（如需）：确认请求语义不变、样式不引入第二套阅读字号。
- [x] 6.4 运行 `npm run verify:quick`，按未提交 diff 通过前端与 Rust 切片；必要时用 `npm run tauri dev` 在桌面确认切换连续性与排版一致性。

## 7. 视图切换改为纸面上方胶囊式 tab

- [x] 7.1 在 `DocumentView` 引入 `.document-sheet` 纸面容器，把只读 Markdown 的原文与问答视图包入其中；原 `.document-view > .markdown-body` 纸面规则迁移为 `.document-sheet` 与 `.document-sheet > .markdown-body`，同步窄窗媒体查询与 `visual-style` 测试。
- [x] 7.2 移除标题区「问文档」按钮与「原文 / 问答」分段控件，改在纸面上方靠左渲染低强调胶囊式 tab（「原文 / AI提问」，`role="tablist"/"tab"` + `aria-selected`，高度 36px 保持易点击，与纸面左缘对齐并留出间隔、不融入纸面，上下留白均等，默认透明弱化，仅选中项用略深于底色的中性底（无主题色））；未就绪点击「AI提问」保持原文并提示；窄窗下略微收窄标签宽度与间距。
- [x] 7.3 更新 `document-view` 测试与 OpenSpec 增量规格/设计，覆盖书签选中态、切换互斥与未就绪提示。
