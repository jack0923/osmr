# Tasks

## 1. 依赖引入与选型核验

- [x] 1.1 在 `src-tauri/Cargo.toml` 引入 `notify` 与 `notify-debouncer-full`（版本按 MSRV 与 rust-version 1.85 兼容性选定，遵设计 D1）；校验 `cargo build` 通过且 `cargo tree` 显示未引入任何异步运行时。若 crates.io 访问失败，按全局网络约定立即报告用户、不擅自换镜像。
- [x] 1.2 以 `src-tauri/tests/watch_probe.rs` 形式落地探针测试：验证 Windows 下"临时文件创建+对象改名保存"被合并为单一语义事件、rename 事件携带 old/new 路径对；行为符合设计 D4 映射前提则保留为回归测试，不符合则改用降级方案（手写 200ms 时间桶合并）并同步修订 D1。
- [x] 1.3 将合批窗口与管道容量（200ms、4096）落为具名常量并在模块注释中引用 design.md D5/D8，验证 `cargo fmt` 与 `cargo clippy` 均通过。

## 2. Rust 监听管线（过滤、合批、分级、预留通道）

- [x] 2.1 新建 `src-tauri/src/watch.rs` 骨架：专用监听线程 + 事件接收循环 + 有界 std mpsc 预留通道 + `AnalyzerSink` trait（本轮 no-op 实现，文档注释写明未来消费者必须跳过活跃 EditSession 的文件）；验证模块编译且既有测试全绿。
- [x] 2.2 实现过滤层：扩展名白名单（`.md/.markdown/.yml/.yaml`，大小写不敏感，目录事件不过滤扩展名）+ 复用 `compile_exclude_patterns` 的排除路径判定（相对斜杠路径）；单位测试覆盖非文档扩展名丢弃、排除路径丢弃、目录事件放行。
- [x] 2.3 实现事件分级与 200ms 语义合批（文件增/删/改名、目录增/删/改名、内容修改、溢出/rescan）；单位测试覆盖保存类突发折叠为末次语义、原子保存不产生幽灵节点。
- [x] 2.4 实现目录新建的定向重扫（复用 `run_scan`，扫描子目录并将结果的 id 加上目录相对前缀）与溢出/rescan 的防抖全量重扫触发；单位测试以临时目录验证定向重扫结果带正确前缀。

## 3. 生命周期接入与事件发射

- [x] 3.1 `state.rs` 增加 watcher 控制句柄；`open_workspace` 先注册监听再允许扫描、切换工作区时先销毁旧监听再开新监听；扫描进行期间事件进缓冲，`scan://finished` 发出后立即 flush；所有 watch 事件携带 `opened_at` 世代令牌；验证现有 `src-tauri/tests/scan.rs` 与 `edit_session.rs` 集成测试仍全绿。
- [x] 3.2 在 `commands/workspace.rs` 中接好监听消费者到 `AppHandle`，发射 `watch://entries`（沿用 200 条/批与 TreeEntry）、`watch://deleted {path}`、`watch://renamed {from,to}`、`watch://changed {path,semantic}`（预留前端事件线，供 change-annotations 消费）、`watch://rescan`；验证 `cargo test`、`cargo clippy` 通过。
- [x] 3.3 更新 `src-tauri/src/lib.rs` 模块声明与相关文档注释（过滤层级、世代隔离、预留管线约定），验证 `cargo doc` 与 `cargo test` 通过。

## 4. 前端增量合并

- [x] 4.1 `src/types/ipc.ts` 新增 watch 事件类型（含世代令牌字段），`src/api/events.ts` 新增 `subscribeWatchEvents`；验证 `npm run typecheck` 通过。
- [x] 4.2 `useWorkspace` 增加增量 patch：新增走 `mergeEntries`、删除按 id 精确匹配与 `path/` 前缀过滤并清理孤儿祖先、改名同时重映射 `id` 与 `parentId` 前缀、世代令牌不一致的事件全部拒绝、`watch://rescan` 走既有 `refresh` 路径；为纯函数变换编写 vitest 单测。
- [x] 4.3 编写 hook 级测试：模拟 watch 事件流驱动状态，覆盖增/删/改名/旧世代隔离各场景；验证 `npm test` 全绿。

## 5. 集成与性能验证

- [x] 5.1 新增 `src-tauri/tests/watch.rs` 集成测试：真实临时工作区内执行创建/删除/改名/整体移入目录/内容修改，断言树事件与磁盘最终一致，并覆盖"扫描期间变更不丢失"（监听先注册、扫描后启动）；验证 `cargo test` 通过。
- [x] 5.2 新增零轮询与突发性能测试：工作区空闲 10 秒期间断言零目录遍历/文件读取，数百文件突发下处理时间与内存有界；验证 `cargo test --release` perf 用例通过且 SC-001/SC-002 无回归。
- [x] 5.3 运行 `npm run verify`（typecheck → 前端测试 → Vite 构建 → cargo fmt/clippy/test → 性能），验证全流程退出码为 0。
- [x] 5.4 `npm run tauri dev` 人工冒烟：打开工作区后在资源管理器/编辑器中新建、改名、删除文档与目录，确认树即时更新、无闪烁节点、切换工作区后无残留事件；验证界面行为符合规格场景。

## Workflow follow-up

- 实现完成后按 OpenSpec 流程归档本 change（合并 delta 至 capabilities/workspace-watching）。
- 后续 change 在预留管线上落地：内容分析与系统通知（tauri-plugin-notification + capability 权限）。