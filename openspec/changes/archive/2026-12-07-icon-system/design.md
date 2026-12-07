# Design

## Context

- 现状：功能图标是 JSX 内联 Unicode 字符（× ↑ ↓ ◌ ▸ ▾），统一挂 `.icon-button`（28×28、圆角、hover/disabled 样式已齐，app.css）；spinner 为 `.spinner` class + spin 关键帧动画；字符字形随用户字体渲染，字体切换即走样。
- 约束：克制原则（依赖面最小、不铺张罗列）；React 19 + Vite 7；CSP（`img-src 'self' blob:`）不影响内联 SVG；前端测试位于 `tests/`（jsdom + vitest），已核查无测试断言 Unicode 字符本身，按钮定位均走 aria-label。
- 协调：在途 change「workspace-persistence」会新增最近工作区列表 UI（含移除按钮等新图标）。已定实施顺序：本 change 先行落地并归档，使 `ui-icons` 成为主规格约束；对方新增 UI 图标直接按主规格执行，不重复 Unicode 字符图标。

## Goals / Non-Goals

**Goals:**

- 图标渲染与用户字体选择解耦，任意字体选择下观感一致。
- 按钮语义与可访问性完全不变（aria-label/title/disabled 逐一保留）。
- 依赖面只新增一个：lucide-react，按名导入摇树。

**Non-Goals:**

- 不建图标封装层，使用点直接按名导入。
- 不图标化现有文字按钮（打开文件夹、刷新、编辑、保存等继续用文字）。
- 不改品牌标记 `M↓`、不改应用图标（src-tauri/icons）、不改树文件节点 `·`。

## Decisions

1. **选 lucide-react 而非其他库/自绘**
   - 自绘内联 SVG：0 依赖，但需自建并长期维护 path 素材；用户已明确选择成熟库路线——放弃。
   - react-icons（聚合库）：一个依赖携带十几个图标集合，可选集合过多与克制原则相悖，包体更大——放弃。
   - @tabler/icons-react：默认笔触偏粗（stroke 2），需逐图标下调；lucide 用 `strokeWidth=1.5` 起步即贴合现状细线气质——放弃。
   - 选定 lucide-react：单一图标集、ISC 许可、按名导入可摇树、React 19 兼容、`size`/`strokeWidth` props 直接承载统一视觉参数。

2. **视觉参数分两档**：图标按钮统一 size=16、strokeWidth=1.5，与现状 15px 字符的细线观感衔接；空态大图（`.empty-glyph`）统一约 36px、strokeWidth=1.5，沿用现有 color/opacity/spin 动画与 `.empty-error` 的 danger 配色 class——`.empty-glyph` 上的 font-size/font-family 声明随替换自然失效（保留在小改任务中确认，不必专门清理）。具体大图尺寸以 dev 观感微调为准。`strokeLinecap`/`strokeLinejoin` 用库默认（round）。使用点直接写参数，不建封装——封装所防的"参数漂移"由 ui-icons spec 与 review 兜底，现阶段没有复用它处的需求，不为"未来可能"加抽象。

3. **图标映射**（覆盖全部使用点）：
   - 关闭 `×` → `X`：App 错误/通知横幅（2 处）、FindBar、SettingsDialog（2 处）
   - 查找上/下 `↑↓` → `ArrowUp`/`ArrowDown`：FindBar
   - 目录折叠 `▸▾` → `ChevronRight`/`ChevronDown`：WorkspaceTree
   - spinner `◌` → `LoaderCircle`：App 扫描状态（沿用 `.spinner` 的 1.1s spin 动画）
   - 空态六 kind（`.empty-glyph`，约 36px 大图，沿用各 kind 现有配色与动画 class）：
     - welcome `◍` → `Circle`
     - scanning/loading `◌` → `LoaderCircle`（沿用 `.empty-scanning/.empty-loading` 的 2.2s spin 动画）
     - empty `∅` → `Files`
     - error `!` → `CircleAlert`（沿用 `.empty-error` 的 danger 配色；原 mono 字体 32px 的特殊款随替换失效）
     - prompt `▸` → `ChevronRight`
   - 下拉触发箭头 `▾` → `ChevronDown`：FontPicker 字体选择器（12px，沿用 `.font-picker-chevron` 容器）
   - 树文件节点 `·`、品牌 `M↓` 按 Non-Goals 保留文本。

4. **可访问性不变式**：SVG 统一 `aria-hidden="true"`；按钮的 aria-label/title/disabled 与现状逐一对应、不做任何改动。本次图标均为装饰性、按钮已有可访问名称，无新增 aria 语义需求。

5. **安装与版本**：`npm install lucide-react`，版本按 package.json 现有惯例（`^`）；安装失败（网络超时/错误）立即停手并报告，不换镜像（遵循全局网络约定）。

## Risks / Trade-offs

- [新增外部依赖且安装需网络] → 安装失败按全局约定报告用户；lockfile 保证可重复构建。
- [图标与文字按钮的视觉协调] → 16px/1.5 是设计起点，实际观感在 dev 模式人工确认；允许仅调整 size/strokeWidth 参数层，不改 spec。
- [细线图标在 16px 下的辨识度] → 若过细可局部上调 strokeWidth 至 1.75，仍属统一参数内的调整。
- [包体增量] → 十余个图标摇树后约数 KB；`verify:quick` 前端切片覆盖；本次不碰扫描/渲染热路径，不触发 release 性能测试。
- [测试意外依赖字符渲染] → 已核查现有测试无 Unicode 字符断言；替换后按钮可访问名称不变，测试无需改动。

## Migration Plan

无数据迁移。一次提交内完成全部替换；回滚即 revert 该提交。纯前端 UI 层改动，无跨版本兼容问题。

## Open Questions

无——设计决策均已在探索阶段拍板；16px/1.5 的最终观感属实施期确认项，不改变 spec 与任务划分。