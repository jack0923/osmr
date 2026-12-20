# Design

## Context

参看 `proposal.md`。当前仓库没有 SpecLens 式的 Rust `repoLoader`/`Repo` 缓存；现有数据层是 `useWorkspace` 扫描出的扁平 `TreeEntry[]`（含工作区相对路径）与按需调用的 `read_document` 命令。工作区扫描已过滤扩展名并跳过符号链接、排除规则，因此检查功能无需也不应另写文件扫描或新增 Rust 命令。

## Goals / Non-Goals

**Goals:**

- 复用已扫描的目录树与现有 `read_document`，只读取 OpenSpec 检查所需的 Markdown 文件。
- 规则目录与检测引擎保持纯 TS（无 Tauri / 命令导入），便于单测与后续复用。
- 结果弹窗沿用组件层官方组件与语义 token，入口简洁、状态稳定、可筛选可跳转。

**Non-Goals:**

- 不引入 SpecLens 的 Claims、Export、设置开关、按 change 徽标、行内高亮或 Archived 选项。
- 不提供自动修复、写回规格文件、持久化检查结果或后台监听文档内容变化的实时重算。
- 不新增 Rust 命令、IPC 接口或修改扫描/远程读取协议。

## Decisions

1. **数据来源与模型构建**：在纯模块 `src/lib/openSpecRepo.ts` 中由扫描条目推导 `openspec/` 前缀（兼容用户直接打开 `openspec` 目录的情况），筛选出主规格 `specs/<cap>/spec.md` 与变更（含 `changes/archive/`）的 `proposal.md`、`tasks.md`、`specs/<cap>/spec.md` 路径；再由同步读取的文件内容构建纯数据模型（RepoSpecDoc、Change[]）。读取仅通过既有 `commands.readDocument` 并行按需发起，不扫描无关文件。选择“扫描条目 + 现有读取”而非新增 Rust loader：无需改后端、模型小且与现有远程/本地读取路径一致。
2. **规则目录与检测引擎分离**：`src/lib/specChecksConfig.ts` 集中维护 `CHECKS`（SL001–SL023 的 severity、标题、消息模板）、`AMBIGUITY_TERMS`、`UNBOUNDED_QUANTIFIERS`、`SEVERITY_LABELS` 与 `formatCheckMessage`；`src/lib/specChecks.ts` 只包含检测逻辑，结果携带 `id/severity/message/changeKey/capability/filePath/heading/snippet`。两模块均不导入 Tauri 或 API 层，消息与标题使用中文以匹配产品界面。
3. **规则移植与误报控制**：保持 SpecLens 的规则编号、严重级别与跳过归档的默认范围（`includeArchived` 作为引擎选项默认关闭）。相对参考实现做三处必要调整：
   - Requirement 标题只匹配 `^requirement\s*[:：]`（大小写不敏感），`## Requirements` 等章节标题不计为 requirement；Scenario 仍按 `scenario` 标题识别。
   - SL021 与 SL023 按句子/子句（以 `;`、`；`、`.`、`。`、`!`、`！`、`?`、`？` 等分隔）判断，避免中文一行多句误报模态冲突或把无界量词误判为规范句。
   - SL010 的需求文本规范化保留 Unicode 字母与数字，避免中文标题被清空导致漏报或误判；SL011 除完整归档目录名外，同时匹配去掉 `YYYY-MM-DD-` 日期前缀后的变更名，适应 OSMR 归档目录命名。
4. **检查数据生命周期**：`src/features/spec-checks/useSpecCheckResults.ts` 在工作区扫描完成且非扫描中时，根据筛选出的 OpenSpec 相对路径键加载文件并运行引擎；工作区切换、刷新为扫描中/新路径列表或卸载时通过取消标记丢弃过期结果。加载文件逐个容错（单文件读取失败视为缺失，不阻塞其余检查）。结果不持久化，只保存在 hook 状态中。
5. **弹窗与导航**：`src/components/SpecChecksDialog.tsx` 使用组件层 `Dialog`（`size="checks"`：独立放大尺寸 token、内部滚动、宽高受视口约束不溢出）、`Tabs`（全部/错误/警告/提示标签内联各自计数作为严重级别筛选，取消独立统计行）、`Input`（文本筛选）、`Empty`（加载/无结果空态）与 `Button`；每条结果按 change 或 spec 分组，严重级别以图标加可读文本传达（不只依赖颜色）。可跳转条目的 `filePath` 指向实际存在的扫描文件，点击调用 App 传入的导航回调并关闭弹窗；App 复用现有 `doOpenFile` 与未保存编辑确认流程。工具栏入口位于「设置」右侧，使用 ghost 图标按钮与 Tooltip/aria-label，沿用现有图标集与尺寸。
6. **全局 Tooltip 箭头修复**：`src/components/ui/tooltip.tsx` 统一替换原先旋转方形箭头的实现，改为 Radix `Tooltip.Arrow` 自定义 SVG 三角箭头：填充使用 `fill-surface-raised`、描边使用 `stroke-line-strong`，由 `ui-theme.css` 的 `--role-*` 映射自动适配浅/深色主题并贴合内容边缘；所有入口与业务 Tooltip 自动获得正确箭头，不在弹窗内局部修复。

## Risks / Trade-offs

- [OpenSpec 文件较多时需多次 `read_document` IPC] → 只筛选 proposal/tasks/spec.md，并行读取，且仅在扫描完成后按路径集合变化触发；失败文件容错。
- [外部修改规格文件不会立即触发重算（`watch://changed` 当前为空操作）] → 需求只要求仓库加载/切换时重算；用户可通过刷新重新扫描更新结果。
- [规则移植可能改变既有中文规格的报警量] → 通过单测固定误报防护（`Requirements` 标题、SL021 分句、SL010 Unicode），并在仓库自身上人工核对结果合理性。
- [远程工作区读取依赖现有连接] → 复用 `read_document` 的远程重连逻辑；读取失败时跳过该文件，刷新后可重算。
