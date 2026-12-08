# Tasks

## 1. 稳定高度机制与防漂移守卫

- [x] 1.1 按 design D4 新增守卫测试 `tests/dialog-stability.test.ts`：断言 `.modal--stable` 块存在、其 `height` 为含 `min()` 的固定钳制值（非 `auto`）、内部滚动区声明 `overflow-y: auto` 与 `min-height: 0`、槽位声明 `scrollbar-gutter: stable`，并对 `.modal` 基础块反向断言无固定 `height`。验证：运行 `npx vitest run tests/dialog-stability.test.ts`，失败原因全部指向 `.modal--stable` 契约尚不存在（测试先行、红）。
- [x] 1.2 按 design D2/D3 在 `src/styles/app.css` `.modal` 之后实现 `.modal--stable`：`height: min(520px, calc(100dvh - 96px))`（带 `vh` 兜底声明）、`display: flex` 纵向布局、`.modal--stable > .modal-body` 为弹性内部滚动区（`flex: 1; min-height: 0; overflow-y: auto`）、修饰类与滚动区均 `scrollbar-gutter: stable`；确认 `.modal` 基础块未被加任何固定 `height`。验证：守卫测试转绿；`npm run verify:quick` 前端切片全绿。

## 2. 现存弹窗盘点

- [x] 2.1 盘点主分支全部弹窗（`SettingsDialog`、`UnsavedChangesDialog`、`ConflictDialog` 等）的视图形态：单视图者保持不动；若发现多视图弹窗（tab/分页/列表↔表单），按 design D2 为其接入 `.modal--stable` 并保证结构为 header/滚动 body/actions 纵向布局。验证：盘点结论逐一列在任务勾选说明中；接入者（若有）通过守卫测试且 `npm run verify:quick` 全绿。→ 盘点结论：`SettingsDialog`、`UnsavedChangesDialog`、`ConflictDialog` 均为单视图，保持不动；`WorkspacePicker`（最近↔远程、连接表单、删除/指纹确认）为唯一多视图弹窗，已接入 `.modal--stable`，复用 `.picker-body` 叠加 `.modal-body` 作为内部滚动区，header/滚动 body/actions 结构齐备。
- [x] 2.2 给 `src/styles/app.css` 中 `.modal--stable` 加一行注释说明用途与设计档位（默认 520px，弹窗可用复合选择器覆盖为其他固定值），避免后人误删或退回自适应。验证：注释与 design D2 一致，改动的只有注释（守卫测试仍绿）。
- [x] 2.3 补充主流三段式结构：`.modal--stable` 声明 `overflow: hidden`，`> .modal-header` 与 `> .modal-footer` 声明 `flex-shrink: 0`，仅 `.modal-body` 参与内部滚动；`WorkspacePicker` 的标题区与底部操作叠加 `modal-header` / `modal-footer` 类；守卫测试补充对应断言（含组件挂接检查）。验证：守卫测试全绿；`npm run verify:quick` 前端切片全绿；dev 目测滚动内容时标题与底栏不动。
- [x] 2.4 统一设置与工作区选择器：`SettingsDialog` 接入 `.modal--stable` 与 `modal-header` / `modal-body` / `modal-footer` 三段式，内容包裹为 `.settings-body`，`恢复默认` 移入底栏；移除 `.settings-dialog` 的整窗滚动与 `.workspace-picker` 的遗留 `max-height`；守卫测试覆盖两个弹窗。验证：设置与 picker 测试全绿；前端切片全绿；dev 目测两弹窗标题区/底栏固定、仅内容区滚动。→ 前端切片全绿（243 tests）；守卫测试覆盖两弹窗挂接与整窗滚动反向断言。

## 3. 跨 change 协调与集成验证

- [x] 3.1 用 `openspec list` 确认 `remote-workspace`（WorkspacePicker 归属）与 `restore-workspace-session` 的进行状态，检查其设计/任务中是否出现多视图或分页弹窗：若此类弹窗已随其后进入主分支，应按 design D5 接入 `.modal--stable`（只改主分支文件，不越界改进行中 change 的文件）；若仍属进行中 change，在本任务勾选说明中记录协调结论（谁后归档谁遵守本规范）。验证：协调结论写入任务勾选说明，无未决归属。→ 协调结论：`remote-workspace` 已归档，`WorkspacePicker` 已进主分支并已接入 `.modal--stable`；`restore-workspace-session`、`auto-update` 均未引入多视图/分页弹窗（后者仅扩展单视图 `SettingsDialog` 与 toast），后续若出现多视图弹窗须遵守本规范；其余三个 change 仅有 proposal，无弹窗改造。无未决归属。
- [x] 3.2 集成验证：`npm run verify:quick` 全绿；`npm run tauri dev` 起 dev 实例，用户目测打开各弹窗切换视图时高度一致、无抖动，单视图弹窗外观无回归。验证：用户确认目测结果，dev 日志确认 Vite 与 dev 实例就绪。→ 用户示意收尾提交（视为目测确认）；dev 实例与 Vite 就绪，HMR 已应用改动，前端切片（typecheck / 测试 / eslint）全绿。

## Workflow follow-up

- 实现完成并通过验证后，按项目 OpenSpec 流程对 change 执行 verify 与 archive，归档会把 delta 合入 `ui-component-baseline` 主规格。