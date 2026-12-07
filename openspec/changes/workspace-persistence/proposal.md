# Proposal

## Why

工作区目前是纯内存态：打开即存在、关窗即蒸发，每次启动都必须手动重新选择文件夹；工作区私有数据（如项目级排除记录）散落在前端 localStorage 里，不成体系。需要一个持久化的工作区实体——记住上次工作区、支持快速切换，并为未来多种关联数据提供统一容器。

## What Changes

- 应用数据目录新增持久化存储：工作区注册表（最近列表，MRU 序，上限 10 条）+ 每工作区一份 namespaced 数据文件（键 = 规范化绝对路径的哈希；单个 namespace 写有大小上限，读时校验版本）。
- 打开工作区成功即写入注册表（更新 last 与 MRU 序），而非窗口关闭时写——与看门狗强杀场景兼容。
- 启动时自动恢复最近一条仍存在的工作区：复用既有 open_workspace 流程（监听与扫描照常），恢复失败（路径已不在/不可访问）时安静回退到空状态，不阻塞启动。
- 空状态与切换入口展示最近工作区列表：残留条目标记"路径已不在"，可一键移除。
- 项目级排除记录迁入新存储层：`open_workspace` 不再由前端传入 `exclude_patterns`，改为 Rust 端从当前工作区数据文件解析（无记录时用内置预设）；现有 localStorage 模块（`scanExclusionPresets` / `scanExclusionStorage`）被 Rust 侧取代。
- 新增免引导的通用数据命令：`get_workspace_data(key, namespace)` / `set_workspace_data(key, namespace, value)`——未来每增加一种关联数据（编辑历史、星标、书签等）只需新增一个 namespace，不动存储层与命令面。
- 恢复最后打开的文档（数据层的第一个消费方）：成功打开文档即把相对路径写入 `last-document` namespace；启动自动恢复工作区成功后连带打开该文档，文档已不在时安静回到待选页；手动打开工作区不触发连带。
- 本 change 不提供排除规则的编辑 UI（写入方仍留给后续 change，届时只需调用 set 命令）。

## Capabilities

### New Capabilities

- `workspace-persistence`: 工作区的持久化实体——最近工作区注册表、启动自动恢复、每工作区异类关联数据的统一存取与校验限制。

### Modified Capabilities

- `security-permissions`: 命令白名单需求扩展——纳入工作区注册表读取与条目移除、工作区数据 get/set 命令；数据读写命令仅作用于当前或已登记的授权工作区，路径越界沿用既有 OUTSIDE_WORKSPACE 契约。

## Impact

- `src-tauri/`：新增 persistence 模块（存储布局、注册表与 namespace 读写、命令实现）；`commands/workspace.rs` 与 `state.rs` 调整（排除规则改由 open_workspace 从存储解析）；`lib.rs` 注册新命令；`error.rs` 新增存储相关错误码。
- `src/`：`api/commands.ts` 新命令封装、`useWorkspace.ts` 移除排除规则传参；新增最近工作区列表组件与启动恢复逻辑；移除 `scanExclusionPresets.ts` / `scanExclusionStorage.ts` 及其测试（预设常量与存储校验下移 Rust）。
- 测试：Rust 侧存储读写/校验/大小上限/注册表 MRU/恢复失败兜底；前端恢复流程与最近列表交互用例。
- 依赖：无新增外部依赖（复用 Tauri 提供的 app data dir 与既有 serde）。
- 与 `workspace-watching` 的协调：`state.scan_exclude` 的设置来源从"前端传入"变为"open_workspace 从存储解析"，监听过滤与扫描共用同一份规则的前提不变。