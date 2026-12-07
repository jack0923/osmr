# Tasks

## 1. 语义 token 层

- [x] 1.1 在 `src/styles/app.css` 的 `:root` 与暗色块中增加角色别名（primary / notice / danger / text / canvas / surface / surface-muted / line 及 strong / soft 变体），先映射到现有家族 token，并注明“主题块只能覆盖 token”；用 `npm run tauri dev` 检查浅色与深色外观与改动前一致
- [x] 1.2 把组件中的裸色值收进 token：品牌标记与主按钮的反白文字、弹窗遮罩、弹窗阴影；用 `rg -n "#[0-9a-fA-F]{3,8}|rgba?\(" src/styles/app.css` 确认只剩 token 定义或显式白名单，并在 dev 中目视确认颜色不变
- [x] 1.3 组件规则改用角色 token，家族 token 只保留在角色别名定义中；用 `rg "var\(--(jade|amber|danger|ink|paper|surface|line)" src/` 确认只命中 token 定义与别名，并在 dev 中目视确认外观不变

## 2. 防漂移检查

- [x] 2.1 新增 `tests/visual-style.test.ts` 的 token 解析与对比度检查：从 `app.css` 提取浅色与暗色 token，断言正文、链接与主要界面文字对比度不低于 4.5:1，辅助文字不低于 3:1；运行 `npx vitest run tests/visual-style.test.ts` 通过
- [x] 2.2 在同一测试文件加入裸色值扫描：`src/**/*.css` 与 `src/**/*.tsx` 的 token 定义块之外不得出现 hex、`rgb()`、`rgba()`；测试通过，并在临时加入裸色值样例时能报错
- [x] 2.3 加入阅读排版守卫：正文行高为无单位值且明显大于 1，纸面宽度使用带像素上限的 `min()` 或 `max-width`，窄窗规则保留内边距；运行同一测试文件通过
- [x] 2.4 加入交互呈现检查：`:focus-visible` 使用主色角色并保留可见轮廓，`prefers-reduced-motion: reduce` 覆盖动画与过渡；运行同一测试文件通过
- [x] 2.5 加入角色引用检查：组件规则不得直接使用 `--jade`、`--amber`、`--danger`、`--ink`、`--paper`、`--surface`、`--line` 等家族 token，只允许出现在 token 定义与角色别名中；运行同一测试文件通过
- [x] 2.6 加入主题块约束检查：暗色块与未来的 `data-theme` 块只包含 custom properties，不包含组件选择器或排版属性；测试通过，并在主题块加入非 token 规则时能报错

## 3. 集成与验证

- [x] 3.1 运行 `npm run verify:quick`（前端切片：typecheck → 前端测试 → eslint），确认全部通过
- [x] 3.2 用 `npm run tauri dev` 在浅色与深色下检查阅读纸面、主按钮与链接、编辑 / 未保存 / 查找高亮、错误提示、弹窗、键盘焦点与减少动态效果，确认外观与改动前一致且 token 正常解析
- [x] 3.3 复核 `proposal.md` 的默认风格基线与实际 token 一致；如有调整则更新基线，并运行 `openspec validate visual-style --strict` 通过

## 4. 瞬态反馈

- [x] 4.1 新增可复用的延迟忙碌状态（约 150–200ms），并让内容切换流程在忙碌期间保留当前内容；短时操作不显示加载指示
- [x] 4.2 调整内容切换的加载呈现：无当前内容时延迟后显示轻量加载；有当前内容时只保留内容并用 `aria-busy` 表达忙碌，不整页替换
- [x] 4.3 新增 `tests/document-loading.test.tsx`：用假定时器与延迟 Promise 验证快速操作不出现加载指示、不替换内容；慢速操作才出现轻量反馈；连续操作不闪烁
- [x] 4.4 运行 `npx vitest run tests/document-loading.test.tsx` 与 `npm run verify:quick`，确认通过

## Workflow follow-up

- 实现与验证完成后归档 change，确认主规格生成 7 条 `visual-style` 要求。
- 归档后复核 `openspec/specs/visual-style/spec.md` 的 Purpose 与要求完整。