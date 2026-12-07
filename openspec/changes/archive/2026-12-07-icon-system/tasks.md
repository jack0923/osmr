# Tasks

## 1. 依赖安装

- [x] 1.1 安装 lucide-react（`npm install lucide-react`，版本按 `^` 惯例）；验证：安装成功、package.json 与 lockfile 同步更新。安装遇网络超时/错误即停并报告，不换镜像。

## 2. 图标替换（按设计映射表，全部 size=16、strokeWidth=1.5、aria-hidden="true"）

- [x] 2.1 `App.tsx`：错误/通知横幅关闭 `×`→`X`（2 处）、扫描 spinner `◌`→`LoaderCircle`（沿用 `.spinner` 动画）；验证：dev 模式横幅与扫描状态观感与现状一致，按钮 aria-label 不变。
- [x] 2.2 `FindBar.tsx`：`×↑↓`→`X`/`ArrowUp`/`ArrowDown`；验证：tests/find.test.ts 通过，dev 模式查找交互正常。
- [x] 2.3 `SettingsDialog.tsx`：关闭 `×`→`X`（2 处）；验证：tests/settings.test.tsx 通过。
- [x] 2.4 `WorkspaceTree.tsx`：目录折叠 `▸▾`→`ChevronRight`/`ChevronDown`，文件节点 `·` 保持文本；验证：tests/tree.test.ts 通过，展开/收起与现状一致。
- [x] 2.5 `EmptyState.tsx`：GLYPHS 六 kind 全量替换——welcome `◍`→`Circle`、scanning/loading `◌`→`LoaderCircle`（沿用 `.empty-scanning`/`.empty-loading` 的 spin 动画）、empty `∅`→`Files`、error `!`→`CircleAlert`（沿用 `.empty-error` 配色，mono 字体特款随替换失效）、prompt `▸`→`ChevronRight`；大图约 36px、strokeWidth 1.5；验证：tests/mode.test.tsx（空态相关）通过。

## 3. 样式与可访问性收尾

- [x] 3.1 `app.css`：确认 `.icon-button` 内 svg 居中（必要时加 `svg { display: block; }`）；`.empty-glyph` 的 font-size/font-family 声明随替换失效，保留 color/opacity/spin 与 `.empty-error` 配色；不动既有类名体系；验证：dev 模式按钮图标居中、空态大图观感协调，hover/disabled 样式与现状一致。
- [x] 3.2 全局核对替换点 svg 均带 aria-hidden="true"、按钮可访问名称逐一对应现状；验证：grep 抽查 + `npm run test` 全绿（现有测试均走可访问名称，应无改动）。101 个测试全部通过。
- [x] 3.3 检索残留：grep `src/` 确认无 Unicode 功能图标字符遗留（白名单：`·`、品牌 `M↓`、文档内容相关）；验证：grep 输出仅剩白名单命中。

## 4. 质量门禁

- [x] 4.1 运行 `npm run verify:quick`（本次改动命中前端切片：typecheck → 前端测试 → eslint）全部通过。
- [x] 4.2 运行 `npm run build`（Vite 生产构建）通过，确认 lucide-react 摇树导入无构建错误。

## Workflow follow-up

- 实施完成后按项目 OpenSpec 流程 review 并归档（openspec-archive-change），delta 合并后 `ui-icons` 能力正式生效。