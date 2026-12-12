# Design

## Context

现状（见 proposal.md 与相关规格）：

- Markdown 只读阅读由 `DocumentView` 用 `dangerouslySetInnerHTML` 注入 Rust 侧净化后的 HTML；正文容器 `.markdown-body` 是滚动容器，`DocumentView` 已有一套「首块锚点 + `scrollTop` 修正」的宽度切换保位机制（`widthAnchorRef`），可复用于译文回填。
- 后端命令面固定、前端无网络能力；`security-permissions` 规定出站访问仅限远程工作区与更新。工作区私有数据目前走 `workspace-data` 命名空间，但单命名空间有 64 KiB 序列化上限（`MAX_NAMESPACE_BYTES`），不适合放译文缓存。
- 已拉取参考实现（MaydayV/github-chinese，`chrome/src/`）核对翻译链路：
  - `features/markdown-translation.js`：以 **文本节点** 为翻译单元，`SKIP_PARENT_SELECTOR` 排除 `pre/code/kbd/samp/svg/math/.notranslate` 等，`BLOCK_SELECTOR`（p/li/blockquote/details/summary/td/th/figcaption/h1-h6）仅用于渐进分组；`collectReadmeTextTasks` 生成 `{node, rawText, trimmedText, normalizedText}`，译文通过 `task.node.data = rawText.replace(trimmedText, translated)` 原位写回。
  - `providers/cloud-translators.js`：OpenAI 兼容通道 payload 为 `{model, temperature: 0, messages:[system, user JSON {target_language:"简体中文", texts}]}`；Index-Translate 额外 `stream:false` 与 `chat_template_kwargs:{enable_thinking:false}`；响应先剥离 think/thought/reasoning 块，再按 JSON 数组解析（支持 ```json 围栏、`translations/data/results/texts` 包装字段与长度校验）。
  - `providers/dispatcher.js`：AI 通道每批 ≤8 条 / 3200 字符、并发 3；429 重试 2 次、502/503/504 重试 1 次；解析类错误递归二分批次；可疑条目单条重试；失败条目保留原文。
  - `core/storage-cache.js`：译文按 `${providerSignature}|${text}` 缓存，仓库级整体缓存上限 4 MiB、按 `updatedAt` 淘汰。
  - `core/constants.js` 的 system prompt 明确「保留 Markdown 语义、链接/URL/占位符/代码/变量名不变、返回等长 JSON 数组」。

## Goals / Non-Goals

**Goals:**

- 一键翻译、原文/译文随时切换、按块渐进回填且不打断阅读位置。
- 文本段级缓存，跨文档复用相同文本，跨启动、按工作区隔离。
- 代码、行内代码、链接地址与图片目标零改动；中文与技术文本不产生无效请求。
- 免费公共接口的失败被吸收为可读提示与可重试状态，不影响阅读。

**Non-Goals:**

- 不做目标语言选择、模型选择、翻译开关或任何设置项（设置面板只放说明）。
- 不做独立桥进程/托盘 exe；不引入 Tauri HTTP 插件或前端网络能力。
- 不做整篇 HTML 级翻译缓存、不做自动翻译/悬停翻译/选中翻译。
- 不在本期做多引擎抽象（引擎固定为 Index-Translate-35B，代码结构保持可演进）。

## Decisions

### D1 翻译单元 = 块内文本节点，块只用于分组与渐进回填

按参考实现平移：用 TreeWalker 遍历 `.markdown-body`，收集块级元素（`p/li/blockquote/details/summary/td/th/figcaption/h1-h6`）内的文本节点；每个节点去掉首尾空白后作为翻译单元，`normalizeText`（折叠空白）后作为去重与缓存键。回填时只替换文本节点的 `.data`，保留原始前后空白。

- 为什么不用「整块 innerHTML 送模型再回填」：模型输出 HTML 需要再净化、可能丢属性/链接/本地图片占位符；文本节点替换天然保留行内标记（`code`、`a`、`strong`、`img[data-local-image]`），且模型输出只作为纯文本写入 DOM，不构成 HTML 注入面。
- 代价：被行内元素切开的句子按片段翻译，跨标记的语境变弱（参考实现同样取舍）；对 OpenSpec 文档以整段文本节点为主的情况影响小。
- 跳过规则（文本层）：空、超过 2000 字符、无拉丁字母、基本为中文、纯数字/符号、URL/路径/命令/版本号等明显技术文本；跳过即保留原文、不请求、不缓存。
- 跳过规则（DOM 层）：`pre/code/kbd/samp/svg/math/script/style/textarea/button`、`[translate="no"]`、`.notranslate`、`[aria-hidden="true"]` 及其后代。代码块与行内代码因此逐字不变。

### D2 后端协议固定为 Index-Translate OpenAI 兼容通道

- 端点（构建期常量）：`https://index-translate.bilibili.com/v1/chat/completions`；`User-Agent: Index-Translate-Client/1.0`。
- 请求：`model: "Index-Translate-35B-A3B"`、`temperature: 0`、`stream: false`、`max_tokens: 4096`、`chat_template_kwargs: {enable_thinking: false}`；system prompt 采用参考实现文案的本土化版本（保留 Markdown 语义、链接/URL/占位符/变量名/代码/路径不变、不增删解释、返回等长 JSON 数组）；user 消息为 `{"target_language":"简体中文","texts":[...]}`。
- 响应：取 `choices[0].message.content`，剥离 `think/thought/reasoning` 块后解析 JSON；依次尝试裸解析、```json 围栏、首尾去围栏、截取首个 `[` 到末个 `]`；若为对象则接受 `translations/data/results/texts` 数组字段；长度必须与输入一致，条目逐条规范化为字符串。
- 超时 120 s（官方脚本口径）；错误统一映射为新错误码：`TRANSLATION_BLOCKED`（412/HTML 响应/非 JSON 的拦截页）与 `TRANSLATION_FAILED`（网络、超时、429 耗尽、结构非法等）。

### D3 批处理、并发与渐进回填由前端编排、后端单批执行

- 前端把待翻译单元按「所属块」聚组（每组最多 8 个块），组内文本按文档顺序；每次向 `translation_translate` 传入一组内的唯一文本；后端按 ≤8 条 / 3200 字符再做请求分批（组上限内通常 1 批，超长时自动拆批）。
- 组间并发 2：免费接口无 SLA，2 路可在延迟与礼貌之间折中（参考实现为 3 路；本项目并发更低）。
- 每组返回后立即回填并更新进度（已完成唯一文本数 / 总候选数；缓存命中在开始时就计入完成）；组间以 `await new Promise(requestAnimationFrame)` 让出绘制，避免连续同步写 DOM 造成卡顿。
- 取消采用「会话代次 + 文档身份守卫」：文档路径/内容哈希变化、进入编辑、切换原文、组件卸载都会使代次失效；迟到的响应直接丢弃。后端无法中止已在途的 HTTP 请求，但结果不会写入界面（缓存写入仍无害）。

### D4 质量判定、专名保留与降级重试

参考 `dispatcher.js` 的策略，在 Rust 侧实现：

- 可用译文：非空、不是 `[object Object]`、与原文不同；不满足则视为该条失败。
- 专名保留：模型原样返回且文本符合「短标签/缩写/版本号」启发式时，记为 `preserved`（无需翻译），缓存该状态避免重复请求；不满足启发式的原样返回按失败处理。
- 可疑条目：同一批内某条不可用且批大小 >1 时，对该条单独重试一次。
- 解析/结构错误（HTTP 成功但内容不可用）：递归二分批次定位坏条目，兄弟批次不受连坐。
- 传输错误：429 按 `Retry-After`（无则退避）最多重试 2 次；502/503/504/连接重置重试 1 次；412/HTML 拦截不重试，直接报 `TRANSLATION_BLOCKED`；其余直接报 `TRANSLATION_FAILED`。
- 前端收到命令级错误即停止剩余分组，避免对不可用服务连续施压；已回填译文不回滚，提示后可再次点击「译文」续译未完成部分（先走缓存查询）。

### D5 译文缓存：按工作区一份版本化 JSON，上限 4 MiB / 4096 条

- 位置：应用数据目录 `osmr/workspaces/<workspace-key>/translations.json`（与 `data.json` 同目录、同身份键派生、同一把存储互斥锁与原子写管线）。
- 形状：`{version, entries: {<hash>: {kind: "translated"|"preserved", text?, updatedAt}}}`；读取时版本不符或解析失败一律视为空。
- 键：`sha256("v1|<目标语言>|<模型>|<PROMPT_VERSION>|<normalizeText(text)>")`，十六进制。`PROMPT_VERSION` 为代码常量，提示词或模型变化时递增即可整体失效。
- 上限：4 MiB 序列化字节、4096 条；写入后按 `updatedAt` 升序淘汰直至满足上限；单条序列化后超过上限则跳过写入（本次译文照常返回与显示）。淘汰与拒写静默。
- 查询与写入命令：`translation_lookup`（批量返回命中项，纯本地）与 `translation_translate`（翻译后把可用/保留结果写入缓存）。缓存键在后端计算，前端不上传哈希，也不指定路径。
- 为什么不用 `workspace-data` 命名空间：64 KiB 上限 + 每次写整个容器，无法承载数 MiB 的跨文档译文；独立文件可按同一原子写机制演进，且随工作区移除级联删除。
- 淘汰口径为「最近写入」而非「最近读取」：查询不产生写放大；重复阅读不会续期，但缓存内容正确，仅可能提前重译，属于可接受的取舍。

### D6 前端编排与阅读位置保持

- 新增 `src/features/translation/`：
  - `tasks.ts`：纯函数——`collectTasks(container)`（TreeWalker + 跳过规则）、`normalizeText`、`shouldSkipText`、`isLikelyTechnicalText`（参考实现启发式的精简子集）、`groupTasksByBlock`、`buildBatches`。
  - `useDocumentTranslation.ts`：编排状态机 `idle → translating → done/partial/error`，持有 `sessionRef`（代次、原文 Map<Text,string>、已得译文 Map<normalizedText,string|preserved>、进度）；按 D3 流程执行；对 DOM 的写入集中在小函数 `applyTranslations(tasks, values)` 与 `restoreOriginals()`。
  - 文档身份守卫：`doc.path + doc.hash`；`mode !== "readonly"`、`doc.kind !== "markdown"` 时完全停用。
- 阅读位置保持：每次批量写入前记录「首个底边低于滚动容器顶边的直接子块」及其相对偏移，写入后按偏移差修正 `scrollTop`（与 `widthAnchorRef` 同一算法）；切换原文/译文同样处理。所有写入在一次同步任务内完成，避免中间布局被绘制。
- 原文恢复：会话内保存每个文本节点的原始 `data`；切回原文按节点恢复。节点已脱离文档（文档重渲染）时按 `normalizedText` 重新采集并丢弃旧会话。
- 界面不因每条译文触发 React 重渲染：文本写入为命令式 DOM 操作，React 只持有聚合状态（视图、进度、错误）。

### D7 标题区控件与状态

- 仅 `mode === "readonly" && doc.kind === "markdown"` 时，在 `.document-actions` 中、宽度控件之后渲染：
  - 未开始：`翻译` 按钮（`title` 提示「哔哩哔哩 Index-Translate（内容将发送至第三方）」）。
  - 已开始：`[原文 | 译文]` 原生按钮组（`aria-pressed`），译文为当前视图；进行中在旁边显示 `翻译中 n/m`（`role="status"`）。
- 交互约定：点击「原文」立即恢复原文并停止后续分组；点击「译文」恢复已得译文，如仍有未完成单元则续译。无可翻译内容时轻提示「没有需要翻译的内容」，不进入译文视图。
- 错误用既有 `notify` 轻提示呈现，文案直述原因；不弹模态框，不打断阅读。

### D8 设置面板新增「翻译」分组

- `SettingsDialog` 的 tab 顺序固定为：外观、翻译、更新、关于；`activeTab` 类型扩展 `"translation"`。
- 翻译分组仅两段说明文字，无任何控件：
  - 「正文翻译使用哔哩哔哩 Index-Translate 35B（免费公共接口）。」
  - 「点击阅读区「翻译」后，当前文档正文才会发送至哔哩哔哩服务器；译文缓存在本机，不重复发送。」
- 底栏「恢复默认」仍只属于外观分组（现有条件已如此）；不新增设置项、不新增存储键。

### D9 安全边界与命令落位

- 新增命令：`translation_lookup`、`translation_translate`，加入 `lib.rs` 白名单；未打开工作区返回 `NO_WORKSPACE`。
- HTTP 全部在 Rust（`reqwest`，rustls-tls，避免 Windows 交叉构建的原生 TLS 依赖）；不启用 `tauri-plugin-http`，不新增 capability 权限；CSP 不变。
- 请求体只含目标语言、模型参数与文本段；不含路径、工作区 key、连接信息。模型返回只以文本节点值写入，不进入 `innerHTML`。
- 依赖新增：`reqwest`（`default-features = false`，`json` + `rustls-tls`）。

### D10 后端模块布局

- `src-tauri/src/translation/mod.rs`：常量（端点、模型、UA、PROMPT_VERSION、批限）、system prompt、payload 构造、响应解析（纯函数，单测重点）。
- `src-tauri/src/translation/service.rs`：HTTP 客户端、单批翻译、重试/二分/单条重试，输出 `Vec<TranslatedItem { kind, text }>`。
- `src-tauri/src/commands/translation.rs`：两个命令；从 `AppState` 取当前工作区身份键；调用 `PersistenceStore` 的缓存方法。
- `src-tauri/src/persistence.rs`：新增 `translation_cache_get_many` / `translation_cache_put_many`，以及 `remove` / `remove_entries_for_connection` 级联删除 `translations.json`。
- `src-tauri/src/error.rs`：新增 `TranslationFailed`、`TranslationBlocked`。

## Risks / Trade-offs

- [免费公共 API 无 SLA、可能被 WAF 412 拦截] → 直连使用官方脚本同款 UA；拦截映射为 `TRANSLATION_BLOCKED` 与可读提示；不引入桥进程。若实测直连被系统性拦截，后续另立 change 评估后端内嵌 loopback 转发。
- [文本节点碎片化降低跨链接/粗体句子的译文连贯性] → 与参考实现一致的结构优先取舍；代码与链接完整保留，整段文本节点仍占多数。
- [35B MoE 首包延迟高] → 小批量 + 2 路并发 + 缓存命中即时显示 + 渐进回填；进度可见。
- [超过 2000 字符的段落不翻译] → 保留原文，不产生截断或错误；后续如需可提高上限并同步 `max_tokens`。
- [回填导致块内行高变化，锚点只能保证块首位置] → 与宽度切换同一已知限制；人工验证视觉连续性。
- [每批写整个缓存文件（最大 4 MiB）] → 批次数有限（一组一次），原子写毫秒级；若未来缓存增长导致写入放大，可改为按工作区分片或延迟合并写。
- [专名/技术文本启发式可能误判] → 宁可少译（保留英文）也不破坏术语；跳过内容不写缓存，规则可迭代且不改变协议。
- [外部编辑文档后旧缓存仍存在] → 按文本哈希复用，未变段落直接命中，改动段落自然重译；缓存由容量上限收敛。
- [测试环境无外网] → 协议构造/解析、缓存、重试策略全部用假传输层单测覆盖；真实端点仅在 dev 实例人工验证，验证结果如实记录。

## Migration Plan

- 无数据迁移：`translations.json` 不存在即按空缓存处理；首次翻译自动创建。旧版本应用不认识该文件，忽略即可；`PROMPT_VERSION` 支持后续整体失效。
- 回滚：移除翻译入口、命令与模块后，应用其余功能不依赖该缓存文件；残留文件随工作区移除级联清理，不影响旧版本运行。
- 发布前运行 `npm run verify`；若仅开发验证，按 `verify:quick` 门禁执行。