# Design

## Context

现状见 proposal.md 与 specs/。要点：设置弹窗已接入 `.modal--stable` 三段式机制（固定高度 `min(520px, 100dvh - 96px)`、body 唯一滚动区、`scrollbar-gutter: stable`，守卫测试 `tests/dialog-stability.test.ts` 锁定契约），内容为单条纵向滚动流（字体 → 更新 → 字体许可）。应用窗口最小 720x480，backdrop 内边距 24px，最小窗口可用宽 672px。现有弹窗宽度：确认类 460px、工作区选择器 560px、设置 660px。应用内尚无 tab 控件；工作区选择器的多视图切换采用「标题栏返回」模式而非 tabs。归档设计 `stable-dialog-height` 已预告设置弹窗将多页化，本 change 即其落地。

## Goals / Non-Goals

**Goals:**

- 设置按类型分组并提供左侧垂直 tablist，现有三类内容各归其位。
- 给出可复用的 tablist 控件语义，后续同类控件直接复用。
- 在最小窗口下仍保持无横向溢出、控制项可用。
- 零改动地继续满足既有稳定高度、三段式与滚动条槽位契约。

**Non-Goals:**

- 不新增设置内容（主题、字号、行距、工作区排除等均不在本次范围）。
- 不做分组选择跨打开持久化，不做窄窗下 rail 折叠为横向 tabs。
- 不改动 `.modal` 基础宽度、其他弹窗宽度与后端/存储结构。
- 不重构字体选择与更新逻辑，仅迁移呈现位置。

## Decisions

### D1：三个分组与数据驱动的 tab 描述

分组为「外观 / 更新 / 关于」，内容归属按 specs/settings-panel 的要求。tab 以描述数组（id、label）驱动渲染，新增分组 = 加一条描述 + 一个内容面板，不改外壳与宽度。不预留空分组入口。

- 备选：两分组（外观 / 关于与更新）——更新有独立动作与状态、关于为只读长文本，混在一起语义不齐，拒绝。
- 备选：预留「阅读」「工作区」等空 tab——违背不铺张罗列的产品基调，拒绝。

### D2：宽度档位 760px，rail 148px

`.settings-dialog` 宽度改为 `min(760px, 100%)`；内容区为 `grid-template-columns: 148px minmax(0, 1fr)`，gap 16px，rail 固定、右侧自适应。常规 1200px 窗口下内容区约 544px（再减去滚动条槽位约 8-10px）；最小窗口下弹窗钳到 672px，内容区约 456px，仍可容纳字体选择器与更新区。

- 备选：维持 660px——加 rail 后内容仅约 444px，没有拓展余量，拒绝。
- 备选：800px——为将来的列表型设置更从容，但当前三类内容无需，先取 760；若后续出现密集表单再上调设计定值，机制不变。
- 其他弹窗宽度不变；`.modal` 基础 460px 不动，避免影响确认类弹窗。

### D3：滚动沿用方案 A——body 仍为唯一滚动容器，rail 粘住

`.settings-body` 继续承担 `overflow-y: auto`；其内的分组布局中，rail 声明 `position: sticky; top: 0; align-self: start`，内容列随 body 滚动。切换分组时把 body 的 `scrollTop` 归零。既有守卫测试与规格原文零改动。

- 备选：body `overflow: hidden`、右侧面板独立滚动（方案 B）——语义更干净，但要改刚归档的 `.modal-body` 滚动契约与守卫测试，收益仅是多视图下滚动条归属，拒绝；若未来 tab 数量多到 rail 高度超过 body，再切换 B 或给 rail 独立滚动。
- 已知限制：rail 超过 body 高度时底部 tab 会随内容滚走，当前 3 个分组无此问题；新增分组时需复查。

### D4：可复用垂直 tablist 控件，只挂载当前面板

新增共享 tablist 组件：`role="tablist"` + `aria-orientation="vertical"`，tab 与 panel 双向关联（`aria-controls` / `aria-labelledby`），自动激活（焦点即选中），roving tabindex。键盘：上/下方向键、Home/End；Escape 冒泡到弹窗统一处理。只挂载当前分组的面板（与 WorkspacePicker 视图切换一致）；字体状态在 Provider、更新状态在 App，卸载重挂不丢状态。

- 备选：全部面板渲染后 `hidden` 保留局部状态——字体与更新状态本就外部化，收益低、测试与可聚焦性处理更绕，拒绝。
- tablist 组件不绑定设置业务，props 只接收分组描述与当前值，便于后续复用。

### D5：焦点管理修正

打开设置时焦点落在当前激活的 tab（替换现有「弹窗内第一个可聚焦元素」——实际落在关闭按钮）。同时修正焦点陷阱选择器：现有查询含裸 `button`，会把 `tabindex="-1"` 的非当前 tab 纳入 Tab 序列，需排除 `[tabindex="-1"]`。FontPicker 内 Escape 的 `stopPropagation` 保持不变。

### D6：单一标题

移除 `settings-eyebrow` 与「偏好与更新」文案及其 CSS，标题只保留「设置」；`aria-labelledby="settings-title"` 不变。header 高度变小，body 获得约 20px 额外高度。

### D7：底栏常驻提示 + 上下文恢复默认

底栏左侧常驻「更改即时生效」提示，右侧仅在外观分组渲染「恢复默认」；两组元素共同保证底栏在切换分组时高度不变，三段式契约不动。恢复默认仍调用既有 `useAppearance.reset`，只影响字体。

### D8：更新就绪标识

当更新快照处于 ready（且有版本号）时，「更新」tab 显示小圆点标识，并提供读写屏可读文案（如视觉隐藏文本「有新版本就绪」并入 tab 可访问名称）；不自动切换分组，现有 toast 与安装流程不变。标识使用主色角色且不只依赖颜色传达。

### D9：视觉沿用既有 token 与选中态

rail 选中态复用目录树的 `--role-primary-soft` 背景 + `inset 2px 0 0 var(--role-primary)` 内阴影 + `--role-primary-strong` 文字；悬停用 `--role-surface-raised`；不新增色板，不做切换动效（分组切换为即时替换）。rail 与内容之间以栅格间距分隔，不加大面积背景或装饰性阴影。

### D10：守卫与测试

- `dialog-stability.test.ts` 追加静态断言：设置弹窗宽度为 `min()` 封顶值、rail 列宽固定、body 滚动契约保持、设置组件同时含 header/body/footer token。
- 新增 tablist 交互测试：ARIA 关联、方向键/Home/End、roving tabindex（非当前 tab 不在 Tab 序列）、切换后焦点在 tab、默认分组、更新就绪标识、底栏上下文操作。
- 更新既有测试：`settings.test.tsx` 默认外观分组下查询字体控件；`update-settings.test.tsx` 先激活「更新」tab 再查询更新区；许可全文在「关于」tab。
- README 设置面板一节按三分组改写。

## Risks / Trade-offs

- [最小窗口内容区约 456px，字体选择器或更新说明可能偏挤] → dev 模式在 720x480 实测；必要时把 rail 收窄到 128px 或微调弹窗内边距，仍不引入横向滚动。
- [rail sticky 无法独立滚动，分组增多后底部入口可能滚出视口] → 当前仅 3 组；新增分组时复查，必要时切到方案 B 或给 rail 自身滚动。
- [既有测试默认更新区可见，迁移后需先切 tab] → 明确更新相关测试步骤；补齐 tab 切换辅助函数，避免遗漏隐藏状态断言。
- [焦点陷阱选择器修改影响其他弹窗的 Tab 顺序] → 保持「排除 tabindex=-1」为唯一变化，其他可聚焦元素集合不变；补键盘测试。
- [jsdom 无真实布局，宽度/粘滞效果无法自动验证] → 静态 CSS 守卫锁契约，真实视觉在 dev 模式逐项目测（含最小窗口）。
- [tab 切换时滚动位置残留] → 切换处理器内同步重置 body 滚动位置，测试断言切换后 scrollTop 为 0。

## Migration Plan

无数据迁移：字体设置存储（`osmr.appearance.v1`）与更新状态结构不变，纯前端呈现重构。回滚即还原 `SettingsDialog.tsx`、新增 tablist 组件与相关 CSS/测试；无后端与构建配置改动，不影响发布流程。

## Open Questions

- rail 与内容区的具体间距、选中态细节按 dev 目测校准，不改变本设计与规格。
- 关于分组未来是否增加构建信息或致谢内容，留待实际需求出现时再定。