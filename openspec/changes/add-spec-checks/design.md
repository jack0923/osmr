# Design

## Context

参看 `proposal.md`。当前仓库没有 SpecLens 式的 Rust `repoLoader`/`Repo` 缓存；现有数据层是 `useWorkspace` 扫描出的扁平 `TreeEntry[]`（含工作区相对路径）与按需调用的 `read_document` 命令。工作区扫描已过滤扩展名并跳过符号链接、排除规则，因此检查功能无需也不应另写文件扫描或新增 Rust 命令。

## Goals / Non-Goals

**Goals:**

- 复用已扫描的目录树与现有 `read_document`，只读取 OpenSpec 检查所需的 Markdown 文件。
- 规则目录与检测引擎保持纯 TS（无 Tauri / 命令导入），便于单测与后续复用。
- 通用右侧面板与检查内容沿用组件层官方组件与语义 token，入口简洁、状态稳定、可筛选可跳转，与阅读区并排并适配窄窗。

**Non-Goals:**

- 不引入 SpecLens 的 Claims、Export、设置开关、按 change 徽标或 Archived 选项。
- 不提供自动修复、写回规格文件、持久化检查结果或后台监听文档内容变化的实时重算。
- 不新增 Rust 命令、IPC 接口或修改扫描/远程读取协议。

## Decisions

1. **数据来源与模型构建**：在纯模块 `src/lib/openSpecRepo.ts` 中由扫描条目推导 `openspec/` 前缀（兼容用户直接打开 `openspec` 目录的情况），筛选出主规格 `specs/<cap>/spec.md` 与变更（含 `changes/archive/`）的 `proposal.md`、`tasks.md`、`specs/<cap>/spec.md` 路径；再由同步读取的文件内容构建纯数据模型（RepoSpecDoc、Change[]）。读取仅通过既有 `commands.readDocument` 并行按需发起，不扫描无关文件。选择“扫描条目 + 现有读取”而非新增 Rust loader：无需改后端、模型小且与现有远程/本地读取路径一致。
2. **规则目录与检测引擎分离**：`src/lib/specChecksConfig.ts` 集中维护 `CHECKS`（SL001–SL023 的 severity、标题、消息模板）、`AMBIGUITY_TERMS`、`UNBOUNDED_QUANTIFIERS`、`SEVERITY_LABELS` 与 `formatCheckMessage`；`src/lib/specChecks.ts` 只包含检测逻辑，结果携带 `id/severity/message/changeKey/capability/filePath/heading/snippet`。两模块均不导入 Tauri 或 API 层，消息与标题使用中文以匹配产品界面。
3. **规则移植与误报控制**：保持 SpecLens 的规则编号、严重级别与跳过归档的默认范围（`includeArchived` 作为引擎选项默认关闭）。相对参考实现做三处必要调整：
   - Requirement 标题只匹配 `^requirement\s*[:：]`（大小写不敏感），`## Requirements` 等章节标题不计为 requirement；Scenario 仍按 `scenario` 标题识别。
   - SL021 与 SL023 按句子/子句判断，SL021 将 `;`、`；`、`.`、`。`、`!`、`！`、`?`、`？`、`,`、`，`、`:`、`：` 都视为子句分隔，逗号/冒号连接的不同义务不判为同一子句混用模态；SL023 保持原分句范围，避免中文一行多句误报模态冲突或把无界量词误判为规范句。
   - SL010 的需求文本规范化保留 Unicode 字母与数字，避免中文标题被清空导致漏报或误判；SL011 除完整归档目录名与去掉 `YYYY-MM-DD-` 日期前缀后的变更名外，匹配前排除与当前主规格 capability 同名的裸别名（完整日期目录名仍匹配），适应 OSMR 归档目录命名并避免把当前能力名误报为归档引用。
4. **检查数据生命周期**：`src/features/spec-checks/useSpecCheckResults.ts` 在工作区扫描完成且非扫描中时，根据筛选出的 OpenSpec 相对路径键加载文件并运行引擎；工作区切换、刷新为扫描中/新路径列表或卸载时通过取消标记丢弃过期结果。加载文件逐个容错（单文件读取失败视为缺失，不阻塞其余检查）。结果不持久化，只保存在 hook 状态中。
5. **通用右侧面板与导航**：将现有 `SpecChecksDialog` 的检查内容迁移至可复用的右侧面板中。面板容器、打开/关闭状态和当前内容标识由独立于检查功能的上层管理；右上角「规格检查」按钮无论面板关闭或正展示其他内容，均打开面板并选择检查内容；关闭操作只关闭面板。本次只接入检查内容，不添加其他功能的空白入口或占位内容。面板与阅读区并排，窗口缩窄时调整布局尺寸并允许内部滚动，确保面板和阅读区可用且不溢出窗口；不使用遮挡阅读区的模态弹窗。检查内容保留组件层 `Tabs`（全部/错误/警告/提示标签内联各自计数，取消独立统计行）、`Input`、`Empty` 与 `Button`，以及分组、可读严重级别、文本筛选与状态。可跳转条目通过 App 复用现有 `doOpenFile` 与未保存编辑确认流程；跳转成功、取消确认或失败均不因导航操作自动关闭面板。工具栏入口保留 ghost 图标按钮、Tooltip 与可访问名称。
6. **结果定位与正文高亮**：检查引擎为源行或标题明确的 finding 携带源行及当时的文档内容快照；结果选择后经现有未保存确认及文件打开流程进入原文阅读态。仅在打开内容与快照一致、源位置可与渲染正文可靠匹配时标记并滚动到该位置；重复文本按源顺序映射，匹配不确定、无源锚点或缺失文件时只导航不误标。再次选择、切换文档、编辑或关闭面板时清除旧标记；取消确认或打开失败不得改变当前定位。列表每项仅一行编号与标题，隐藏附加说明但保留筛选和辅助技术可读信息。
7. **全局 Tooltip 箭头修复**：`src/components/ui/tooltip.tsx` 统一替换原先旋转方形箭头的实现，改为 Radix `Tooltip.Arrow` 自定义 SVG 三角箭头：填充使用 `fill-surface-raised`、描边使用 `stroke-line-strong`，由 `ui-theme.css` 的 `--role-*` 映射自动适配浅/深色主题并贴合内容边缘；所有入口与业务 Tooltip 自动获得正确箭头，不在弹窗内局部修复。

## Risks / Trade-offs

- [OpenSpec 文件较多时需多次 `read_document` IPC] → 只筛选 proposal/tasks/spec.md，并行读取，且仅在扫描完成后按路径集合变化触发；失败文件容错。
- [外部修改规格文件不会立即触发重算（`watch://changed` 当前为空操作）] → 需求只要求仓库加载/切换时重算；用户可通过刷新重新扫描更新结果。
- [规则移植可能改变既有中文规格的报警量] → 通过单测固定误报防护（`Requirements` 标题、SL021 分句、SL010 Unicode），并在仓库自身上人工核对结果合理性。
- [远程工作区读取依赖现有连接] → 复用 `read_document` 的远程重连逻辑；读取失败时跳过该文件，刷新后可重算。
- [窄窗口中阅读区与右侧面板互相挤占] → 限制面板宽度、允许内容滚动并在最小窗口尺寸下验证两区域均可访问；不以模态遮罩替代并排布局。
