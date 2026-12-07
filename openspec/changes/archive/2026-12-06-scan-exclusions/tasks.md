# Tasks

## 1. 后端正则引擎与剪枝

- [x] 1.1 在 `Cargo.toml` 引入 `regex` 依赖,验证 `cargo build` 成功
- [x] 1.2 在 `scan.rs` 增加 `ScanOptions { exclude: Vec<String> }` 与编译函数(忽略大小写、单条不超 512 字符、总数不超 200 条、无法编译的丢弃),验证新增编译/丢弃/超限单元测试通过
- [x] 1.3 扩展 `run_scan` 签名并将排除正则接入 `filter_entry` 剪枝,验证 `src-tauri/tests/scan.rs` 新用例通过:被排除子树不出现在条目与计数中、`node_modules.md` 文档正常收集、`Node_Modules` 同样被排除、无效规则被忽略
- [x] 1.4 在 `src-tauri/tests/perf_scan.rs` 增加排除大目录的性能用例,验证 `directories_scanned` 反映剪枝(大目录未遍历)

## 2. 命令层与 IPC 参数

- [x] 2.1 `commands/workspace.rs` 的 `open_workspace` 接收 `exclude_patterns: Vec<String>` 并下传 `run_scan`,更新 `src/types/ipc.ts` 参数类型,验证后端命令测试与前端 `tsc` 通过

## 3. 前端预设注册表与项目级存储

- [x] 3.1 新增预设注册表模块(5 条:`node_modules`、`.git`、`target`、`dist`、`.venv`,正则形态 `(^|/)name(/|$)`),验证注册表内容与形态的单测通过
- [x] 3.2 新增排除规则存取模块(键 `mdreader:scan-exclude:<规范化所选路径>`,schema `{ version: 1, patterns: string[] }`,照 appearance.ts 的校验/载入/保存范式),验证缺失/损坏退回预设、合法记录可往返的单测通过
- [x] 3.3 `useWorkspace` 接线:开工作区前读项目级记录(无记录或损坏 → 预设)并随 `open_workspace` 下发,验证 `tests/workspace-scan.test.tsx` 新用例通过:无记录→预设、有记录→整体取代、损坏→预设

## 4. 集成核对

- [x] 4.1 全量跑 `cargo test`、前端测试与 `tsc`,并手工冒烟:打开含 `node_modules` 与 `.claude` 的仓库,目录树出现 `.claude` 下文档、无 `node_modules` 条目,计数与树一致

## Workflow follow-up

- 归档时确认排除例外增量并入主 spec,与已归档 `yaml-support` 的扩展名白名单同条共存(delta 已基于合并后主 spec 重写)。
- 按项目评审要求归档本 change。