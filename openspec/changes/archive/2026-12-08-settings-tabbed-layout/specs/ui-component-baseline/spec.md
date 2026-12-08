# Spec Delta

## ADDED Requirements

### Requirement: 分组切换控件交互语义统一

应用内分组切换控件（tablist）SHALL 使用一致的 ARIA 语义与键盘交互：tab 具备选中状态与对应内容面板的关联；非当前 tab MUST NOT 进入 Tab 键序列（roving tabindex）；垂直 tablist 使用上/下方向键、水平 tablist 使用左/右方向键在分组间移动并激活，Home/End 跳到首尾；切换分组只更换内容，不使焦点丢失。后续出现的同类控件 MUST 复用同一套实现与交互语义。

#### Scenario: 方向键与 Home/End 导航

- **WHEN** 焦点位于任一 tab
- **THEN** 对应方向键在分组间移动并激活目标分组，Home/End 跳到首个或末个分组

#### Scenario: Tab 键不落入非当前 tab

- **WHEN** 用户在当前 tab 上按 Tab 键
- **THEN** 焦点直接进入当前分组的内容区，不落在其他非当前 tab 上

#### Scenario: ARIA 关联与播报

- **WHEN** 读写屏聚焦任一 tab
- **THEN** 播报其选中状态，并可经关联定位到对应的内容面板

#### Scenario: 切换不丢失焦点

- **WHEN** 用户用方向键切换分组
- **THEN** 焦点停留在新激活的 tab 上并保持可见，不跳回文档其他位置