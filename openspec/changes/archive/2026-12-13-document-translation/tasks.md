# Tasks

## 1. 后端翻译协议与请求

- [x] 1.1 新增 `src-tauri/src/translation/mod.rs`：定义构建期常量（端点 `https://index-translate.bilibili.com/v1/chat/completions`、模型 `Index-Translate-35B-A3B`、UA `Index-Translate-Client/1.0`、`PROMPT_VERSION`、批限 8 条 / 3200 字符、超时 120 s）、system prompt 与 `build_payload`/`build_cache_key`/`normalize_text` 纯函数。在 `Cargo.toml` 增加 `reqwest`（`default-features = false`、`json` + `rustls-tls`），在 `error.rs` 增加 `TranslationFailed`、`TranslationBlocked` 错误码。验证：`cargo test translation` 覆盖 payload 形状（`stream:false`、`temperature:0`、`enable_thinking:false`、目标语言、texts 数组）与缓存键对语言/模型/版本/文本的敏感性。

- [x] 1.2 在 `src-tauri/src/translation/protocol.rs` 实现响应解析：取 `choices[0].message.content`，剥离 `think/thought/reasoning` 块，支持裸 JSON、```json 围栏、去围栏与截取首尾数组，接受 `translations/data/results/texts` 包装字段，校验长度并逐条规范化。验证：单元测试覆盖上述每种形态、长度不匹配、空内容、`[object Object]` 与 think 包裹场景。

- [x] 1.3 新增 `src-tauri/src/translation/service.rs`：以可替换传输层（trait）封装 HTTP；实现 429 重试 2 次（尊重 `Retry-After`，上限 5 s）、502/503/504 与连接重置重试 1 次、解析类错误递归二分批次、可疑条目单条重试、可用性判定与专名保留启发式，输出逐条 `{kind: ok|preserved|failed, text?}`。验证：用假传输层单测重试次数、二分路径、单条重试、412/HTML 映射为 `TranslationBlocked`、网络错误映射为 `TranslationFailed`。

- [x] 1.4 新增 `src-tauri/src/commands/translation.rs`：实现 `translation_lookup(texts)` 与 `translation_translate(texts)`；从 `AppState` 取当前工作区身份键，未打开工作区返回 `NO_WORKSPACE`；翻译成功后把可用与保留结果写入缓存；在 `lib.rs` 注册两个命令。验证：`cargo test` 覆盖无工作区拒绝与命令实现函数在临时 store 上的命中/写回；`npm run verify:quick` 的 Rust 切片通过。

## 2. 译文缓存存储

- [x] 2.1 扩展 `src-tauri/src/persistence.rs`：新增 `translations.json` 版本化容器（`{version, entries: {hash: {kind, text?, updatedAt}}}`），实现批量读取与写入、原子写、按工作区互斥；上限 4096 条 / 4 MiB，超限按 `updatedAt` 升序淘汰，单条超限跳过写入；版本不符、损坏或不可读一律视为空。验证：新增单元测试覆盖往返、上限淘汰、单条拒写、损坏容错、跨重开持久，并确认不影响既有 `data.json` 行为。

- [x] 2.2 在 `PersistenceStore::remove` 与 `remove_entries_for_connection` 中级联删除 `translations.json`；同步更新既有移除测试。验证：单测断言移除工作区后缓存文件不存在、重新读取为空，且其他工作区缓存不受影响。

## 3. 前端翻译单元收集与 API

- [x] 3.1 新增 `src/features/translation/tasks.ts`：实现 `normalizeText`、`collectTasks(container)`（TreeWalker 收集块内文本节点，跳过 `pre/code/kbd/samp/svg/math/script/style/textarea/button`、`[translate="no"]`、`.notranslate`、`[aria-hidden="true"]`）、`shouldSkipText`（空、>2000 字符、无拉丁字母、基本中文、纯数字符号）、`isLikelyTechnicalText`（命令/路径/文件名/版本号/短标识符的精简启发式）、`groupTasksByBlock`（块上限 8）与 `buildBatches`（8 条 / 3200 字符）。验证：新增 `tests/translation-tasks.test.ts`，用 DOM fixture 断言跳过规则、顺序、去重与分组边界。

- [x] 3.2 在 `src/api/commands.ts` 与 `src/types/ipc.ts` 增加 `translationLookup`、`translationTranslate` 的类型化封装（命中项为译文或「无需翻译」标记），并定义翻译状态/进度类型。验证：`npx tsc --noEmit` 与 API 封装相关测试通过。

## 4. 翻译编排与视图集成

- [x] 4.1 新增 `src/features/translation/useDocumentTranslation.ts`：实现会话状态机（`idle/translating/done/partial/error`）、原文快照、缓存查询→即时回填→按块分组翻译→逐组回填、组间并发 2、代次取消（文档切换/进入编辑/切回原文/卸载）、失败停止与续译、无可译内容提示；文本写入只改 `Text.data`。验证：新增 `tests/translation-hook.test.tsx`，mock 命令断言缓存命中零请求、渐进回填顺序、失败保留原文、切回原文恢复、文档变化取消、续译只请求未完成项。

- [x] 4.2 实现回填与视图切换的阅读锚点：写入前记录首个可见直接子块相对滚动容器顶边的偏移，写入后用 `scrollTop` 差值修正；切换原文/译文同样处理。验证：在 `tests/translation-hook.test.tsx` 或 `tests/translation-view.test.tsx` 中桩 `getBoundingClientRect`，断言 `scrollTop` 被修正、文档顶部无额外位移。

- [x] 4.3 集成到 `src/components/DocumentView.tsx`：仅在 `mode === "readonly" && doc.kind === "markdown"` 挂接翻译；文档路径/哈希或模式变化时重置会话；为现有视图测试的 render helper 提供所需上下文。验证：新增 `tests/translation-view.test.tsx`，断言 YAML 与编辑模式无入口、只读 Markdown 有入口、切换文档后翻译状态重置；现有 DocumentView 测试全部通过。

## 5. 标题区控件与设置分组

- [x] 5.1 新增 `src/components/TranslationControl.tsx`：未开始时为「翻译」按钮；开始后为 `[原文 | 译文]` 原生按钮组（`aria-pressed`）与 `翻译中 n/m`（`role="status"`）；按钮 `title` 说明内容将发送至第三方；错误经 `notify` 轻提示；样式复用现有分段按钮语义 token。验证：新增组件测试断言四种状态（未开始/翻译中/完成/部分失败）、可访问状态与点击回调；`tests/visual-style.test.ts` 与 eslint 通过。

- [x] 5.2 在 `src/components/SettingsDialog.tsx` 增加「翻译」分组（顺序：外观、翻译、更新、关于），内容仅两段说明：引擎为哔哩哔哩 Index-Translate 35B（免费公共接口），点击翻译后正文才会发送至该服务、译文仅缓存在本机；不增加任何控件或存储键。验证：更新 `tests/settings.test.tsx`，断言导航四项与顺序、翻译分组文案、无输入控件、底栏「恢复默认」仍只在外观分组出现。

## 6. 集成验证

- [x] 6.1 运行 `npm run verify:quick`：前端切片（typecheck、测试、eslint）与 Rust 切片（fmt、clippy、cargo test）全部通过；失败项修复后重跑。

- [x] 6.2 用 `WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev` 启动 dev 实例，人工验证（网络可达时）：开翻译后逐段出现译文且阅读位置稳定；原文/译文切换不跳变；关闭重开文档命中缓存不再请求；编辑段落重新打开只译改动段；断网或拦截时保留原文并出现可读提示，恢复后可续译；远程工作区同样可用。若本机无法访问公网端点，如实记录未能验证的网络路径并保留单测证据；验证完毕结束 dev 进程。

## Workflow follow-up

- 实现完成并通过 `npm run verify:quick` 后，按项目流程归档 `document-translation`。
- 归档后确认新建的 `document-translation` 主规格，以及 `security-permissions`、`workspace-persistence`、`settings-panel` 的主规格已更新。