# Design

## Context

见 proposal.md 了解动机。当前实现要点：`DocumentView.tsx` 在 Markdown 只读态挂载 `AiChatDialog`（`position: fixed`、默认右下角、380×480、标题栏 Pointer Events 拖拽），位置经 `ChatDialogContext` 提升到应用根部以跨文档保持，`chatPosition.ts` 负责尺寸与视口收敛；样式为 11–13px 的独立界面字体体系。正文则是 `.markdown-body`：17px / 1.8 / `--font-reading`，渲染于带顶部主题主线的纸面卡片内，宽高由 `--reading-width` 决定。

既有可复用基础：

- 翻译能力提供「原文 / 译文」互斥视图的同款交互（`TranslationControl` + `useDocumentTranslation`），标题区切换、原位替换、阅读锚点修正均已落地，可作为问答视图切换的直接范式。
- 现场快照（`readingSession` / `captureSelectionOffsets` / `WidthAnchor`）已用于在视图或宽度变化时保持滚动与选区；问答切换可复用同一锚点手法。
- Markdown→HTML 由 Rust `markdown.rs` 统一处理（pulldown-cmark + ammonia 白名单，`render_with_image_placeholders`），`render_markdown` 命令要求文档路径位于工作区；助手回答是内存文本，没有工作区路径，需要一条只做解析+净化的内联入口。
- `useDocumentChat` 已封装消息、进行中、失败重试、按文档会话隔离与在途丢弃，本次不改其请求语义。
- 安全白名单（`security-permissions`）已包含「渲染」与「文档问答」，内联渲染复用渲染命令族，不引入新的网络或文件能力。

## Goals / Non-Goals

**Goals:**

- 问答与原文在同一张阅读纸面内互斥呈现，共享字体、字号、行高、颜色语义、行宽与页边距。
- 标题区提供与「原文 / 译文」一致的切换控件，进入问答后可回到原文。
- 助手回答经文档同款 Markdown 解析与安全净化后渲染，代码块等宽、列表/标题/加粗与正文一致。
- 切换视图即时、无闪烁、无布局位移，切回原文保持原阅读位置。
- 删除浮层定位、拖拽与会话内位置状态，避免两套阅读视觉语言并存。

**Non-Goals:**

- 不改模型配置、密钥、端点确认与后端问答请求链路；不改思考关闭策略、上下文裁剪与身份脱敏。
- 不做流式输出，不改变多轮会话隔离与在途丢弃语义。
- 不新增流式、图片问答或回答内交互（除受控外链与重试）。
- 不为问答视图新增独立字号设置；字号随正文字体设置同步。
- 不引入第三方依赖。

## Decisions

### D1：以互斥视图替换浮层，固定于原纸面容器

`DocumentView` 的只读 Markdown 分支不再“正文 + 浮层”，而是同一位置二选一：原文 `article.markdown-body` 或问答视图 `article.markdown-body`（挂载问答内容）。两者放在 `.document-sheet` 纸面容器内，共用 `.document-sheet > .markdown-body` 的纸面样式（顶部主题主线、内边距、`--reading-width`、阴影），因此不需要第二套容器。切换用一个视图状态 `chatView: "original" | "chat"` 控制显示哪一支。

- 备选：保留浮层但放大并同步字号 —— 仍与正文割裂、遮挡内容，且无法复用纸面行宽，排除。
- 备选：并排分栏 —— 违反单活动文档、阅读纸面唯一视觉焦点的约束，排除。

### D2：纸面上方靠左低强调胶囊式视图 tab

阅读纸张容器 `.document-sheet` 为纵向布局，纸面上方一行靠左（与纸面左缘对齐）的低强调胶囊标签（`role="tablist"` + `role="tab"`，`aria-orientation="horizontal"`，`aria-selected` 标记当前视图）：左「原文」右「AI提问」，高度约 36px 保持易点击，标签与上方内容及下方纸面均保持 16px 间隔（上下留白均等），不切割纸面顶部主色线；未选中标签为透明底、弱化文字，无边框无阴影；选中标签仅用略深于底色的中性底（`--role-surface-muted`）与正文色区分，不使用主题强调色，避免抢占正文视觉；标签字体继承用户选择的界面字体栈（`inherit`，随外观设置变化），不得写死 `--font-ui-safe` 等固定字体。默认选中「原文」；点击「AI提问」先做就绪判定，就绪则切到问答视图，未就绪给提示并保持原文。右键「问 AI」直接进入问答视图并带入选中段重点。退出编辑或切到 YAML 时隐藏书签并回到原文。

- 备选：标题区常驻切换 —— 会占用标题操作区并与阅读宽度、翻译控件争注意力，且不像书签式强绑定纸面，排除。
- 备选：仅用 Esc 返回 —— 不可发现、无可见状态，违背可发现性与无障碍，排除。

### D3：切换保持阅读位置且无跳变

视图切换前记录原文 `.markdown-body` 的 `scrollTop`（以及首块锚点），切回原文时在同一布局效应中恢复，采用与翻译/宽度切换一致的锚点修正：布局完成后按首块相对容器顶边的偏移差修正滚动，避免图片异步加载引起的位移。原文分支常驻 DOM、仅切换可见性，避免卸载导致的加载抖动；问答视图在需要时挂载。切换不做整页重载、不加过渡动画，保证视觉连续无跳变。

- 备选：卸载原文后重建 —— 图片重新解析、滚动回顶，破坏位置与连续性，排除。
- 备选：CSS 过渡淡入淡出 —— 引入时长与闪烁风险，与「动效克制」和即时切换冲突，排除。

### D4：问答正文复用 `.markdown-body` 排版，不建小字号体系

删除 `.ai-chat-*` 中定义字号/字体/颜色的规则（保留必要的交互态结构，如输入区、进行中、重试、选中段提示，但其文字样式改为继承正文排版）。问答视图中的用户问题与助手回答分别以块呈现，文字使用 `--font-reading`、正文 17px/1.8、正文色语义；用户问题可用轻量边框或缩进区分角色，但不得引入独立小字号。选中段重点、裁剪标注、外发提示沿用正文可辨的字号，状态信息保持克制。设计约束以 `visual-style` 的「长阅读排版不可漂移」为准绳。

### D5：助手回答经内联安全渲染命令输出 HTML

在 Rust `markdown.rs` 抽出一个 `render_inline`：复用 `render_with_image_placeholders`，图片占位回调恒为 `None`（回答中的图片只保留 alt 文本，不加载远程或本地资源），链接仍由 `is_http_url` 决定是否保留 `href`。在 `render.rs` 增加 `render_markdown_inline(content)` 命令，仅接收纯文本、返回净化后的 `html`，注册进既有白名单（`security-permissions` 的「渲染」范围）。前端 `commands.ts` 增加包装函数；`AiChatDialog` 对助手 `content` 按需调用并以 `dangerouslySetInnerHTML` 注入 `.markdown-body` 内的块，链接点击复用 `DocumentView` 的受控 `onOpenExternal`（`http(s)` 才放行）。用户问题按纯文本换行呈现，不解析 Markdown，避免误导。

- 备选：前端引入 Markdown 解析器 —— 新增依赖且净化逻辑与后端分裂，违反 CSP 与单一净化管线，排除。
- 备选：把回答伪装成临时文档走 `render_markdown(path, content)` —— 需编造工作区内路径、触碰文件系统，破坏「前端不接触文件系统」边界，排除。

### D6：渲染结果缓存与在途一致性

助手回答的 HTML 在消息对象上按内容缓存（同一 `content` 只渲染一次），避免重复 IPC；渲染是纯函数、无网络与文件访问。切换文档清空会话时同时丢弃对应缓存。渲染失败（不应发生）时回退为纯文本呈现，不阻断对话。视图切换不取消已发出的请求；回答返回后写入会话，切回问答即可见，保持既有在途语义。

### D7：删除浮层状态与测试同步

移除 `chatPosition.ts`、`ChatDialogContext.tsx`，以及 `main.tsx` 的 `ChatDialogProvider`；`AiChatDialog.tsx` 重写为无拖拽、无固定定位的原位视图。测试随之更新：`ai-chat-dialog.test.tsx` 改为断言无 `position: fixed`/拖拽、消息按正文排版渲染；`ai-chat-document-view.test.tsx` 覆盖标题切换与互斥；`ai-chat-registration.test.ts` 追加内联渲染命令注册与「不接收路径参数」断言；`document-chat-hook.test.ts` 保持请求语义不变；新增内联渲染的纯函数单测与净化断言。

## Risks / Trade-offs

- [助手回答含任意 HTML/Markdown 带来注入风险] → 复用 ammonia 白名单与受控外链，图片不加载；内联命令不接收路径、不读文件；测试覆盖脚本与远程图片被净化。
- [视图切换引起滚动跳变或闪烁] → 常驻原文 DOM + 锚点修正，切回在同帧恢复滚动；不加过渡；测试断言容器与滚动位置稳定。
- [回答 Markdown 解析与文档渲染口径漂移] → 共用 `render_with_image_placeholders` 与 `sanitize_html`，单测比较同类元素（代码块/标题）的净化输出一致性。
- [字号「完全一致」与输入控件的可用性冲突] → 输入/发送等控件沿用界面框架控件尺寸，正文与回答文字严格跟随正文排版；规格以「问题、回答与辅助文字」为约束对象，不把按钮控件纳入。
- [多次渲染造成 IPC 抖动] → 按内容缓存 HTML，渲染纯函数可去重。
- [删除 ChatDialogProvider 影响未迁移的测试] → 同步更新测试挂载与应用根部 Provider 树。

## Migration Plan

纯前端呈现改造 + Rust 新增只读命令，无数据迁移。实现顺序：后端内联渲染命令与单测 → 前端命令包装与缓存 → `AiChatDialog` 重写为原位视图并接入渲染 → `DocumentView` 互斥挂载与标题切换 → 删除浮层文件与 Provider、清理样式 → 更新规格与测试 → 运行 `npm run verify:quick`。回滚：恢复浮层组件与 Provider、移除内联命令即可，后端问答链路与配置不受影响。归档时把 delta 合入 `document-ai-chat` 主规格。

## Open Questions

无。回答中是否支持图片、是否流式输出、是否跨启动保存会话均延续既有 Non-Goals，不在本期范围。
