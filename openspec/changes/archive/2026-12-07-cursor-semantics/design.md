# Design

## Context

动机见 proposal.md。

现状:`src/styles/app.css` 只有零散的显式光标规则——`pointer` 给了按钮、`summary` 展开项、可点击行等;`default` 只出现在禁用态。只读阅读容器(`.markdown-body`、`.yaml-view-body`、编辑模式的 `.preview-body`)没有任何光标规则,浏览器默认在可选中文本上显示文本光标,造成"可编辑"的误表达。编辑区是 CodeMirror 6(`.cm-editor`/`.cm-content`),可编辑内容按浏览器默认显示文本光标。界面框架文字当前默认可拖选,选区沿用浏览器默认的高饱和色;项目无剪贴板工具与显式复制入口,也未安装 Tauri 剪贴板插件。防漂移防线 `tests/visual-style.test.ts` 是对 app.css 的静态解析断言(`findBlock` 取块 + 正则),可以直接扩展。

关键约束:`cursor` 是继承属性,但 UA 样式表对 `a`、可编辑元素有自带规则,容器级声明会被覆盖,因此关键选择器必须显式声明,不能依赖继承或 UA 默认。

## Goals / Non-Goals

**Goals:**

- 光标语义按"可编辑 / 可点击 / 其他"三层收敛:文本光标只给可编辑控件,pointer 只给可点击元素,其余一律普通箭头
- 选择范围收敛:仅阅读内容与可编辑控件可拖选,界面框架文字不可拖选;有复制价值的内容提供显式复制入口
- 选区反色纳入主题语言:使用主色家族的低饱和柔和色调,跨主题保持一致
- 规则集中在 app.css 一处成段落地,并纳入防漂移测试,新增主题或组件时由测试强制保持

**Non-Goals:**

- 不改变链接打开、目录树点击等既有交互能力;阅读内容的拖选复制保持不变
- 本次仅为文档路径提供复制入口,错误提示、许可全文等其它复制对象不在本次范围
- 不引入 Tauri 剪贴板插件或新的运行时依赖
- 不引入自定义光标图形或新光标类型
- 不调整 CodeMirror 的编辑行为与焦点逻辑

## Decisions

### 1. 三层收敛:可编辑 → text,可点击 → pointer,其余 → default

以全局兜底 + 显式覆盖落地,而不是逐块打补丁:

- 全局兜底:`html { cursor: default }` 使所有未显式声明的元素一律普通箭头——文档标题、路径、模式徽标、状态文字等非交互文本不再出现浏览器默认的 I-beam;依赖继承生效,不遮蔽 `button`、链接等显式规则
- 只读阅读面:`.markdown-body`、`.yaml-view-body`(含 `.yaml-text`)与编辑模式的 `.preview-body` 统一 `cursor: default`;其中链接显式 `.markdown-body a { cursor: pointer }`,不依赖 UA 样式
- 可点击元素:`button` 与 `summary` 全局 pointer,`.tree-row`、`.font-picker-option` 等既有规则保留
- 可编辑控件:编辑区 `.cm-content` 显式 `cursor: text`;查找输入、字体搜索、设置输入等表单控件的文本光标由显式 `input` / `textarea` 规则保证(排除复选框与禁用态)
- CodeMirror 非可编辑部分(行号 gutter 等)回落 default,不展示文本光标
- 禁用态保持现状:`default`,不引入 `not-allowed`

备选:继续依赖浏览器默认(仅修只读区)→ 否,UA 规则随 WebView2 版本漂移,且无法用静态测试锁定。

### 2. 禁用态一律普通箭头,不用 not-allowed

禁用态已有不透明度与弱化配色作为非光标线索,`not-allowed` 是额外负向表达,与"克制内敛"的产品哲学不符;spec 已将其固化为禁止项。

### 3. 只读正文即使用箭头,即使文本可选中

光标表达"这里能否编辑",而非"这里能否选中"。文档默认只读、编辑需显式进入的模式语义下,正文上的 I-beam 是持续的错误暗示;选择与复制能力保留,不依赖光标提示被发现。

备选:保留 I-beam(多数阅读器惯例)→ 否,这正是本次要消除的误表达,且应用定位是审阅器而非编辑器。

### 4. 防漂移测试锁定光标值清单

在 `tests/visual-style.test.ts` 增加静态断言:

- app.css 中出现的光标值只允许 `default`、`pointer`、`text` 三类,出现其他值(如 `not-allowed`、`wait`)即失败
- `cursor: text` 只允许出现在可编辑控件相关块中,不得出现在 `:disabled` 块或阅读容器块
- 锚点断言:全局 `html` 兜底与只读阅读容器块声明 `default`、链接与 `summary` 块声明 `pointer`、编辑区块声明 `text`;选择范围同理(全局 `none`、内容区与控件 `text`);`::selection` 必须使用中性色角色 token 且不得引用主色、提示色或危险色,防止规则被静默删除

静态测试无法验证实际悬停与拖选表现,由 dev 模式人工核验补位(见 tasks)。

### 5. 选择范围分层:全局禁止 + 内容区与控件显式恢复

`html { user-select: none }` 全局禁止拖选;`.markdown-body`、`.yaml-view-body`、`.yaml-text`、`.preview-body`、`.editor-pane .cm-content` 与 `input`/`textarea` 显式 `user-select: text`。与光标规则同一分层策略:兜底禁止、显式放行;可编辑控件保留选择是编辑与查找的基本能力。

备选:逐块声明 `user-select: none` → 否,新增界面组件时必然遗漏。

### 6. 选区反色使用主题中性色反相

`::selection` 使用 `background: var(--role-text-soft)` 与 `color: var(--role-canvas)`。理由:主色(绿)与提示色(琥珀)分别承载操作与状态语义,用于选区会与既有语义混同;中性墨色反相是低调、舒适且跨主题自然的"反色"表达,并与琥珀色的查找高亮形成清晰区分。底色采用次级文字色而非最深文字色,避免大量选区时墨块过重。

备选:主色 `soft`(初版,用户反馈过于绿,已否);提示色角色(用户反馈换其它色,已否);danger 角色(否,错误语义);新增 `--role-selection-*` 专用 token → 当前无独立语义需求,暂不引入。

### 7. 文档路径点击复制:Clipboard API 优先,兼容回退

`src/lib/clipboard.ts` 封装 `copyText`:优先 `navigator.clipboard.writeText`(WebView2 中 `tauri.localhost` 属可信上下文,点击手势可写);失败或不可用时回退到临时 `textarea` + `document.execCommand("copy")`;仍失败返回 false,由调用方给出"复制失败"提示。文档路径由 `<p>` 改为原生 `<button>`:复制其显示文本(相对路径),`title` 仍显示绝对路径;反馈复用既有轻量徽标样式,约 2 秒自动消失。不引入 `tauri-plugin-clipboard-manager`:它带来 Rust 依赖与能力配置成本,而 Clipboard API 已覆盖目标平台。

备选:纯 Tauri 插件 → 否,依赖与配置成本不匹配;纯 `execCommand` → 否,已弃用且选区副作用大,仅作回退。

## Risks / Trade-offs

- [只读正文用箭头后,用户可能误以为文本不可选中] → 选择复制能力实际不变;产品定位为审阅器,该取舍已由 spec 固化;若持续收到反馈,另开 change 修订,不在本 change 内回退
- [WebView2 升级可能改变 UA 对可编辑元素 / 链接的默认光标] → 关键选择器全部显式声明,不依赖 UA
- [CodeMirror 自带主题样式可能带来未预期光标规则] → 漂移测试覆盖 `.cm-` 相关选择器,dev 模式人工核验编辑区与 gutter 的实际光标
- [静态 CSS 测试有盲区(动态样式、组件内联样式)] → 本项目光标样式全部走 app.css,组件层不写内联 cursor;如未来需内联,漂移测试需同步升级
- [Clipboard API 在部分 WebView2 环境被禁用或拒绝] → `execCommand` 回退 + 失败提示;成功与失败两条路径均有测试覆盖
- [`user-select: none` 可能影响输入框内选择] → `input`/`textarea` 与 CodeMirror 内容显式恢复 `user-select: text`
- [`::selection` 对原生输入控件的渲染受平台限制] → 内容区为主保证对象;输入控件采用同一规则,但不作为验收重点
- [中性墨色反相在大量选区时视觉重量偏大] → 底色使用柔和的次级文字色而非最深文字色,文字换为纸面色;若反馈仍偏重,可下调到更浅的中性面或引入专用 token
- [点击路径复制的是显示文本(相对路径)而非绝对路径] → 与"点击内容复制内容"的直觉一致,`title` 保留绝对路径;若使用反馈表明需要绝对路径,再评估调整