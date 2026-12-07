# Tasks

## 1. CSS 光标规则集中落地

- [x] 1.1 盘点 `src/styles/app.css` 全部现有 `cursor` 规则(pointer 与禁用态 default),对照 spec 三层语义确认归属,记录任何与语义不符的规则;验证:`grep -n "cursor" src/styles/app.css` 清单与设计决策一致、无不符规则
- [x] 1.2 在 app.css 集中新增"光标语义"规则块:只读阅读容器(`.markdown-body`、`.yaml-view-body` 及其文本区、编辑模式的 `.preview-body`)统一 `cursor: default`;`.markdown-body a` 显式 `cursor: pointer`;`.cm-content` 显式 `cursor: text`,CodeMirror 行号 gutter 等非可编辑部分回落 default;验证:规则块存在且 2.1 的锚点断言通过
- [x] 1.3 复核禁用态规则全部为 `default`,清理任何 `not-allowed` 或异常光标值;验证:`grep -nE "not-allowed|wait|crosshair|help|move" src/styles/app.css` 无结果

## 2. 防漂移测试

- [x] 2.1 在 `tests/visual-style.test.ts` 增加光标断言:app.css 中出现的光标值只允许 `default | pointer | text`;`cursor: text` 不得出现在 `:disabled` 块或只读阅读容器块;锚点断言(阅读容器声明 default、链接声明 pointer、编辑区声明 text)防规则被静默删除;验证:`npx vitest run tests/visual-style.test.ts` 通过
- [x] 2.2 做一次破坏性自检:临时在 app.css 插入 `cursor: not-allowed`(或删除锚点规则),确认测试确实失败,随后还原;验证:改动被测试捕获、还原后测试归绿

## 3. Dev 模式人工核验与门禁

- [x] 3.1 `npm run tauri dev` 人工核验:只读正文/标题/代码/YAML 源码悬停为箭头;链接、按钮、目录树行为 pointer;编辑模式源文本区为文本光标、预览区与行号 gutter 为箭头;禁用按钮为箭头;查找与设置输入框为文本光标;切换明暗主题后光标语义不变;界面框架文字(标题、路径、徽标、侧栏、提示等)无法拖选,阅读内容与输入框可拖选;阅读区选区为柔和中性色反相;点击文档路径复制并出现"已复制"提示;验证:用户在桌面确认各项表现,无闪烁或过渡异常
- [x] 3.2 提交前运行 `npm run verify:quick`(前端切片),typecheck、前端测试与 eslint 全部通过方可提交;验证:命令退出码为 0

## 4. 文字选择范围、选区反色与复制入口

- [x] 4.1 app.css 选择范围分层:`html` 全局 `user-select: none`;阅读容器(`.markdown-body`、`.yaml-view-body`、`.yaml-text`、`.preview-body`)、编辑源文本(`.editor-pane .cm-content`)与 `input`/`textarea` 显式 `user-select: text`;验证:4.3 的断言通过且 dev 中非阅读区无法拖选
- [x] 4.2 app.css 新增 `::selection` 反色:底色 `var(--role-text-soft)`、文字 `var(--role-canvas)`(中性墨色反相,不使用主色或提示色),深浅主题随 token 自动对调;验证:dev 中选区为柔和中性反相、文字清晰,无默认高饱和蓝或主色
- [x] 4.3 在 `tests/visual-style.test.ts` 增加锚点断言:全局 `user-select: none`、内容区与控件 `user-select: text`、`::selection` 必须引用主色家族 token;验证:`npx vitest run tests/visual-style.test.ts` 通过
- [x] 4.4 新增 `src/lib/clipboard.ts`(Clipboard API 优先、`execCommand` 回退)并把文档路径改为点击复制按钮:复制显示文本,成功/失败以轻量徽标提示并自动消失;验证:新增 `tests/copy-path.test.tsx` 覆盖成功与失败路径且通过
- [x] 4.5 重跑 `npm run verify:quick`(含新增测试)全绿;验证:命令退出码为 0

## Workflow follow-up

- 实现并在 dev 模式核验完成后,用 openspec 归档本 change 并同步 visual-style 主规格