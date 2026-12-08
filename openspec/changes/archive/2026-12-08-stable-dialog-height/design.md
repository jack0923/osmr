# Design

## Context

动机见 proposal.md - Why。现状：所有弹窗共用 `.modal`（`app.css:1207`），宽 `min(460px, 100%)`，高度由内容自然撑起。工作区选择器已含多视图切换（列表 ↔ 连接表单 ↔ 指纹确认，`WorkspacePicker.tsx`），设置弹窗未来将多页化。项目已有自定义 `::-webkit-scrollbar` 样式（`app.css:1301`，占用布局空间的经典滚动条）。`visual-style.test.ts` 建立了 CSS 级防漂移守卫测试先例。

## Goals / Non-Goals

**Goals:**

- 提供一个共享的 CSS 机制，让多视图弹窗天然满足"切换视图高度不变"的全局规范。
- 用防漂移守卫测试把机制契约锁死，后续弹窗不接机制会被测试点名。
- 机制对现有单视图弹窗零影响。

**Non-Goals:**

- 不改动远程工作区选择器本身（属进行中 change `remote-workspace` 的领土，跨 change 协调见 Risks）。
- 不引入运行时高度测量（ResizeObserver 同步各视图高度）——CSS 定值已足够，测量方案反而引入首帧闪烁风险。
- 不处理弹窗出现/消失的过渡动效，不约束用户主动展开的内容（如设置弹窗里的许可全文 `details`）。

## Decisions

### D1：机制形态为 `.modal` 的修饰类，而非给 `.modal` 全局加死高度

新增修饰类 `.modal--stable`（语义：高度稳定不易位），用于需要内部滚动的应用级弹窗：多视图弹窗（工作区选择器）必须使用；内容较长的单视图弹窗（设置）也统一采用，以保持标题区/内容区/底栏结构与滚动行为一致。短小的确认类弹窗保持基础 `.modal`，不强制固定高度。

- 备选：所有 `.modal` 统一固定高度——拒绝。单视图弹窗会被约束出多余空白或意外裁剪，违背克制内敛、不过度约束的产品基调。
- 备选：JS 测量各视图高度取最大值同步给弹窗——拒绝。引入运行时复杂度与首帧闪烁风险；高度按设计定值一次写死，天然对所有视图一致。

### D2：稳定高度取"设计定值 + 视口钳制"，内容区内部滚动

弹窗采用主流三段式结构：标题区（标题、关闭等）与底栏（footer，操作按钮）为弹窗直接子元素，固定不参与滚动；只有内容区作为内部滚动区。

```css
.modal--stable {
  height: min(520px, calc(100vh - 96px)); /* 兜底 */
  height: min(520px, calc(100dvh - 96px)); /* dvh 稳定视口高 */
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.modal--stable > .modal-header,
.modal--stable > .modal-footer { flex-shrink: 0; }
.modal--stable > .modal-body { flex: 1; min-height: 0; overflow-y: auto; }
```

- `.modal--stable` 自身 `overflow: hidden`，杜绝整个弹窗出现滚动条；header/footer `flex-shrink: 0`，内容超高时不会被压缩；滚动只发生在 `.modal-body`。
- 标题区与底栏位于滚动区之外，滚动内容时保持固定，符合主流对话框结构。

- 规范允许"既定设计高度"，CSS 定值正是其实现：高度只声明一次，各视图共用，切换时无任何测量与回流动作。
- 具体弹窗若设计稿给出不同高度，用复合选择器覆盖（如 `.workspace-picker.modal--stable { height: … }`）；覆盖仍须是固定值，不得退回自适应。
- `96px` 对应背景层上下各 24px 内边距加呼吸余量；具体值实现时按设计稿校准。
- `min(520px, …)` 保证小窗口下弹窗不超出视口，内部滚动承接。

### D3：滚动条槽位预留用 `scrollbar-gutter: stable`

`.modal--stable` 及其内部滚动区声明 `scrollbar-gutter: stable`。项目滚动条是经典型（自定义 `::-webkit-scrollbar`，挤占布局宽度），视图切换引发滚动条出现/消失会让内容横向位移；预留槽位后该抖动消除。WebView2 为长青版 Chromium，`scrollbar-gutter` 与 `dvh` 均被支持；`dvh` 用双声明降级兜底。

### D4：守卫测试锁定 CSS 契约，而非布局测量

jsdom 不做真实布局，像素级"切换后高度相等"测试不可行。守卫测试（`tests/dialog-stability.test.ts`）按 `visual-style.test.ts` 先例做 CSS 静态断言：

- `.modal--stable` 块存在，且其 `height` 声明为含 `min()` 的固定钳制值（不得只有 `auto`）；
- 三段式结构契约：`.modal--stable` 声明 `overflow: hidden`，`> .modal-header` 与 `> .modal-footer` 声明 `flex-shrink: 0`，只有 `.modal-body` 承担内部滚动；
- 其内部滚动区与槽位声明（`overflow-y: auto`、`min-height: 0`、`scrollbar-gutter: stable`）存在；
- 接入的多视图弹窗（WorkspacePicker）组件须挂接 `modal-header` / `modal-body` / `modal-footer` 类；
- 测试对 `.modal` 基础块做反向断言：不得出现固定 `height`（防止有人把死高度误加到单视图弹窗上）。

真实视觉连续由 dev 模式逐弹窗目测确认（见 tasks）。

### D5：既有弹窗处置边界

短小确认类弹窗（未保存更改、冲突）保持基础 `.modal` 不动；设置与工作区选择器统一接入 `.modal--stable` 三段式结构，两处遗留的整窗滚动/高度覆盖（`.settings-dialog` 的 `overflow: auto`、`.workspace-picker` 的 `max-height`）一并移除。工作区选择器由 `remote-workspace` 落地，任一 change 后归档者接机制；`restore-workspace-session`、`auto-update` 若引入多视图/分页弹窗，同样适用本机制。

## Risks / Trade-offs

- [固定高度裁掉意外变长的内容（如错误提示）] → `min-height: 0` 内部滚动兜底；提示文案本就要求克制简短，不会出现超长块。
- [默认 520px 与个别设计稿不符] → 修饰类带默认值，具体弹窗以复合选择器覆盖为另一固定值；覆盖只能在设计稿定值之间变，机制本质不变。
- [与 remote-workspace 交叉改动 WorkspacePicker] → 本 change 不碰其文件；tasks 含协调检查项，落地顺序见 D5。
- [jsdom 守卫测试测不到真实抖动] → 守卫锁契约、dev 目测锁效果，两层互补；守卫失败代表契约漂移，目测覆盖真实渲染。
- [dvh/scrollbar-gutter 兼容性] → 长青 WebView2 支持；`dvh` 前写 `vh` 兜底声明，不支持的引擎回落到兜底值，行为只损失小窗稳定性、不引入错误。

## Migration Plan

无存量迁移：单视图弹窗零改动。新增或改造多视图弹窗时逐个接入 `.modal--stable`，接入即符合规范；回滚即移除修饰类，弹窗回到内容自适应。守卫测试先行落库，机制第一次被使用时测试即随之为真。

## Open Questions

- 默认高度值（提案用 520px）最终按设计稿校准，属实现时细节，不影响机制与任务拆解。