# Tasks

## 1. 后端:扩展名与扫描收集

- [x] 1.1 在 `path_guard` 增加 `is_content_extension`(md/markdown/yml/yaml,大小写不敏感)与 `content_kind`,保留 `is_markdown_extension` 仅用于渲染/编辑;验证:新增 path_guard 单元测试并通过 `cargo test`
- [x] 1.2 `scan.rs` 改用 `is_content_extension` 收集 YAML 常规文件,计数与批次语义不变;验证:扩展 `src-tauri/tests/scan.rs` 覆盖"yaml 文件出现在树中且计入 files_found、非支持扩展仍被跳过",`cargo test` 通过
- [x] 1.3 确认 `commands/workspace.rs` 事件口径对 yaml 无差异化处理(事件与计数随收集规则自然覆盖);验证:scan.rs 集成测试断言 finished 事件的 files_found 含 yaml

## 2. 后端:读取白名单与内容类型

- [x] 2.1 `commands/document.rs` 的扩展名校验改用 `is_content_extension`,并在 `DocumentContent` 增加 `kind` 字段(由 `content_kind` 推导,序列化为 camelCase);验证:更新 `src-tauri/tests/scan.rs` 或新增 document 集成测试——读取 `.yaml` 返回 `kind: "yaml"`,读取 `.md` 返回 `kind: "markdown"`,`cargo test` 通过
- [x] 2.2 非白名单扩展(如 `.txt`)读取仍返回 UNSUPPORTED_MEDIA_TYPE,YAML 复用 64 MiB 上限与 UTF-8 解码(无新增分支);验证:集成测试断言拒绝场景错误码不变

## 3. 前端:YAML 只读视图与查找

- [x] 3.1 `src/types/ipc.ts` 的 `DocumentContent` 增加 `kind` 字段,`DocumentView` 按 `kind === "yaml"` 分流到 `YamlView`;验证:`npm run typecheck` 与现有 79 项测试通过
- [x] 3.2 新增 `YamlView` 组件:内容仅经文本节点输出(不设 innerHTML)、显示行号、行级高亮区分键/值/注释,保持原文顺序;验证:新增 `tests/yaml-view.test.tsx`——含 `<script>` 文本的 YAML 按字面显示且不产生元素(`npm test` 通过)
- [x] 3.3 引入 `yaml` npm 包仅做合法性校验,解析失败显示错误提示且原文完整可读;验证:yaml-view 测试覆盖"非法 YAML 显示提示 + 原文字面可见"
- [x] 3.4 查找覆盖 YAML 视图:复用 `collectTextNodeMatches`,作用域标签为"YAML 文本";验证:新增 yaml-view 测试覆盖 YAML 视图作用域中匹配、计数与导航
- [x] 3.5 样式遵循克制原则:配色与现有视图一致、不新增装饰性组件;验证:`npm run lint` 无报错,本次改动文件全部通过 prettier(仓库另有历史遗留的 repo 级 prettier 漂移,不在本 change 范围)
- [x] 3.6 README 的能力说明补充一句 YAML 支持(如"支持 `.md`/`.markdown`/`.yml`/`.yaml`");验证:README 表述与新行为一致,无死链

## 4. 集成门禁

- [x] 4.1 运行 `npm run verify` 全量通过(typescript、79+ 测试、Vite 构建、cargo fmt/clippy/test 与性能预算);验证:命令退出码为 0
- [x] 4.2 手动冒烟:打开含 OpenSpec 项目的文件夹,确认 config.yaml 等 YAML 出现在目录树、点击后显示只读 YAML 视图、查找可用、无编辑入口;验证:与 yaml-viewing 规格的四个 Requirement 逐一对照(dev 模式验证,渲染最终采用不换行+横向滚动、行号列 sticky)

## Workflow follow-up

- 实现与验证完成后,经评审确认无误再走 archive 流程归档本 change。