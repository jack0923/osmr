# Tasks

## 1. 纯前端规则配置、模型解析与检查引擎

- [x] 1.1 新增 `src/lib/specChecksConfig.ts`：集中定义 `CHECKS`（SL001–SL023 的严重级别、中文标题与消息模板）、`AMBIGUITY_TERMS`、`UNBOUNDED_QUANTIFIERS`、`SEVERITY_LABELS`、`CheckId`/`CheckSeverity` 类型与 `formatCheckMessage`；保持无 Tauri/API 导入。验证：新增 `tests/spec-checks-config.test.ts` 断言规则完整、严重级别正确、消息占位符格式化与词表内容，并静态检查模块纯导入边界。

- [x] 1.2 新增 `src/lib/openSpecRepo.ts`：从扫描 `TreeEntry[]` 识别 `openspec/` 前缀并筛选主规格与活动/归档变更的 `proposal.md`、`tasks.md`、`specs/<cap>/spec.md` 路径，按路径内容构建 `OpenSpecRepo` 模型（支持大小写不敏感文件名与直接打开 `openspec` 目录）。验证：新增 `tests/open-spec-repo.test.ts` 覆盖路径筛选、前缀识别、归档标记、capability 提取与忽略无关文件。

- [x] 1.3 新增 `src/lib/specChecks.ts`：移植 SL001–SL023 全部规则（结构/一致性/语言），实现默认跳过归档、SL003 的 ADDED 例外、SL010 Unicode 规范化、SL011 完整/去日期前缀引用匹配、SL021 分句模态冲突、SL023 模态子句限定、Requirement 标题仅认 `Requirement:` 前缀与代码块/行内代码忽略；结果携带 `filePath`、位置与标题锚点。验证：新增 `tests/spec-checks.test.ts`，每条规则至少一个触发用例，并覆盖误报防护、归档范围与不依赖 Tauri/API 的纯模块检查。

## 2. 检查数据 hook 与弹窗界面

- [x] 2.1 新增 `src/features/spec-checks/useSpecCheckResults.ts`：工作区扫描完成后并行调用现有 `readDocument` 读取筛选出的 OpenSpec 文件、构建模型并运行引擎；工作区切换/刷新/卸载时取消过期计算并清空旧结果，单文件读取失败容错，提供 `idle/loading/ready/error` 状态。验证：新增 `tests/spec-checks-hook.test.tsx` 使用 mocked `readDocument` 断言只读取相关文件、扫描中不计算、切换工作区丢弃旧结果、结果与错误状态。

- [x] 2.2 新增 `src/components/SpecChecksDialog.tsx`：基于组件层 `Dialog`（`size="checks"` 放大且受视口约束、内部滚动）、`Tabs`、`Input`、`Empty`、`Button` 与 lucide 图标；将全部/错误/警告/提示计数并入标签页并支持级别/文本筛选；按 change/spec 分组渲染严重级别图标与可读文本、规则编号/标题、消息与位置；可跳转条目点击调用导航并关闭弹窗；提供未打开工作区、加载、无问题、无匹配与错误状态。验证：新增 `tests/spec-checks-dialog.test.tsx` 覆盖标签计数、两种筛选、分组、跳转关闭、弹窗尺寸类名、空态与加载态，并确认通过 UI 静态守卫。

- [x] 2.3 集成到 `src/App.tsx`：在工具栏「设置」旁新增 ghost 图标按钮 + Tooltip/aria-label 打开检查弹窗；接入 `useSpecCheckResults`；点击结果通过现有未保存确认守卫与 `doOpenFile` 导航到对应文件并展开目录树。验证：新增/更新 App 集成测试 `tests/app-spec-checks.test.tsx` 断言入口可访问名称、弹窗打开、点击 finding 打开对应文档且关闭弹窗、未保存修改走确认流程。

- [x] 2.4 放大规格检查弹窗：在 `ui-theme.css` 增加 `--dialog-checks-width` / `--dialog-checks-height` token、`dialog-width-checks` 与 `dialog-checks-stable` 视口自适应工具，并在 `Dialog` 组件层新增 `size="checks"`；弹窗改用该尺寸，去掉头部独立统计行。验证：`tests/dialog-stability.test.ts` 断言 token、工具规则与变体类名，`tests/ui-theme.test.ts` 同步组件层工具清单。

- [x] 2.5 全局修复 Tooltip 箭头：在 `src/components/ui/tooltip.tsx` 用带 `data-slot="tooltip-arrow"` 的自定义 SVG 三角箭头替代旋转方形箭头，填充/描边使用 `fill-surface-raised` 与 `stroke-line-strong` 适配 `--role-*` 浅/深色；核对各触发点 `aria-label` 与提示文案一致。验证：`tests/tooltip.test.tsx` 断言箭头尺寸、主题 token 类与不含旧旋转实现，`tests/ui-theme.test.ts` 同步组件层契约。

## 3. 整体验证

- [x] 3.1 运行 `npm run verify:quick`（前端切片：typecheck、vitest、eslint）并修复所有失败；随后运行 `npm run verify`（全量门禁）确认通过。验证：命令退出码为 0 且测试输出包含新增检查相关用例。

- [x] 3.2 在开发环境中启动 `WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev` 或按项目可用方式核对入口与弹窗交互（打开工作区、查看分组/筛选/跳转/空态），验证后结束 dev 进程；如桌面窗口无法人工查看则记录限制与已执行的自动验证。验证：日志确认 Vite 就绪与 dev 实例启动，或如实记录限制。

## Workflow follow-up

- PR 评审与 CI 通过并合并后，按 OpenSpec 流程归档 `add-spec-checks` 并同步 `spec-checks` 主规格。
