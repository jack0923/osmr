# Proposal

## Why

应用的按钮、对话框、tab、下拉、toast 等控件已经出现手写实现、Radix 原语与自建 CSS 类并存的局面，样式与状态约定分散在 `src/styles/app.css`；新增界面容易各自复制一份样式或写死颜色、间距，交互语义与视觉也会逐渐漂移。shadcn/ui 提供可直接内化的源码组件与成熟的 Radix 行为原语，适合在不改变现有"暖纸 + 墨玉 + 琥珀"视觉风格的前提下，把组件行为、主题和变体收敛为全局可控的一套基线。

## What Changes

- **引入 Tailwind CSS v4 + shadcn/ui 组件层**：按 shadcn/ui 约定把官方组件源码内化到 `src/components/ui/`，作为应用交互困难型控件的唯一来源；不引入第二套视觉风格。
- **保留并映射现有主题 token**：将 shadcn 的语义变量一次性映射到既有 `--role-*` 语义 token（主色、提示色、危险色、纸面与浮层层次），明暗主题、字体、圆角与密度全部由全局 token 驱动；现有字段、阅读纸面与排版规则保持不变。
- **建立全局可控面**：
  - 主题 token 只在全局 token 文件中定义一次，所有 shadcn 组件消费同一套映射；
  - 组件变体（variant / size / 状态）集中定义在 `src/components/ui/` 内，业务组件只声明语义变体，不直接写颜色、间距、圆角等样式字面量；
  - 全局调整通过修改 token 或基础组件文件一次生效，组件保留 `className` 与 `data-slot` 等扩展口，但不允许在业务层覆盖成第二套样式。
- **迁移现有手写交互困难型控件**：Dialogs（`ConflictDialog`、`UnsavedChangesDialog`、`SettingsDialog`、`WorkspacePicker`）、`Tabs`、`ToastHost` 与既有上下文菜单样式改用 shadcn/ui 对应组件；外观与交互保持不变。语义完整的原生控件（如 `AiModelPanel` 的原生下拉、输入框）继续渲染原生元素，仅通过统一变体与 token 呈现。
- **固化无硬编码约束**：业务组件不得直接引用第三方 UI 原语或手写一套浮层/菜单样式；新增自动校验阻止颜色、圆角、间距字面量散落在 `components/ui` 之外。
- **新增/调整测试**：覆盖主题 token 映射、组件全局可配置性、无硬编码约束以及迁移后控件原有交互行为。

## Capabilities

### New Capabilities

- `ui-component-kit`: shadcn/ui 组件层的全局契约——主题映射到既有 token、变体集中定义、全局单点可控、业务层无硬编码与唯一组件来源。

### Modified Capabilities

- `ui-component-baseline`: 交互困难型控件统一建在 shadcn/ui（Radix）组件层上；控件视觉出自 `--role-*` token 与统一组件变体体系，而非分散的 CSS 类。

## Impact

- **依赖**：新增 Tailwind CSS v4（含 Vite 插件）、shadcn/ui 所需的 Radix 原语包、`class-variance-authority`、`clsx`、`tailwind-merge` 等；现有 Radix 包可复用或由对应 shadcn 组件统一管理。
- **配置**：`vite.config.ts`、`tsconfig.json`（路径别名）、`components.json`、全局样式入口。
- **代码**：
  - 新增 `src/components/ui/` 与全局 token/主题映射文件；
  - 迁移 `src/components/` 下上述对话框、tabs、toast、上下文菜单与相关业务组件；
  - `src/styles/app.css` 收敛组件重复样式，token 定义保持兼容；
  - 既有 `tests/` 中受影响的组件测试与新增约束测试。
- **视觉与行为**：不改变既有视觉风格、主题切换、阅读排版与键盘/辅助技术语义；用户可感知的只有交互细节与无障碍行为按 shadcn/ui 基线保持一致。
