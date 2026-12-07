# Tasks

## 1. Rust 存储层

- [x] 1.1 新建 `src-tauri/src/persistence.rs` 骨架：存储目录解析（`app_data_dir`/`mdreader`）、key 派生（SHA-256 规范化绝对路径截断）、原子写原语（temp file + rename）与单一 `Mutex` 串行保护；单元测试以临时目录验证目录创建与写入替换。验证 `cargo test` 通过。
- [x] 1.2 实现 registry 读写：MRU 去重置顶、上限 10 淘汰最旧、条目含展示路径与最近打开时间；单元测试覆盖去重置顶、超限淘汰、读损坏文件容错为空列表。验证 `cargo test` 通过。
- [x] 1.3 实现 data 容器：`{ version, namespaces }` 读写、单 namespace 64KB 上限（超限拒绝且原值保留）、损坏/版本不符读为不存在且不波及全容器；单元测试覆盖上述场景。验证 `cargo test` 通过。
- [x] 1.4 预设排除规则常量平移至 `persistence::presets`（与前端 `scanExclusionPresets.ts` 逐条一致）；单元测试断言预设集合与名称逐条对应。验证 `cargo test` 通过。
- [x] 1.5 `error.rs` 新增存储错误码（写入失败、超限）并保持统一错误形状；验证既有错误形状测试全绿。

## 2. Rust 命令与工作区生命周期

> 本节 2.2 以 workspace-watching 的 task 3.1（`open_workspace` 内监听注册）落地为前置里程碑，在其合并后的函数上做改动；若 watching 尚未落地，则以当前版本为基线，接口形状不得妨碍 watching 后续接入。

- [x] 2.1 实现四条命令：`workspace_registry`（读取时以 `fs::metadata` 动态判定每条可用性并标记）、`workspace_registry_remove`（连带删除数据文件）、`workspace_data_get` / `workspace_data_set`（仅当前工作区，未打开返回 NO_WORKSPACE，键由后端派生）；集成测试覆盖未打开拒绝、移除后数据删除、跨工作区隔离。验证 `cargo test` 通过。
- [x] 2.2 修改 `open_workspace_impl`：去掉 `exclude_patterns` 参数，改为从当前工作区 data 容器的 `scan-exclude` namespace 解析规则（无记录/损坏时用预设）写入 `state.scan_exclude`；路径校验成功后同步写入 registry；同步更新所有受签名影响的调用点与既有测试用例。验证 `cargo test` 全绿。
- [x] 2.3 `lib.rs` 注册 persistence 模块与四条命令，补模块文档注释（存储边界、命名空间约定）；验证 `cargo doc` 与 `cargo test` 通过。

## 3. 前端改造

- [x] 3.1 `src/api/commands.ts` 新增四条命令封装与 registry 条目类型（含可用性标记）；验证 `npm run typecheck` 通过。
- [x] 3.2 删除 `scanExclusionPresets.ts` / `scanExclusionStorage.ts` 及对应两个测试文件；`useWorkspace.openWorkspace` 移除 excludePatterns 参数与 `resolveExcludePatterns` 调用，受影响的测试同步更新；验证 `npm test` 全绿。
- [x] 3.3 启动恢复：应用挂载后读取 registry，取最近且可用的一条调用既有 `openWorkspace`；无记录或不可用时安静回退空状态，不新增报错 UI；hook 级测试覆盖"有记录即调用打开"与"无记录回空状态"。验证 `npm test` 通过。
- [x] 3.4 最近工作区列表：空状态下列出条目（展示路径、最近打开时间、"路径已不在"标记）并支持一键移除（移除后即时刷新）；组件测试覆盖列表渲染、不可用标记、移除刷新。验证 `npm test` 通过。

## 4. 集成与验证

- [x] 4.1 集成测试：真实临时工作区上验证打开即登记、模拟重启（重建 AppState）后数据仍在、两工作区互不影响、移除条目后注册表与数据文件均消失、路径删除后 registry 读取标记不可用。验证 `cargo test` 通过。
- [x] 4.2 运行 `npm run verify:quick`（改动命中前后端，自动取前端+Rust 切片），退出码为 0。
- [x] 4.3 `npm run tauri dev` 人工冒烟：打开工作区 → 关闭应用 → 重新启动 → 自动恢复同一工作区；切换到新工作区后重启恢复最近者；最近列表移除条目后不再出现；界面不新增任何设置面板，保持空状态克制呈现。验证界面行为符合规格场景。

## 5. 最后打开文档的恢复（设计 D10，范围经用户确认）

- [x] 5.1 文档打开成功即写入 `last-document` namespace（值 `{ version, relativePaths }`：数组按打开顺序去重、末项最近、上限 16 超限淘汰最早；逐项形状校验：非空、无反斜杠、无 `..` 段、不以 `/` 开头）；打开失败不写入；单测覆盖写入、失败不写、去重置顶与超限淘汰。验证 `npm test` 通过。
- [x] 5.2 启动自动恢复链路：`openWorkspace` 成功后读取 `last-document`，形状合法时取末项暴露 `restoredDocument`，App 层消费后打开该文档并立即清空；数组其余项保留在存储中不被消费；打开失败安静清除文档错误回到待选页；手动打开工作区不触发读取与连带；hook 与 App 层测试覆盖上述路径。验证 `npm test` 通过。
- [x] 5.3 冒烟（与 4.3 合并执行）：打开某文档 → 关窗 → 重启后自动恢复工作区并连带打开该文档；该文档已删除时重启后安静回到文档待选页。验证 `npm run tauri dev` 人工确认。

## Workflow follow-up

- 实现完成后按 OpenSpec 流程归档本 change：合并 `workspace-persistence` 新规格与 `security-permissions` 的命令面 delta。
- 后续 change 依次排队：排除规则编辑 UI（调用既有 set 命令）、各类关联数据（编辑历史/星标/书签）以新 namespace 接入存储层。