# Design

## Context

- 现有扫描是 walkdir 一次性快照（`scan.rs::run_scan`），以 `scan://*` 事件流按批（≤200 条）交付前端，`scan_id` 用于隔离过期扫描；前端 `useWorkspace` 以 id 幂等合并（`mergeEntries`）。
- 排除规则在 Rust 侧编译为正则（`compile_exclude_patterns`），按相对斜杠路径匹配，扫描时做子树剪枝；规则来源是前端在 `open_workspace` 时传入并存入 `state.scan_exclude`。
- 约束：Windows 10 目标平台；Tauri 2、std 线程 + channel 风格（扫描即 `std::thread::spawn`），不引入异步运行时；`rust-version = "1.85"`；须保持 SC-001/SC-002 性能预算不受损。
- 动机与范围见 proposal.md。

## Goals / Non-Goals

**Goals:**

- 结构性变更（增/删/改名）≤200ms 合批交付，绝大多数路径零磁盘 IO。
- 监听与首次扫描的竞态收敛；监听异常（溢出）可自愈。
- 预留管线以明确的接口形状落地：内容修改事件必然流经一条可订阅的有界通道，本轮无消费者。

**Non-Goals:**

- 预览热刷新、系统通知（预留管线只搭结构）。
- 网络盘回退（PollWatcher）——留作后续按需选项。
- 工作区根目录本身被删除/改名的边角恢复——本轮标注为已知限制，手动重开恢复。
- 排除规则的编辑入口（项目级记录写入方本来就不存在）。

## Decisions

### D1：监听实现 = notify（ReadDirectoryChangesW）+ notify-debouncer-full

| 备选 | 结论 |
|---|---|
| notify(RDCW) + debouncer-full | **采用**。内核事件驱动、空闲零开销、原生提供 rename old/new 路径对；debouncer-full 以文件状态缓存把"临时文件+改名"类保存折叠为最终语义事件。两者均为 std 线程模型，无异步运行时。 |
| notify PollWatcher | 不采用（本轮）。轮询天然违反"零轮询"要求，仅适合网络盘兜底，留作后续选项。 |
| tauri-plugin-fs-watch 社区插件 | 不采用。同样的 notify 内核多了插件权限模型与包装层，且没有分析管线挂点，控制力差。 |
| watchexec 外部进程 | 不采用。额外进程 + 日志/序列化边界，集成成本高于收益。 |

风险控制：首次引入依赖时以 spike 核验 `notify` 8.x 对 rust-version 1.85 的兼容性与 debouncer 行为（见 tasks）；若 debouncer-full 不达标，降级方案为"notify + 手写时间桶合并"（约百行，纯 std：HashMap<path, 末次事件> + tick 刷新），语义能力等价于本设计所依赖的那部分。

### D2：单一根级递归句柄，不做逐目录注册

RDCW 单句柄 + `bWatchSubtree` 覆盖整棵树，注册成本 O(1)，并自动覆盖运行期新建的子目录；逐目录注册要求先遍历全树、句柄数随目录数增长，无收益。推论：**内核层无法按排除规则剪枝**，过滤必须发生在进程内（见 D3）。

### D3：过滤在事件处理线程完成，先于 IPC

对每个事件计算相对斜杠路径并依次判定：① 扩展名是否命中文档白名单（目录事件不按扩展名过滤——目录的出现/消失必须始终感知）；② 是否命中排除正则（复用 `compile_exclude_patterns` + `state.scan_exclude` 同步读入的同一份规则）。两级过滤后，构建工具引起的成百上千个非文档事件在 Rust 侧全部丢弃，永不进入 IPC。

### D4：事件分级与树动作映射

| 合成事件（过滤+折叠后） | 树动作 | IO |
|---|---|---|
| 文档文件新建 | 追加 `watch://entries` 批（补祖先节点） | 无 |
| 文档文件删除 | `watch://deleted {path}` → 前端按 id 或前缀删除，并清理孤儿祖先 | 无 |
| 文件改名 | `watch://renamed {from,to}` → 前端前缀重映射 | 无 |
| 文档内容修改 | 无树动作；投递预留管线（D8） | 无 |
| 目录新建 | 该子树的定向重扫（复用 `run_scan`，结果加目录相对前缀后按 `watch://entries` 批发出） | 仅该子树 |
| 目录删除 | 同文件删除（前缀剪枝覆盖子树） | 无 |
| 目录改名 | 同文件改名（id 即路径，前缀重映射覆盖整棵子树） | 无 |
| 溢出/rescan | 防抖后触发一次全量重扫（结果走既有 `scan://*` 协议，前端执行既有 refresh 路径） | 全量 1 次 |

目录新建必须定向重扫的原因：跨卷复制、从工作区外整体移入同一卷时，底层只上报目录本身的事件，子项不会逐条上报；信任单独事件会漏文档。

### D5：合批与防抖参数

- 防抖窗口 200ms（常量，可调）；树批沿用 200 条/批；交付 IPC 前在 Rust 侧再合批，前端 `mergeEntries` 幂等合并不变。
- 探针测试（watch_probe）证实的 Windows 语义：内容写入报 `Modify(Any)`（不区分 Data/Metadata）；树内改名报 `Name(Both)` 或拆分 `From/To` 事件；编辑器原子保存的呈现依赖时机——可能折叠在目标路径（Create/Modify/Remove 噪声序列），也可能出现临时路径事件与 `Remove(目标)`。因此引擎在 debouncer 之上补一层**路径级末次语义 + settle**：
  - 新增/改名：当前批次立即交付（≤200ms）；
  - 删除：进入待删除集，再等一个窗口（共 ≤400ms），期间目标路径出现复活事件（原子保存的后续 Create/Rename）即取消——避免被编辑文件在每次保存时闪烁消失；
  - From/To 拆分 rename 由引擎配对后再交付；
  - `Modify(Any)` 判定为内容变更：投递预留管线，并附带幂等 add patch（新文件以 Modify 收尾时不漏节点）。

### D6：监听先注册、扫描后启动，后端缓冲对账

顺序：`open_workspace` → 注册监听 → `scan_workspace`。扫描进行期间（后端以 `state.scan` 是否占用判断），监听消费者线程把合成事件暂存于缓冲；`scan::finished` 事件发出后立即 flush 缓冲并正常放行后续事件。事件形如幂等 patch：对已存在节点新增是 no-op、删除不存在节点是 no-op，因此对账天然收敛，无需回放时钟。监听事件全部携带 `opened_at` 世代令牌，前端拒绝与当前工作区不一致的事件（复用 `scan_id` 隔离范式）。

### D7：溢出兜底

debouncer 层收到溢出/rescan 信号或事件分类无法识别时，标记"监听失准"，停止常规 patch，等待防抖窗口后触发一次全量重扫；重扫期间若再有溢出只延长等待，不叠加多次重扫。

### D8：预留分析管线（本轮 stub）

```
合成事件(相对路径, 语义: created / modified)
      │
      v
有界 std mpsc channel(容量 4096)
      │
      v
AnalyzerSink trait(本轮 no-op 实现)── 未来: 内容读取/解析/哈希
                                        ├─ emit("analyze://result") → 前端(预览热刷/徽标)
                                        └─ tauri-plugin-notification + capability 权限 → 系统通知
```

同一 `FileChange` 事件同时经 `watch://changed` 前端事件线交付(本轮前端不做任何展示),使 change-annotations 等后续能力可以纯前端消费,无需 Rust 往返。

选有界通道的目的：海量修改事件时宁可以"重扫兜底"代替无界堆积。未来分析器必须跳过处于活跃 EditSession 的文件（与 `expectedHash` 冲突检测衔接），此约定写入 trait 文档注释，本轮不实现。

### D9：线程与生命周期

监听消费者为专用 std 线程；`AppHandle` emit 线程安全，与现有扫描线程同风格。`AppState` 增加 watcher 句柄（含终止信号与线程 JoinHandle）；切换工作区时先停旧监听（丢弃其残留事件）再开新监听；应用退出随进程销毁，无需特殊处理。

### D10：前端合并策略

`useWorkspace` 沿用 entries 扁平数组：新增 = `mergeEntries`；删除 = 按 id 精确匹配与 `path/` 前缀过滤，随后一趟扫描清理不再含任何文档后代的祖先目录节点；改名 = 同时重映射 `id` 与 `parentId` 的前缀。全部为纯函数式数组变换，单测直接覆盖。

## Risks / Trade-offs

- [RDCW 缓冲区溢出（checkout 海量文件）] → D7 防抖全量重扫兜底，放弃逐条追赶。
- [编辑器原子的幽灵节点（临时 .md 文件闪现）] → 200ms 窗口内折叠，前后端均只见最终语义；若日后发现体感闪烁，先调窗口而非改架构。
- [扫描对账窗口漏事件（极端的慢 IO 场景）] → patch 幂等、世代隔离兜底；再不行手动刷新仍可用。
- [notify 版本与 rust-version 1.85 不兼容] → spike 阶段核验，失败则降级 notify 7.x 或手写时间桶（D1 降级方案已备）。
- [首次引入依赖需访问 crates.io] → 按全局网络约定：失败即报告用户开启代理，不擅自换镜像。
- [大突发下 emit 洪峰] → 有界通道背压 + 批合并（D5/D8），宁可重扫不堆队列。
- [目录移入漏事件（RDCW 同卷移入只报目录事件）] → 目录新建一律定向重扫（D4），不依赖逐条上报。

## Migration Plan

桌面应用无数据迁移：升级后打开工作区即自动获得监听能力。回滚方式：revert 该 change 的提交即可，扫描与手动刷新路径不受任何影响（监听完全旁挂）。

## Open Questions

- 网络盘工作区的轮询兜底是否需要（等真实用户场景反馈再定）。
- 系统通知的具体形态（Windows toast / 应用内提示）由后续 change 决定，本设计已为两者留出挂点。