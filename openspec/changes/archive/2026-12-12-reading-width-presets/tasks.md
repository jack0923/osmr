# Tasks

## 1. 宽度偏好存取

- [x] 1.1 新增 `src/features/settings/readingWidth.ts`：定义 `ReadingWidth`（comfortable / wide / full）、默认值、存储键 `osmr.reading-width.v1`、版本化形状与读取/保存/校验函数；读取失败、损坏或非法值静默回退「舒适」，保存失败返回失败但不抛错。验证：新增 `tests/reading-width.test.ts`，覆盖默认值、合法读写、版本不符、非法枚举、损坏 JSON 与存储抛错。
- [x] 1.2 新增 `src/features/settings/useReadingWidth.tsx`：`ReadingWidthProvider` 挂载时读取一次，暴露 `{ width, setWidth }`；`setWidth` 立即更新内存状态并尝试保存；在 `src/main.tsx` 中与 `AppearanceProvider` 并列包裹 `App`。验证：新增 `tests/reading-width-hook.test.tsx`，覆盖初始值来自存储、切换后写入存储、写入失败时状态仍更新，以及卸载重挂后会话内选择不丢失。

## 2. 标题区宽度控件

- [x] 2.1 新增 `src/components/ReadingWidthControl.tsx`：原生按钮组，容器 `role="group"` 且 `aria-label="阅读宽度"`，三个按钮「舒适」「较宽」「全宽」，当前档位 `aria-pressed="true"`，点击回调返回档位；不引入自定义键盘处理。验证：新增组件测试，断言按钮文案、选中态、点击回调与键盘可聚焦。
- [x] 2.2 在 `src/styles/app.css` 增加 `.reading-width-control` 与 `.reading-width-option` 样式：紧凑分段按钮、选中态用主色角色、悬停与 `:focus-visible` 清晰、可点击区域使用 pointer，只引用 `--role-*` 语义 token。验证：`tests/visual-style.test.ts` 的裸色检查与 eslint 通过。

## 3. DocumentView 集成与宽度规则

- [x] 3.1 在 `DocumentView` 中通过 `useReadingWidth` context 接入宽度状态：根节点设置 `data-reading-width`；仅在 `mode === "readonly" && doc.kind === "markdown"` 时于 `.document-actions` 最前渲染宽度控件；切换档位写入 provider。为现有 `DocumentView` 测试与 `last-document-restore.test.tsx` 的 render helper 包裹 `ReadingWidthProvider`。验证：新增 `tests/reading-width-view.test.tsx`，断言 Markdown 只读显示控件、YAML 与编辑模式不显示、点击后 `data-reading-width` 与存储值同步。
- [x] 3.2 实现切换宽度的阅读锚点保持：点击时记录滚动容器内首个可见直接子元素相对容器顶边的偏移，`useLayoutEffect` 在新宽度渲染后按差值调整 `scrollTop`；点击当前档位不产生任何更新。验证：在 `tests/reading-width-view.test.tsx` 中桩 `getBoundingClientRect`，断言 `scrollTop` 按差值修正、文档顶部不产生偏移；并在 dev 实例人工确认无跳走。
- [x] 3.3 在 `src/styles/app.css` 落实三档宽度与 YAML 全宽：`.document-view` 默认 `--reading-width: min(820px, calc(100% - 56px))`，`[data-reading-width="wide"]` 为 `min(1120px, calc(100% - 56px))`，`[data-reading-width="full"]` 为 `calc(100% - 56px)`；Markdown 纸面 `width: var(--reading-width)`；YAML 纸面固定 `calc(100% - 56px)`；`@media (max-width: 980px)` 将所有档位与 YAML 统一覆盖为 `calc(100% - 36px)`，选择器显式包含 `[data-reading-width]` 以保证覆盖。验证：更新 `tests/visual-style.test.ts`，断言三档声明、较宽上限大于舒适、YAML 全宽与窄窗覆盖。
- [x] 3.4 确认宽度变更无过渡动画、无横向溢出；验证：`npx vitest run tests/reading-width.test.ts tests/reading-width-hook.test.tsx tests/reading-width-view.test.tsx tests/visual-style.test.ts` 全部通过。

## 4. 集成验证

- [x] 4.1 运行 `npm run verify:quick`，确认前端切片（typecheck、前端测试、eslint）全部通过；失败项修复后重跑。
- [x] 4.2 用 `WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev` 启动 dev 实例，人工验证：Markdown 三档切换即时生效且有选中态、切换中阅读位置不跳走、窄窗无横向溢出、YAML 固定全宽且无控件、编辑模式无控件、重启后保持上次档位；验证完毕结束 dev 进程。

## Workflow follow-up

- 实现完成并通过 `npm run verify:quick` 后，按项目流程归档 `reading-width-presets`。
- 归档后确认 `visual-style` 与新建的 `reading-width` 主规格已更新。