# OpenSpec 生态调研笔记

> 调研日期：2026-12-06
> 方法：GitHub Search API（名称/描述关键词 `openspec`，3072 个仓库；`topic:openspec`，590 个仓库）+ 关键项目 README 精读
> 核心项目现状：Fission-AI/OpenSpec 76.5k★，OpenSpec CLI 1.17.x

## 生态分层

```
                         OpenSpec 核心 (Fission-AI, 76.5k★)
    CLI · spec-driven workflow · proposals/specs/deltas/tasks · archive
                                  |
        +-----------+-----------+-----------+----------+----------+
        |           |           |           |          |          |
        v           v           v           v          v          v
   +---------+ +---------+ +---------+ +---------+ +--------+ +---------+
   | 可视化/ | | 纪律     | | Schema  | | 协议桥/  | | 编排   | | 文档/   |
   | 阅读器  | | 增强     | | 扩展    | | 插件    | | 自动化 | | 中文化  |
   +---------+ +---------+ +---------+ +---------+ +--------+ +---------+
     审阅者的   让 agent   扩展工件    把 CLI 接   agent 并    传播与
     消费入口   写得更规范  与流程     进各种入口  行与放养    落地
```

## 一、可视化与阅读器（与 OpenSpecMarkdownReader 直接同赛道）

| 项目 | Stars | 核心增值功能 |
|---|---|---|
| [jixoai/openspecui](https://github.com/jixoai/openspecui) | 140 | live 模式 + 静态导出（可托管文档站）；版本线与 CLI minor 一一对应（@^17 ↔ 1.17.x，共 14 条线）；项目级 hooks（`onReadDocument` 文档投影/翻译、`onRunWorkflow` 改 OPSX 载荷）；内置 PTY 终端 |
| [spekhq/spek](https://github.com/spekhq/spek) | 76 | 一个引擎四种交付面：VS Code 面板、JetBrains 窗口、Web、GitHub Action 静态站+状态徽章；delta 与主规格的改动标记对照；workflow schema 画成流程图；依赖图 + 甘特式时间线；git worktree 聚合（并行 agent 场景）；自定义 schema 从磁盘自动发现；npm 发布 `@spekjs/core`/`@spekjs/ui` 引擎，姊妹项目 spekterm |
| [ToruAI/openspec-ui](https://github.com/ToruAI/openspec-ui) | 51 | 多仓库实时看板（Planning/Ready to apply/In progress/Complete 列，agent tick 任务后 1 秒内卡片移动）；卡片显示工件链与"下一个该写什么"；ideas 便签栏；用真实 CLI 输出做的 conformance 测试（1028 项断言，每周自动回归）；带 agent skill 可查询看板状态；手机可访问 |
| [dansreis/speclens](https://github.com/dansreis/speclens) | 30 | **技术栈与 OpenSpecMarkdownReader 几乎相同**（Tauri 2 + React 19 + Vite + Zustand/SQLite）。增值最深：选文批注并可导出 markdown 喂给 LLM；确定性 spec-check 检查引擎（无 LLM 的 lint：缺文档、EARS/Gherkin 畸形、需求重复、RFC 2119 误用）；EARS/RFC2119/Gherkin 关键词高亮；git 内嵌库做作者归属；本地 AI 摘要（GGUF/llama.cpp/Ollama，完全离线） |

共同点：全部严守只读（本地、无账号、无 telemetry），把"agent 写 / 人读"分成两个产品层。

## 二、纪律增强类（OpenSpec 管流程，它们灌纪律）

| 项目 | Stars | 核心增值功能 |
|---|---|---|
| [MageByte-Zero/spec-superflow](https://github.com/MageByte-Zero/spec-superflow) | 921（生态内除核心外最高） | OpenSpec 规划 + Superpowers 验证纪律合一；direct/planned 双路径；执行计划作为唯一执行依据；审批收据；可恢复状态机；Skill 与 CLI runtime 捆绑同版本；17 平台支持 |
| [rihebty/flow-kit](https://github.com/rihebty/flow-kit) | 411 | 融合 bmad/spec-kit/OpenSpec/GSD/claude-task-master/superpowers/gstack 八种方法论 |
| [sudokar/openspec-plus](https://github.com/sudokar/openspec-plus) | 220 | 生命周期质量闸：proposal 前强制 discovery、requirement 必须带可测验收场景、design 强制备选方案对比由用户拍板、任务强制垂直切片、apply 强制 spec 验证与 TDD 门禁；复制粘贴提示词装到 8+ 种 agent |
| [intent-driven-dev/intent-driven-template](https://github.com/intent-driven-dev/intent-driven-template) | 241 | 模板：ADR + C4 图 + Gherkin + TDD + 多模型对抗式写规格 |
| 其他 | — | [HyperSpec](https://github.com/heyallen101/HyperSpec) 77、[superspec](https://github.com/danielhanold/superspec) 103、[speccoding-template](https://github.com/beautifulSoup/speccoding-template) 72、[openflow](https://github.com/fastknifes/openflow) 149、[ralphy-openspec](https://github.com/wenqingyu/ralphy-openspec) 176、[sdflow-skills](https://github.com/laodao-ai/sdflow-skills) 43（clarify→grill→generate 四工件）、[claude-plugin-sdd](https://github.com/joestump/claude-plugin-sdd) 39（ADR+冲刺+并行 agent+PR 审查） |

## 三、Schema 扩展（扩展 OpenSpec 的工件流）

| 项目 | Stars | 核心增值功能 |
|---|---|---|
| [JiangWay/openspec-schemas](https://github.com/JiangWay/openspec-schemas) | 243 | 社区 schema 目录，首个是 superpowers-bridge（补 retrospective 工件）。效仿 spec-kit 社区扩展目录模式，隔离核心与三方发布节奏 |
| [intent-driven-dev/openspec-schemas](https://github.com/intent-driven-dev/openspec-schemas) | 126 | 6 种 schema：`behaviour-driven`（Gherkin 场景）、`spec-driven-with-adr`、`intent-driven`、`event-driven`（event-storming→AsyncAPI）、`minimalist`；可选 spec-as-source 让 spec 直接当验收测试跑（可执行规格）；skills.txt manifest 声明配套技能 |

## 四、协议桥 / IDE 插件（把 OpenSpec 接进更多入口）

| 项目 | Stars | 核心增值功能 |
|---|---|---|
| [Lumiaqian/openspec-mcp](https://github.com/Lumiaqian/openspec-mcp) | 34 | 整套 CLI 变 MCP 工具；评审评论（添加/回复/解决）；审批工作流（请求/批准/驳回）；task 进度实时跟踪；跨服务设计文档视图；实时 Web dashboard；`analyze-project`/`review-change` 上下文 prompt |
| [Octane0411/opencode-plugin-openspec](https://github.com/Octane0411/opencode-plugin-openspec) | 169 | OpenCode 专属 opsx-plan 模式，创建/编辑 spec 文件 |
| [speclens 之外的 IDE 面] | — | [atman-33/openspec-for-copilot](https://github.com/atman-33/openspec-for-copilot) 23（VS Code，对话框建 spec 投递 Copilot Chat 生成、tasks.md CodeLens 逐任务执行、`.github/prompts` 管理、生成 GitHub issue）；[bytegh/clawspec](https://github.com/bytegh/clawspec) 42（OpenClaw 插件）；[leon30083/trae-openspec-mcp](https://github.com/leon30083/trae-openspec-mcp) 26（Trae MCP） |

## 五、编排 / 自动驾驶（超出单 change 的自动化）

| 项目 | Stars | 核心增值功能 |
|---|---|---|
| [tumf/conflux](https://github.com/tumf/conflux) | 29（Rust） | 多 change 并行：每个 change 一个 git worktree；实现者/验收者角色分离（快的码 + 聪明的审）；多层 Ralph loop 压缩上下文；TUI + 无头模式 + unix-socket API；跨 Claude Code/Codex/OpenCode；归档、验收、合并全自动 |

## 六、指南 / 本地化 / 模板

[ForceInjection/OpenSpec-practise](https://github.com/ForceInjection/OpenSpec-practise)（667★ 实战指南）、[OpenSpec-Docs-zh](https://github.com/radebit/OpenSpec-Docs-zh)（92★）、[studyzy-OpenSpec-cn](https://github.com/sohaha/studyzy-OpenSpec-cn)（97★）、[speklib/awesome-openspec](https://github.com/speklib/awesome-openspec)（96★ 资源列表）、[k1ein-chen/Harness-Starter](https://github.com/k1ein-chen/Harness-Starter)（118★ 三层自动化安全/感知/审查 + LSP）。

**观察：中文社区仓库密度远高于其他语种**，是 OpenSpec 传播的主要社区之一。

## 相邻产品层

[gokulrajaram/ProductSpec](https://github.com/gokulrajaram/ProductSpec)（322★）：OpenSpec 上游的"产品意图层"标准（Product Spec → Engineering Spec → Code → Evaluation → Learning），带 MCP 工具、Agent Run 收据、Decision Trace。

## 增值功能的共性模式

1. **读测分离**：所有阅读器都严守只读，把"agent 写 / 人读"分成两个产品层，只读反而成了卖点（本地、无账号、无 telemetry）
2. **状态可视化**：看板 + 任务进度 + 工件链"下一步"——回答"在途什么、卡住什么、接下来写哪个"
3. **关系可视化**：capability × change × spec 的图/流/时间线，日期普遍从 git 历史推导
4. **评审深加工**：从"浏览"到"审阅"的分界线——批注、审批流、确定性 lint、EARS/Gherkin 关键词高亮、delta 与主规格对照
5. **多面交付**：同一引擎同时出 IDE 面板 / Web / CI 静态导出 / 徽章 / 手机页面
6. **兼容即护城河**：openspecui 的整体版本线设计、openspec-ui 的真 CLI 输出 conformance 测试——把"跟上游版本赛跑"变成工程机制
7. **纪律注入**：把 discovery、备选方案、TDD、验证、审批收据塞进官方流程的空隙
8. **编排与并行**：worktree 并行多 change、角色分离、可恢复状态机
9. **本地 AI**：离线 GGUF 摘要——审阅效率增值的下一个前沿

## 对 OpenSpecMarkdownReader 的启示

对照 openspec-project-view 与 reading-enhancements 两个 change：

**验证**：`openspec-project-view` 的方向（工件识别/分组、delta↔主规格导航、只读界限）是整个生态的"入场券"功能，speclens/spek/openspec-ui 全部做了——更说明值得做，而非红海。

**差距**（生态里"审阅深度"的功能，OpenSpecMarkdownReader 现有 change 都未覆盖）：
- 选文批注 + 导出给 LLM（speclens）——与"聚焦审阅"定位咬合最紧
- delta 与主规格的改动对照标记（spek）——审阅 change 时最核心的信息
- 确定性 spec-check（speclens beta，无需 LLM 的 lint）——"审阅"与"浏览"的分水岭
- EARS/Gherkin 关键词高亮、git 作者归属、时间线
- 本地 AI 摘要（speclens，离线 GGUF）——长规格文档痛点，Tauri/Rust 底子天然适合接 llama.cpp

**竞争**：speclens 技术栈与 OpenSpecMarkdownReader 几乎同构（Tauri 2 + React 19 + Vite + Zustand/SQLite）；spek 有最宽交付面。OpenSpecMarkdownReader 的差异化应押在"**深度审阅**"而非"广度浏览"，差距清单即候选路线。

## 原始数据

抓取结果缓存于 `~/openspec-research/`（main.json / topic.json / 各项目 README），未入库。