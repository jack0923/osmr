# Proposal

## Why

应用的基础 UI 控件目前全部手写：4 份互相复制的 dialog 焦点陷阱、自写 combobox（缺 `aria-activedescendant` 等），行为层语义已经开始漂移，而这类正确性肉眼不可见、几乎无测试覆盖。即将到来的标注与项目视图会成倍引入弹层、菜单类"交互困难"控件，手写成本超线性增长。现在建立组件基线，是在漂移扩大前用最小代价定下规则。

## What Changes

- **引入无头行为库 Radix（选型结论）**：仅用于行为层（dialog、menu、popover、combobox、toast 等交互困难型控件），不引入任何自带视觉样式。按钮、输入框等语义完整的原生控件**保持原生 + 既有 token CSS，不入库**。
  - 选型依据：`@base-ui-components/react` 当前为 1.0.0-rc.0（未稳定），与"防漂移"产品基调矛盾；Radix 经典包全部稳定且 peer 依赖明确支持 React 19。Base UI 1.0 出稳定版后再评估（与 Radix 同一团队血脉，切换成本被限制在 provider 层）。
- **新增能力 spec `ui-component-baseline`**：固化上述基线规则——原生控件不入库、新增交互困难型控件必须建在无头原语上、原语必须接入 `--role-*` token、`visual-style` 全部约束对库组件一体生效。
- **全局屏蔽所有原生右键菜单**：应用内任何位置（含输入框与编辑器）不再出现 WebView2 原生菜单，右键行为一律由应用自有菜单体系提供。
- **toast 试点**：新增统一全局 toast 服务（Radix Toast + token 样式），将文档路径复制后的"已复制 / 复制失败"inline badge（`DocumentView.tsx` 的 `copyFeedback`）替换为 toast 呈现。
- **目录树右键菜单**：文件行提供"复制文件名"、目录行提供"复制目录名"，复制反馈走统一 toast。
- **阅读区右键菜单替代原生菜单**，克制清单：
  - 阅读态：复制、全选；
  - 编辑态（CodeMirror）：剪切、复制、粘贴、全选。
- **既有手写 dialog / combobox 不在本次迁移范围**，保持现状；后续新增控件自然落入基线规则。

## Capabilities

### New Capabilities

- `ui-component-baseline`: 基础 UI 控件实现基线与应用内上下文菜单体系——原生控件保持原生、交互困难型控件统一建在无头行为库上、原生右键菜单全局屏蔽、上下文菜单克制且语义正确、瞬态反馈统一走 toast 服务。

### Modified Capabilities

（无——`visual-style`、`cursor-semantics` 等既有约束不被削弱，本能力在其上叠加实现规则，不修改其 requirement。）

## Impact

- **依赖**：新增 `@radix-ui/react-toast`（1.3.3）、`@radix-ui/react-context-menu`（2.4.3），均为稳定版、React 19 peer 支持。
- **代码**：
  - `src/main.tsx`：全局 `contextmenu` 屏蔽；
  - `src/components/DocumentView.tsx`：删除 `copyFeedback` 状态与 inline badge，改调 toast 服务；
  - `src/components/WorkspaceTree.tsx`：树行接右键菜单；
  - `src/components/MarkdownEditor.tsx` / 阅读视图：阅读区右键菜单（含 CodeMirror 编辑态命令分发）；
  - 新增：全局 Toast 服务与菜单组件（`src/components/ui/` 或等价目录）。
- **测试**：toast 服务、两个右键菜单的交互与语义、全局屏蔽生效；前端切片全绿（`npm run verify:quick`）。
- **行为面**：原生右键菜单从所有位置消失属有意为之，用户可预期；键盘快捷键（Ctrl+C/V/X 等）不受影响。