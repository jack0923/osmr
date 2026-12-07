# Design

## Context

动机见 proposal.md。现状约束:

- 扫描由 `scan.rs` 的 `run_scan` 执行:walkdir 遍历 + `filter_entry(should_visit)` 跳过符号链接,隐藏目录一律进入;收集白名单(`is_content_extension`)是唯一的路径无关过滤。
- `open_workspace` 是唯一扫描入口,参数只有根路径;后端不存任何设置,前端在 localStorage 管设置(appearance.ts 的 validate/load/save 范式,font-settings、reading-enhancements 沿用)。
- 无正则依赖;`path_to_slash` 已提供相对路径的斜杠规范化。
- 并行关系:in-flight 的 `yaml-support` 也在修改 `workspace-scanning` 的同一条需求(扩展名与增量交付部分),本变更只动排除语义,两者文本正交。

## Goals / Non-Goals

**Goals:**

- 排除命中路径的子树在遍历层剪枝,而不是收集后过滤——性能收益来自"不进入"。
- 规则为项目级(按工作区键控),不写入被审阅的仓库。
- 引擎为正则、面向用户的形态为固定预设,无自定义入口。

**Non-Goals:**

- 不提供任何设置 UI;预设没有开关。
- 不读取也不生成仓库内文件(`.mdreaderignore`、`.gitignore`、`.vscode/settings.json` 一概不碰)。
- 不支持取反与顺序语义;不改变扩展名白名单、扫描事件流与工件分组。

## Decisions

### D1 语义:平坦集合(放弃 gitignore 文法)

任一规则命中即排除:无顺序、无取反、无例外,一句话可解释。
备选 gitignore 文法(顺序 + `!` 取反 + last-match-wins):实现复杂,且"父目录被排除后子文件无法再纳入"是经典认知陷阱,与产品的克制原则冲突,放弃。

### D2 存放:应用侧按工作区键控(放弃仓库内文件)

localStorage 键 `mdreader:scan-exclude:<根路径>`,值 schema `{ version: 1, patterns: string[] }`;读写模块照抄 appearance.ts 的"版本校验 → 损坏退回预设"范式。
备选:

- 仓库内 `.mdreaderignore` / `.vscode/settings.json`:向被审阅项目写文件,与只读审阅立场冲突,只读文件夹下无处写入;团队共享恰是审阅场景不需要的属性(排除是审阅者视角,不是项目属性)。放弃。
- 后端 app 数据目录:跨构建(如未来移动端)更稳,但目前前端读设置、后端执行的分工已覆盖,引入后端持久化属过度设计。放弃。

键用打开时用户所选的路径(去尾部分隔符、斜杠规范化),不做大小写折叠——前端在扫描启动前拿不到后端规范化根路径。推论:同一文件夹以不同大小写路径打开会形成两条记录;无 UI 阶段没有写入方,该边缘情形休眠,留待写入方出现时再定(见 Open Questions)。

### D3 记录与预设的关系:整体取代

有项目级记录则该记录就是完整规则集,预设整体失效;不做合并。合并需要"禁用某预设"的表达(取反或开关),违反平坦集合;整体取代让"规则集 = 记录(或预设)"二选一,可预测、可测试。预设条目固定为 5 项:`node_modules`、`.git`、`target`、`dist`、`.venv`;`.claude` 等承载审阅价值的隐藏目录刻意不列。

### D4 引擎:regex crate + 同名字段精确匹配,不做 glob 层

- 新依赖 `regex`(线性时间,规则来自用户可写的存储,无 ReDoS 隐患;备选 `globset` 满足不了"逻辑层支持正则"的要求)。
- 预设以正则常量形式内置于前端注册表,形态 `(^|/)name(/|$)`:边界保证同名字段精确匹配,`node_modules.md` 这类文档不会被误伤,因此**不需要 dir_only 标志**(收集白名单下同名的散文件不会进入树)。
- 统一按大小写不敏感编译(Windows 文件系统语义 + 规格已钉死)。
- 匹配目标 = 相对工作区根的斜杠路径(复用 `path_to_slash`)。

不做 glob→正则翻译器:无自定义入口阶段没有任何用户输入的 glob,翻译器是死代码;未来允许手写条目时用户直接写正则。

### D5 剪枝在遍历层,复用现有 filter_entry

`run_scan` 增加 `&ScanOptions { exclude: Vec<String> }`,进入扫描前一次性编译为 `Vec<Regex>`;`should_visit` 变为:depth 0 恒进入;符号链接跳过;相对路径命中任一正则则返回 false——walkdir 对 false 的目录不进入、不产出条目,计数与警告自然不含被排除子树。

### D6 参数流向:前端策略,后端执行

`open_workspace(root, excludePatterns: string[])`:`useWorkspace` 在开工作区前读项目级记录(无记录/损坏 → 预设注册表),随命令下发;后端不内置任何策略。后端把模式当不受信输入处理:单个不超过 512 字符、总数不超过 200 条,无法编译的直接丢弃(前端校验已挡住正常路径,后端兜底)。

### D7 事件与计数不动

扫描事件流、批大小、id/parent_id 结构零改动;`directories_scanned` / `files_found` 如实反映剪枝后的现实——规格场景据此断言。

## Risks / Trade-offs

- [与已归档 `yaml-support` 的同需求合并]已解决:yaml-support 先归档,本 delta 已重基于合并后的主 spec(含扩展名与 YAML 场景),归档时只需并入排除例外增量。
- [手改 localStorage 的正则是不受信输入] → 线性时间引擎 + 长度/数量上限 + 编译失败丢弃,后端做最终防线。
- [预设可能挡住用户想看的目录(如 `dist` 里的生成文档)] → 预设初始即固定且克制,未来由项目级记录接管;`.claude`、`.vscode` 等不进预设,保守取向。
- [键的大小写变体导致记录分裂] → 见 D2,写入方出现前是纯理论问题。
- [整体取代意味着"预设 + 自定义"要全量重写] → 无 UI 阶段无此操作;未来写入方(UI)若需合并语义,用取反条目扩展而不是改变语义。

## Open Questions

- 写入方/UI 的形态(预设开关列表?自定义正则入口?)——不影响本变更的规格与任务拆分,待产品需求明确。
- 是否把项目级记录搬到后端存储以服务未来非 WebView 构建——当前 Windows-only,不阻塞。