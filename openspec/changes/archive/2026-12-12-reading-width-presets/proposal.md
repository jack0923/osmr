# Proposal

## Why

Markdown 阅读纸面目前固定为单一行宽上限（约 820px）：宽屏、多栏审阅、长表格与代码块场景无法按内容调整行宽，用户只能缩放窗口。需要一个不打断阅读、无需进入设置的快速入口，按内容与窗口选择合适宽度。YAML 以源码线性阅读为主，固定全宽更符合其长行、行号对齐的阅读方式。

## What Changes

- Markdown 只读文档标题区新增「舒适 / 较宽 / 全宽」三档宽度切换按钮；当前档位有明确选中态，点击即时生效。
- 宽度控件只在 Markdown 只读阅读态出现；YAML 与编辑模式不显示该控件。
- 宽度选择作为应用级偏好跨启动记忆：默认「舒适」；存储损坏或不可用时静默回退默认，当前会话仍可切换。
- YAML 只读阅读纸面改为固定全宽（保留纸面边距），不再受 820px 行宽上限约束。
- 切换宽度时保持阅读锚点，视口顶部内容不跳走、不重置到顶部；切换不使用宽度过渡动画。
- 窄窗下三档宽度都随纸面收缩并保留内边距，不产生横向溢出。

## Capabilities

### New Capabilities

- `reading-width`: Markdown 阅读宽度三档切换、标题区快捷入口与选中态、应用级记忆、切换时的阅读位置稳定，以及 YAML 只读纸面固定全宽。

### Modified Capabilities

- `visual-style`: 调整「长阅读排版舒适度不可漂移」——默认行宽仍受可读上限约束，但允许用户显式选择「全宽」档位占满内容区；明确 YAML 阅读纸面固定全宽。

## Impact

- 前端：`src/components/DocumentView.tsx`（标题区控件、宽度标记、锚点保持）、`src/components/ReadingWidthControl.tsx`（三档按钮组）、`src/features/settings/`（宽度偏好的读取、校验、保存与根级 provider）、`src/main.tsx`（挂载 provider）、`src/styles/app.css`（三档宽度与 YAML 全宽规则）。
- 测试：新增宽度切换、持久化与锚点保持测试；更新 `tests/visual-style.test.ts` 中阅读行宽断言。
- 无后端、IPC、依赖或数据迁移变更；不修改文档内容、编辑会话与既有阅读现场快照。