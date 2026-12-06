# Proposal

## Why

规格与计划文档常常数百行、层层嵌套(Requirement / Scenario / 任务分组),线性上下滚动负担重;产品定位要求"聚焦阅读、降低阅读与认知负担"。当前渲染视图是整篇线性输出,没有结构折叠、大纲跳转或阅读位置保持,长文档审阅效率低。

## What Changes

- **结构感知的折叠与大纲**:渲染视图按 `### Requirement` / `#### Scenario` 等结构层级折叠/展开;侧栏大纲列出结构标题,点击即时跳转(仅 Markdown 文档;YAML 的 AST 级折叠不在本次范围)。
- **源码/渲染视图切换与并排**:同一文档可在源码文本、渲染视图间切换或并排对照,聚焦模式可临时收起目录树等辅助区域。
- **阅读位置记忆**:滚动位置、折叠状态与最近文档在应用数据中持久化,重启后恢复,回到上次阅读处。
- **`markdown-rendering` 输出稳定锚点**:渲染管线为标题与结构块生成稳定 id,大纲跳转与折叠依赖锚点定位。
- UI 遵循克制的设计原则:不引入主题、字号、行距等超出 font-settings 既有能力的设置项。

## Capabilities

### New Capabilities

- `reading-enhancements`:结构折叠、大纲导航、视图切换与阅读位置记忆。

### Modified Capabilities

- `markdown-rendering`:输出必须包含稳定的结构锚点(标题/结构块 id),供大纲与折叠使用。

## Impact

- 后端:`src-tauri/src/markdown.rs`(渲染输出锚点 id)。
- 前端:`src/components/DocumentView.tsx`、Markdown 渲染视图(折叠/大纲/双栏)、阅读状态持久化(localStorage,复用 font-settings 的存储校验模式)、查找作用域与折叠后的可见文本保持一致。
- 测试:折叠/大纲跳转、锚点输出、持久化恢复用例;`in-document-find` 需验证折叠状态下的计数语义(只作用于可见文本的既有行为不变)。
- 依赖:`yaml-support` 生效后 Markdown 与 YAML 分流,本 change 的对象是 Markdown 渲染视图;YAML 深度阅读增强另行评估。