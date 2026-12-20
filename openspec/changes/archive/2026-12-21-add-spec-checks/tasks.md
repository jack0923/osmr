# Tasks

## 1. 纯前端规则配置、模型解析与检查引擎

- [x] 1.1 新增 `src/lib/specChecksConfig.ts`：集中定义 `CHECKS`（SL001–SL023 的严重级别、中文标题与消息模板）、`AMBIGUITY_TERMS`、`UNBOUNDED_QUANTIFIERS`、`SEVERITY_LABELS`、`CheckId`/`CheckSeverity` 类型与 `formatCheckMessage`；保持无 Tauri/API 导入。验证：新增 `tests/spec-checks-config.test.ts` 断言规则完整、严重级别正确、消息占位符格式化与词表内容，并静态检查模块纯导入边界。

- [x] 1.2 新增 `src/lib/openSpecRepo.ts`：从扫描 `TreeEntry[]` 识别 `openspec/` 前缀并筛选主规格与活动/归档变更的 `proposal.md`、`tasks.md`、`specs/<cap>/spec.md` 路径，按路径内容构建 `OpenSpecRepo` 模型（支持大小写不敏感文件名与直接打开 `openspec` 目录）。验证：新增 `tests/open-spec-repo.test.ts` 覆盖路径筛选、前缀识别、归档标记、capability 提取与忽略无关文件。

- [x] 1.3 新增 `src/lib/specChecks.ts`：移植 SL001–SL023 全部规则（结构/一致性/语言），实现默认跳过归档、SL003 的 ADDED 例外、SL010 Unicode 规范化、SL011 完整/去日期前缀引用匹配、SL021 分句模态冲突、SL023 模态子句限定、Requirement 标题仅认 `Requirement:` 前缀与代码块/行内代码忽略；结果携带 `filePath`、位置与标题锚点。验证：新增 `tests/spec-checks.test.ts`，每条规则至少一个触发用例，并覆盖误报防护、归档范围与不依赖 Tauri/API 的纯模块检查。

## 2. 检查数据 hook 与原弹窗实现（已完成的历史记录）

以下已完成任务记录原弹窗阶段的实现和验证，不代表修订后的右侧面板行为已完成；面板迁移以第 4 节未完成任务为准。

- [x] 2.1 新增 `src/features/spec-checks/useSpecCheckResults.ts`：工作区扫描完成后并行调用现有 `readDocument` 读取筛选出的 OpenSpec 文件、构建模型并运行引擎；工作区切换/刷新/卸载时取消过期计算并清空旧结果，单文件读取失败容错，提供 `idle/loading/ready/error` 状态。验证：新增 `tests/spec-checks-hook.test.tsx` 使用 mocked `readDocument` 断言只读取相关文件、扫描中不计算、切换工作区丢弃旧结果、结果与错误状态。

- [x] 2.2 新增 `src/components/SpecChecksDialog.tsx`：基于组件层 `Dialog`（`size="checks"` 放大且受视口约束、内部滚动）、`Tabs`、`Input`、`Empty`、`Button` 与 lucide 图标；将全部/错误/警告/提示计数并入标签页并支持级别/文本筛选；按 change/spec 分组渲染严重级别图标与可读文本、规则编号/标题、消息与位置；可跳转条目点击调用导航并关闭弹窗；提供未打开工作区、加载、无问题、无匹配与错误状态。验证：新增 `tests/spec-checks-dialog.test.tsx` 覆盖标签计数、两种筛选、分组、跳转关闭、弹窗尺寸类名、空态与加载态，并确认通过 UI 静态守卫。

- [x] 2.3 集成到 `src/App.tsx`：在工具栏「设置」旁新增 ghost 图标按钮 + Tooltip/aria-label 打开检查弹窗；接入 `useSpecCheckResults`；点击结果通过现有未保存确认守卫与 `doOpenFile` 导航到对应文件并展开目录树。验证：新增/更新 App 集成测试 `tests/app-spec-checks.test.tsx` 断言入口可访问名称、弹窗打开、点击 finding 打开对应文档且关闭弹窗、未保存修改走确认流程。

- [x] 2.4 放大规格检查弹窗：在 `ui-theme.css` 增加 `--dialog-checks-width` / `--dialog-checks-height` token、`dialog-width-checks` 与 `dialog-checks-stable` 视口自适应工具，并在 `Dialog` 组件层新增 `size="checks"`；弹窗改用该尺寸，去掉头部独立统计行。验证：`tests/dialog-stability.test.ts` 断言 token、工具规则与变体类名，`tests/ui-theme.test.ts` 同步组件层工具清单。

- [x] 2.5 全局修复 Tooltip 箭头：在 `src/components/ui/tooltip.tsx` 用带 `data-slot="tooltip-arrow"` 的自定义 SVG 三角箭头替代旋转方形箭头，填充/描边使用 `fill-surface-raised` 与 `stroke-line-strong` 适配 `--role-*` 浅/深色；核对各触发点 `aria-label` 与提示文案一致。验证：`tests/tooltip.test.tsx` 断言箭头尺寸、主题 token 类与不含旧旋转实现，`tests/ui-theme.test.ts` 同步组件层契约。

## 3. 原弹窗阶段的验证记录

- [x] 3.1 运行 `npm run verify:quick`（前端切片：typecheck、vitest、eslint）并修复所有失败；随后运行 `npm run verify`（全量门禁）确认通过。验证：命令退出码为 0 且测试输出包含新增检查相关用例。

- [x] 3.2 在开发环境中启动 `WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev` 或按项目可用方式核对入口与弹窗交互（打开工作区、查看分组/筛选/跳转/空态），验证后结束 dev 进程；如桌面窗口无法人工查看则记录限制与已执行的自动验证。验证：日志确认 Vite 就绪与 dev 实例启动，或如实记录限制。

## 4. 通用右侧面板迁移（待实现）

- [x] 4.1 将现有检查弹窗内容迁移到通用右侧面板：面板容器、开关和当前内容标识独立于检查功能；右上规格检查入口打开面板并切换至检查内容，提供可访问关闭操作与合理焦点归还，不添加空白预留入口。验证：组件与 App 测试覆盖关闭/打开、面板已打开时切换至检查内容及无额外占位入口。

- [x] 4.2 将面板与阅读区并排布局，并适配窄窗口；面板内容可滚动，两区域保持可访问、不超出窗口，不使用模态遮罩。验证：覆盖常规与最小窗口尺寸的布局、滚动和键盘访问，开发预览中核对实际显示。（人工核对依据：Owner 已在开发版多轮查看并确认合并，对应 PR #3。）

- [x] 4.3 保留检查内容的分组、严重级别计数 Tabs、文本筛选、空态与加载/错误状态；点击可定位结果复用现有文件导航及未保存确认，跳转成功、取消确认或打开失败时面板均不自动关闭。验证：更新检查内容和 App 集成测试，覆盖筛选计数、分组、跳转、取消确认与失败状态。

- [x] 4.4 完成迁移后的回归验证：运行 `openspec validate add-spec-checks --strict`、`npm run verify:quick` 与 `npm run verify`；按项目约定使用 Tauri dev 核对入口、并排布局、窄窗、筛选及跳转后面板保持打开，并如实记录视觉验证结果或限制。

## 5. 精简结果与异常定位

- [x] 5.1 结果行仅显示严重级别图标、规则编号和标题，保留消息、位置、严重级别的可访问名称及原有筛选；更新面板测试。

- [x] 5.2 为可靠定位的结果携带源位置与内容快照，通过既有导航与未保存确认在只读正文滚动并高亮正确异常；覆盖重复文本、缺失或过期锚点、切换文档、清除与失败/取消，不能误标无关内容。

- [x] 5.3 运行 OpenSpec strict 校验、前端及全量验证，尽可能在 Tauri dev 核对单行与定位，并如实记录视觉验证或限制。

## 6. 误报规则修正

- [x] 6.1 修正 SL021：逗号与冒号（中英文）也作为子句分隔，保留同一子句内混用模态触发能力；补充「SHALL 用 X，MUST NOT 用 Y」「MAY 做 X：MUST 提示 Y」等回归测试及省略逗号仍触发的测试。

- [x] 6.2 修正 SL011：当前主规格 capability 与去日期归档别名同名时，裸名不报；完整 `YYYY-MM-DD-slug` 及非当前 capability 的归档名仍报；补充回归测试。

- [x] 6.3 同步规划并验证：`openspec validate add-spec-checks --strict`、相关测试、`npm run verify:quick` 与 `npm run verify` 全部通过；核查 `/data/osmr/openspec` 实际结果并记录仍存问题。

## Workflow follow-up

- 上述面板迁移与验证完成后再进行后续评审；本次规划修订不归档 `add-spec-checks`。
