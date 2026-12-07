# Proposal

## Why

工作区内常见的 `node_modules`、`.git`、`target` 等目录不承载审阅价值,却让扫描遍历成千上万个子目录,拖慢打开速度、放大无关警告;审阅器需要一条路径级的排除通道,让目录树只呈现有审阅意义的文档。

## What Changes

- **扫描排除规则**:引入平坦集合语义的排除规则——命中任一规则即排除(不遍历、不计数、不报告),无顺序、无取反,与 VS Code files.exclude 的可理解性对齐。
- **引擎为正则,预设为固定条目**:匹配引擎编译规则为正则(线性时间,无回溯风险);面向用户的初期形态仅为固定预设条目,预设列表对每个工作区全量生效,不提供自定义规则的界面。
- **规则为项目级**:排除规则按工作区根路径键控存储于应用侧;无项目级记录时使用预设列表。初期没有写入界面,项目级记录只存在读取通道与数据格式,为后续设置界面预留。
- **`workspace-scanning` 规格变更**:现状"扫描必须覆盖隐藏目录"增加"除非命中排除规则"的例外;新增排除规则相关的规格需求。`.claude` 等承载审阅价值的隐藏目录刻意不在预设之列,保持可见。
- 初期不新增任何 UI;排除规则不改变文件扩展名白名单与扫描事件流结构。

## Capabilities

### New Capabilities

(无)

### Modified Capabilities

- `workspace-scanning`:扫描必须应用项目级排除规则;隐藏目录必须扫描的需求增加排除规则例外条款。

## Impact

- 后端:`src-tauri/src/scan.rs`(扫描选项参数、正则编译与剪枝)、`src-tauri/src/commands/workspace.rs`(`open_workspace` 接收规则列表并下传)、`Cargo.toml`(新增 `regex` 依赖)。
- 前端:`src/features/workspace/`(预设注册表、项目级规则读取与下发)、`src/types/ipc.ts`(命令参数类型)、新增扫描排除规则的存取模块(复用 appearance 的校验/载入/保存范式)、`tests/workspace-scan.test.tsx`(规则下发用例)。
- 测试:`src-tauri/tests/scan.rs`(剪枝:被排除子树不遍历、不出现、计数如实)、`src-tauri/tests/perf_scan.rs`(大目录夹具下排除规则的性能收益)、非法规则拒绝用例。
- 不依赖、不改动 in-flight 的 `yaml-support`;与待办的 `openspec-project-view`、`reading-enhancements` 正交(排除是路径级收窄,不动扩展名白名单与工件分组)。