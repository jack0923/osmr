# Proposal

## Why

规格与计划文档常常数百行、层层嵌套(Requirement / Scenario / 任务分组),线性上下滚动负担重;产品定位要求"聚焦阅读、降低阅读与认知负担"。当前 Markdown 渲染视图是整篇线性输出,没有结构折叠、大纲跳转或只读源码/渲染切换;阅读现场持久化(活动文档、滚动位置与选区按工作区保存与恢复)已由 `workspace-persistence` 落地,外观模式(跟随系统/浅色/深色)也已提供,本提案聚焦尚未实现的结构阅读与视图切换能力。

## What Changes

- **结构感知的折叠与大纲**:渲染视图按 `### Requirement` / `#### Scenario` 等结构层级折叠/展开;侧栏大纲列出结构标题,点击即时跳转(仅 Markdown 文档;YAML 的 AST 级折叠不在本次范围)。
- **源码/渲染视图切换与并排**:同一文档可在源码文本、渲染视图间切换或并排对照,聚焦模式可临时收起目录树等辅助区域。
- **复用既有阅读现场**:活动文档、滚动位置与选区的跨会话持久化与恢复已由 `workspace-persistence` 实现(工作区私有数据 `reading-session`),本 change 不重复建设;折叠状态如需跨重启保留,再评估是否纳入既有现场快照。
- **`markdown-rendering` 输出稳定锚点**:当前 `markdown.rs` 与 `markdown-rendering` 规格尚无稳定锚点;渲染管线需为标题与结构块生成稳定 id,大纲跳转与折叠依赖锚点定位。
- UI 遵循克制的设计原则:不新增字号、行距等排版设置项;外观模式已由独立外观设置提供,本 change 不扩展主题体系。

## Capabilities

### New Capabilities

- `reading-enhancements`:结构折叠、大纲导航与视图切换(复用既有阅读现场持久化)。

### Modified Capabilities

- `markdown-rendering`:输出必须包含稳定的结构锚点(标题/结构块 id),供大纲与折叠使用。

## Impact

- 后端:`src-tauri/src/markdown.rs`(渲染输出锚点 id)。
- 前端:`src/components/DocumentView.tsx`、Markdown 渲染视图(折叠/大纲/双栏);复用既有阅读现场(`src/features/workspace/readingSession.ts` 与 `reading-session` 工作区数据命名空间)及外观设置,不新建 localStorage 持久化层;查找作用域与折叠后的可见文本保持一致。
- 测试:折叠/大纲跳转、锚点输出、持久化恢复用例;`in-document-find` 需验证折叠状态下的计数语义(只作用于可见文本的既有行为不变)。
- 依赖:`yaml-support` 已落地,Markdown 与 YAML 已分流;本 change 的对象是 Markdown 渲染视图,YAML 深度阅读增强另行评估。