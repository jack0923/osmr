# Design

## Context

- 工作区目前是内存态（`AppState.workspace`），关窗即蒸发；唯一的前端持久化是 localStorage 里的排除记录（`scanExclusionStorage.ts`，尚未有写入方）。
- 排除规则的完整链路是：前端 `openWorkspace` 时 `resolveExcludePatterns` → 作为 `open_workspace` 参数传入 → `state.scan_exclude`（扫描与即将落地的监听共用同一份）。预设正则定义在前端 `scanExclusionPresets.ts`。
- 约束：Windows 10 目标平台；Tauri 2（提供 `app_data_dir`）；std 线程风格，无异步运行时；`rust-version = "1.85"`；命令面最小化（`security-permissions` 白名单，本 change 扩 4 条）；与在途 `workspace-watching` change 存在同一文件的实现触点（见 D7）。动机与范围见 proposal.md。

## Goals / Non-Goals

**Goals:**

- 一个文件布局干净、可扩展的持久化层，未来每种关联数据只是一个新 namespace，不动存储层与命令面。
- 注册表写入对看门狗强杀场景免疫（打开即写，不依赖关窗钩子）。

**Non-Goals:**

- 排除规则的编辑 UI（写入方仍留给后续 change）。
- 文件夹改名/移动后的关联迁移（marker 文件方案留待真实痛点出现）。
- 工作区内放置存储文件（污染审阅对象的仓库，已排除，见 proposal）。

## Decisions

### D1：存储布局 = app data dir 下注册表 + 每工作区数据文件

```
<app_data_dir>/mdreader/
  registry.json              最近工作区注册表(MRU, 上限 10, 原子写)
  workspaces/<key>/data.json 每工作区数据容器(envelope + namespaces)
```

- key = SHA-256(规范化绝对路径) 截断十六进制：避开路径作文件名的非法字符与长度问题，且文件名不泄露路径；展示路径只存 registry 供 UI。
- 备选：localStorage（与 WebView2 生命周期耦合，Rust 侧不可读）；路径编码作文件名（长路径/非法字符）；工作区内 `.mdreader/`（污染审阅对象，违背产品气质）。均不采用。

### D2：注册表在打开成功时写入，而非窗口关闭时

`open_workspace_impl` 校验路径成功后同步写 registry（MRU 去重置顶、淘汰最旧），小 JSON 同步 IO 可忽略。备选"关闭窗口钩子写"被否：WebView2 崩溃时看门狗强杀窗口，关窗钩子不可靠。

### D3：数据容器 = versioned envelope + namespaces

```json
{ "version": 1, "namespaces": { "<name>": <任意 JSON 值> } }
```

- envelope 的 `version` 管整体迁移；单个 namespace 的结构由消费方在读取时自校验（与 `appearance.ts` 的校验范式一致），损坏即视为不存在，不波及全容器。
- 单个 namespace 写入上限 64KB，超限拒绝且不动既有值（spec: 大小约束）。
- 备选"按数据类型建独立文件/表"被否：类型未定，分文件会让类型数涨文件数；单一容器 + namespace 是最小可扩展面。

### D4：命令面 = 4 条新命令，data 命令不带路径与 key 参数

| 命令 | 行为 |
|---|---|
| `workspace_registry` | 读注册表列表；路径可用性在读取时以 `fs::metadata` 动态判定（≤10 条，开销可忽略），不落库、不产生陈旧状态 |
| `workspace_registry_remove(key)` | 以身份 key 移除条目（"路径已不在"的条目无路径可用），并删除其数据文件（D8） |
| `workspace_data_get(namespace)` | 仅当前工作区；未打开 → `NO_WORKSPACE` |
| `workspace_data_set(namespace, value)` | 仅当前工作区；大小/结构校验后原子写 |

- data 命令的无参身份是刻意的：key 由后端从 `WorkspaceRoot.root_path` 派生，前端不存在可指定位置的参数（spec: 仅作用于当前工作区）。
- 备选"按特征逐条命令"被否：每加一种数据类型都要扩命令面，与"类型未定"直接冲突。

### D5：排除记录迁入存储，预设下移 Rust

`open_workspace` 签名去掉 `exclude_patterns`：Rust 在写入 `state.scan_exclude` 前先从 `<key>/data.json` 的 `scan-exclude` namespace 解析，无记录或损坏时用内置预设。预设常量从 `scanExclusionPresets.ts` 平移至 Rust（`persistence::presets`）；`scanExclusionPresets.ts` / `scanExclusionStorage.ts` 及其测试删除。写入方本来就不存在，"读通道换存储"不改变任何用户可见行为；规格条文（记录整体取代默认规则、不跨工作区生效）依旧成立。

### D6：启动恢复由前端驱动，复用既有打开流程

前端挂载后：`workspace_registry` → 取最近且可用的一条 → 复用现有 `openWorkspace(path)` 流程（含扫描、错误与进度 UI）。无记录/不可用 → 现有空状态，其下并列展示最近列表。恢复失败安静处理，不新增专门的恢复状态机。

备选"Rust setup 阶段直接恢复"被否：工作区状态在前端只有一条通道（`useWorkspace`），后端先行恢复会制造前后端状态分叉，且拿不到现有扫描进度与错误 UI。统一走 open_workspace 还能免费获得 watcher 注册（watching 落地后其规格保证打开即监听）。

### D7：与 workspace-watching 的协调（无规格冲突，有实现触点）

规格层：两 change 无共享需求变更。watching 依赖的"过滤与扫描排除同源"不变量（`state.scan_exclude` 是当前工作区的有效规则）在本设计中保持——只是该字段的来源从"前端参数"变为"后端从存储解析"。**无需修改 workspace-watching 的任何规划工件。**

实现层同文件触点：

| 触点 | workspace-watching | workspace-persistence |
|---|---|---|
| `commands/workspace.rs::open_workspace` | 注册/销毁监听（其 task 3.1） | 去 `exclude_patterns` 参数、存储解析、注册表写入 |
| `state.rs` | 加 watcher 句柄 | `scan_exclude` 写入来源变化 |
| `useWorkspace.ts` | watch 事件增量 patch（task 4.2） | 移除排除参数、启动恢复逻辑 |
| `lib.rs` / `api/commands.ts` | 模块/事件订阅 | 新命令注册与封装 |

结论：**实施顺序为 watching 先行，persistence 后行**。watching 已完成规划（0/17 任务），其 open_workspace 改动更大；persistence 的对应任务以 watching 的 task 3.1 落地为前置里程碑，在合并后的函数上做小改。若顺序颠倒，合并代价上升但非不可行。

### D8：移除条目 = 彻底忘记

`workspace_registry_remove` 同时删除 `workspaces/<key>/data.json`，符合用户直觉（spec: 移除后视同全新工作区），不提供"仅从列表移除"的半吊子选项。

### D9：并发与原子性

registry.json 与 data.json 的写入一律 temp file + rename（与编辑会话原子保存同风格）；存储访问由单一 `Mutex` 串行保护，命令处理本身即串行。

### D10：最后打开文档 = 数据层的第一个消费方（范围经用户确认追加；存储形状经用户确认改为列表）

- namespace `last-document`,值 `{ version: 1, relativePaths: ["docs/a.md", ...] }`:数组按打开顺序去重排列,末项为最近,上限 16 项、超限淘汰最早。
  当前仅恢复末项,其余保留在存储中不消费;未来多标签落地时按数组顺序恢复全部、活动标签为末项,零迁移零升版。
- 写入点在前端文档打开成功路径（`openFile` 返回 true 之后）:失败不写;同一文档重复打开则去重置顶,恢复时打开同一文档会幂等重写同值。
- 读取点仅在启动自动恢复链路:`openWorkspace` 成功后读该 namespace,形状合法时取末项暴露 `restoredDocument`,由 App 层打开;打开失败（含 NOT_FOUND、越界被拒）一律安静清掉文档错误横幅回到待选页。手动打开工作区不读、不连带。
- 消费后立即清空 `restoredDocument`,防止下次切换工作区时把旧相对路径误套到新根上。
- 越界防护不新增代码:相对路径拼好绝对路径后走既有 `read_document` 的包含校验,被拒即走安静回退。Rust 侧零改动。

## Risks / Trade-offs

- [文件夹改名/移动后丢失关联] → 记录标"路径已不在"，用户重开即在新 key 下新建；不做 marker 文件（克制），真实痛点出现再评估。
- [两 change 并发落地同一批文件] → D7 的实施顺序约定；persistence 任务把 watching 3.1 列为前置。
- [data.json 整体损坏使工作区数据全不可读] → 读时容错：envelope 解析失败视同空容器，下次写入覆盖；单 namespace 损坏只影响该 namespace。
- [网络盘工作区恢复慢/挂起] → 恢复失败安静回退空状态，可手动选择；不引入超时机制（复杂度不值当）。
- [registry 写入失败（磁盘满/权限）] → 打开工作区本身仍成功，注册失败降级为日志忽略，不阻塞用户。

## Migration Plan

- 无数据迁移：localStorage 排除记录没有写入方、无真实使用，直接弃用，不做搬移。
- 升级后首次打开工作区即自动启用新存储；回滚 = revert 本 change（连同恢复被删除的 localStorage 模块即可回到旧读通道）。