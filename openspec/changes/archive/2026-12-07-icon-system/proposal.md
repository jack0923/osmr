# Proposal

## Why

界面功能图标目前是直接写进 JSX 的 Unicode 字符（× ↑ ↓ ◌ ▸ ▾），字形随用户所选字体渲染——font-settings 上线后，切换字体会让图标观感随字体漂移甚至缺字形；且 Unicode 可用符号已见底，后续编辑、设置、文件夹类图标将无从取用。

## What Changes

- 引入 lucide-react 作为唯一图标来源（ISC 许可、24×24 描边风格、按名导入可摇树）。
- 替换全部 Unicode 功能图标：关闭 `×`→X、上一个/下一个 `↑↓`→ArrowUp/ArrowDown、折叠 `▸▾`→ChevronRight/ChevronDown、spinner `◌`→LoaderCircle（保留现有 CSS 旋转动画）。
- 统一视觉参数：尺寸 16、strokeWidth 1.5、currentColor 上色，沿用现有 `.icon-button` 与颜色 token。
- 图标按钮的 aria-label、title、disabled 语义原样保留，SVG 统一标注 aria-hidden。
- 树中文件节点 `·` 保持圆点语义，不借本次扩大图标范围。
- 品牌标记 `M↓` 保持纯文字；应用图标（src-tauri/icons）不纳入本次。

## Capabilities

### New Capabilities

- `ui-icons`: 界面图标的来源与行为约定——图标一律取自统一的图标库、渲染不随用户字体设置变化、图标按钮保持可访问性并延续细线描边的克制视觉。

### Modified Capabilities

无（本次不改变任何现有 spec 描述的功能行为）。

## Impact

- 前端：`FindBar.tsx`、`SettingsDialog.tsx`、`EmptyState.tsx`、`WorkspaceTree.tsx`、`App.tsx`、`styles/app.css`（icon-button 内部对齐微调）。
- 依赖：`package.json` 新增 lucide-react；按名导入摇树，bundle 增加约数 KB。
- Rust 无改动；文档读写行为无变化；CSP 无需调整（内联 SVG 非外部资源）。