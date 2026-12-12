# Design

## Context

现状（见 `proposal.md` 与相关规格）：

- 只读 Markdown 纸面 `.document-view > .markdown-body` 与 YAML 纸面 `.document-view > .yaml-view-body` 共用 `width: min(820px, calc(100% - 56px))`；窗口 ≤ 980px 时统一收缩为 `calc(100% - 36px)`。纸面自身是滚动容器。
- 文档标题区 `.document-header` 左侧是标题与可复制路径，右侧 `.document-actions` 承载模式徽标、未保存/已保存徽标与编辑/保存按钮。
- 应用级偏好已有 localStorage 版本化存取先例（`osmr.appearance.v1`，读取失败/结构非法时回退并提示）；工作区级的阅读现场则走 `workspace-data` 命名空间。宽度是应用级界面偏好，不属于工作区内容。
- `tests/visual-style.test.ts` 直接断言 `.document-view > .markdown-body` 的 `min(...px)` 宽度规则；`DocumentView` 已有大量只读/编辑/YAML 行为测试。

## Goals / Non-Goals

**Goals:**

- Markdown 只读阅读在标题区获得三档宽度快捷切换，选中态清晰、切换即时、无宽度过渡动画。
- 宽度偏好应用级持久化，损坏/不可用时静默回退「舒适」。
- YAML 只读纸面固定全宽并保留纸面边距。
- 切换宽度时保持阅读锚点，避免视口顶部内容跳走；窄窗下三档都安全收缩。

**Non-Goals:**

- 不做按工作区记忆、不做设置面板内的宽度项、不做自定义像素宽度或键盘快捷键。
- 不改变编辑预览、YAML 的宽度交互入口，不改变阅读现场快照的形状与后端存储。
- 不改变文档标题区之外的整体布局。

## Decisions

### D1 宽度状态由应用根级 provider 持有，`DocumentView` 通过 context 消费

新增 `ReadingWidthProvider`（`src/features/settings/useReadingWidth.tsx`），在 `main.tsx` 中与 `AppearanceProvider` 并列包裹 `App`。Provider 挂载时读取一次并校验，暴露 `{ width, setWidth }`；`setWidth` 更新内存状态并尝试保存。这样关闭文档、切换工作区导致 `DocumentView` 卸载重挂时，同一应用会话内仍保持最近选择；保存失败也不会在重开文档后退回默认。

- 备选：状态放在 `DocumentView` 内部 —— 代码更少，但组件重挂载后无法保证「当前会话内持续生效」，也偏离应用级偏好的既有 provider 模式。
- 备选：提升到 `App` 并以 props 下传 —— 增加 prop 面；context 更适合跨层级共享的单一偏好。
- 纯函数（类型、存储键、解析/校验/读写）放 `src/features/settings/readingWidth.ts`，React provider/hook 放 `src/features/settings/useReadingWidth.tsx`，与 `appearance.ts` / `useAppearance.tsx` 的分层一致。

### D2 标题区使用原生按钮组，`aria-pressed` 表达当前档位

在 `.document-actions` 最前、模式徽标之前放入「阅读宽度」分组，仅在 `mode === "readonly" && doc.kind === "markdown"` 时渲染：

```
[舒适 | 较宽 | 全宽]   [只读]   [编辑]
```

- 使用原生 `<button type="button">`，容器 `role="group"` 且 `aria-label="阅读宽度"`，当前档位 `aria-pressed="true"`。
- 不做 roving tabindex（这不是 tablist）；三个按钮保持原生 Tab/空格/回车语义，焦点停留在被点击的按钮上。
- 不显示禁用态占位：YAML 与编辑模式直接不渲染该分组，避免死控件。
- 备选：Radix ToggleGroup / 自绘 radio —— 引入额外语义与键盘约定，现有基线已足够。

### D3 CSS 以 `data-reading-width` + CSS 变量集中表达三档宽度

`DocumentView` 根节点始终带 `data-reading-width="comfortable|wide|full"`，`.document-view` 上定义：

```css
--reading-width: min(820px, calc(100% - 56px));   /* 舒适，保持现有行宽 */
/* [data-reading-width="wide"]  : min(1120px, calc(100% - 56px)) */
/* [data-reading-width="full"]  : calc(100% - 56px) */
```

- `.document-view > .markdown-body { width: var(--reading-width); }`。
- YAML 纸面不再读取该变量，固定 `width: calc(100% - 56px)`。
- `@media (max-width: 980px)` 中同时覆盖 `.document-view` 与 `.document-view[data-reading-width]`，把变量设为 `calc(100% - 36px)`，并用同优先级选择器把 YAML 设为 `calc(100% - 36px)`；选择器显式带 `[data-reading-width]` 以压过三档规则的具体度，保证窄窗下三档一致收缩。
- 不加 `transition: width`：宽度切换是用户显式重排，动画会造成文字回流抖动；瞬时切换符合「动效克制」。
- 备选：为三档各写一条完整 `width` 规则 —— 重复且容易在媒体查询处产生具体度冲突；备选：只改内层正文 `max-width` —— 纸面大小不变，不符合三档宽度语义。

### D4 切换宽度保持阅读锚点

在点击切换的同一事件内、状态更新之前捕获锚点：

1. 取只读纸面滚动容器，找到第一个「底边低于容器顶边」的直接子元素；
2. 记录该元素顶边相对容器顶边的偏移；
3. 状态更新后由 `useLayoutEffect` 重新测量同一元素；若其相对偏移改变，则按差值调整 `container.scrollTop`，在绘制前完成。

标题区按钮位于滚动容器外，切换不移动焦点；宽度变化不改变注入的 HTML，React 不会替换正文 DOM，因此元素身份可用于二次测量。文档顶部时偏移为纸面内边距，差值通常为 0，不会产生额外位移。空文档找不到锚点时不做处理。滚动位置变化会触发现有的防抖现场上报，无需额外写入。

- 备选：依赖 CSS `overflow-anchor` —— 各 WebView 引擎支持不一致；备选：按滚动比例恢复 —— 段落高度变化后不精确，容易跳到无关内容。

### D5 偏好存储形状与降级

- 键：`osmr.reading-width.v1`；值：`{ "version": 1, "width": "comfortable" | "wide" | "full" }`。
- 读取：JSON 解析失败、版本不符、`width` 不在枚举内、存储抛错 → 返回「舒适」，不显示提示（宽度是低风险界面偏好，不值得为损坏值打断阅读）。
- 写入失败 → 返回失败但当前会话状态照常生效；不弹提示。
- 备选：裸字符串 —— 无法平滑演进；备选：`workspace-data` 命名空间 —— 语义是工作区私有数据，宽度不属于工作区。

### D6 YAML 固定全宽

`.document-view > .yaml-view-body` 改为 `width: calc(100% - 56px)`，≤980px 时 `calc(100% - 36px)`；不读取 `--reading-width`，不渲染宽度控件。`white-space: pre` 与纸面内部横向滚动保持不变，全宽只减少长行的横向滚动距离，不改变行号与文本的一一对应。

## Risks / Trade-offs

- [锚点保持只保证首块相对位置，块内文字仍会随换行移动] → 这是重排的固有结果；至少不会跳到无关段落，需在 dev 实例人工确认视觉连续性。
- [「较宽」1120px 与「全宽」会让行长明显变长，降低长文可读性] → 默认仍是「舒适」，两档均为用户显式选择；规格保留默认行宽上限。
- [三档规则与窄窗媒体查询的具体度冲突] → 媒体查询选择器显式包含 `[data-reading-width]`，测试断言窄窗覆盖值。
- [localStorage 不可用或写入失败] → provider 保留内存态，当前应用会话可切换；重启回默认，不报错。
- [标题区在最小窗口下更拥挤] → 三个两字按钮约 120px；`≤760px` 时标题区已纵向堆叠，需在 dev 实例检查不溢出。
- [现有 `tests/visual-style.test.ts` 断言旧宽度规则] → 随实现更新为断言三档变量、YAML 全宽与窄窗覆盖。

## Migration Plan

无数据迁移：首次运行没有 `osmr.reading-width.v1` 即使用「舒适」，与现有宽度一致。既有外观与工作区数据不受影响。回滚时移除控件、hook 与宽度变量规则，纸面回到既有 820px 上限；已写入的宽度键可忽略，不影响旧版本运行。