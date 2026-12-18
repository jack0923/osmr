# Proposal

## Why

审阅 OpenSpec 项目时,文档散落在 `specs/`、`changes/<name>/`、`archive/` 多层目录中。目录树已支持层级展开/折叠、仅展示含文档的目录并虚拟滚动,但所有条目仍作为普通文档树混排,用户无法分辨哪些是主规格、哪些是在途变更或已归档工件;且这些由工具生成、受版本管理的文档不应被随手编辑(YAML 已固定只读,OpenSpec 工件尚未收紧)。识别项目结构、提供工件间导航并落地只读界限,是"聚焦审阅"的必要基础。

## What Changes

- **项目识别**:工作区内存在 `openspec/` 目录结构(以 `openspec/config.yaml` 为标志)时进入增强视图;没有则该文件夹沿用通用 Markdown 浏览(双模式)。
- **工件类型标识与分组**:在现有层级目录树与虚拟滚动之上,目录树对 `openspec/specs/`(主规格)、`openspec/changes/<name>/`(在途变更,含 proposal / design / tasks / delta specs)、`changes/archive/`(已归档)分组呈现,并标注工件类型(spec / proposal / design / tasks / config)。
- **新增 `artifact-navigation` 能力**:proposal 中声明的 capability 与规格路径可在文档间跳转(变更 delta ↔ 主规格、proposal ↔ 其 delta);维护前进/后退历史与最近打开列表,支撑跨文档审阅。
- **只读界限落地**:YAML 已由后端固定拒绝编辑会话;本 change 将只读界限扩展到 OpenSpec 工件(上述 `openspec/` 结构内的 Markdown 文档),建立编辑会话时拒绝并新增专用错误码,界面不显示编辑入口;普通 `.md` 的编辑行为不变。
- 本 change 不改变扫描的文件收集规则(沿用 C1 之后的 Markdown + YAML 白名单)。

## Capabilities

### New Capabilities

- `artifact-navigation`:OpenSpec 工件之间的引用跳转、前进/后退历史与最近打开列表。

### Modified Capabilities

- `workspace-scanning`:树输必须标识 OpenSpec 工件类型与分组(扫描/树数据新增工件元数据)。
- `editing-sessions`:OpenSpec 工件只读——拒绝建立编辑会话(延续 YAML 既有只读),错误码与前端入口同步收紧。

## Impact

- 后端:`src-tauri/src/scan.rs`(树条目工件元数据可选)、`security/` 或 `commands/document.rs`(begin_edit 只读守卫)、`src-tauri/src/error.rs`(只读工件错误码——新增枚举值属实现细节,规格只约定拒绝行为)。
- 前端:目录树分组与标注、编辑入口显隐逻辑、导航状态管理(历史/最近)、工件跳转解析。
- 测试:`tests/workspace-scan.test.tsx`(工件标注)、编辑会话拒绝用例、导航跳转用例。
- 依赖:`yaml-support` 已落地(YAML 已作为文档条目收集并固定只读);导航需能打开 YAML 工件。