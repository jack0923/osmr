# Design

## Context

动机与范围见 proposal.md。当前实现要点:`path_guard::is_markdown_extension` 同时被扫描、读取与渲染三处使用;`read_document` 返回 `DocumentContent`(content/hash/eol/hadBom/sizeBytes/modifiedAt);前端 `DocumentView` 按单一渲染管线处理;命令白名单固定 10 个命令;生产 CSP 禁止脚本与远程资源。

## Goals / Non-Goals

**Goals:**

- 后端以最小的改动把 YAML 变成"可发现、可读取、带内容类型"的内容文件
- 前端新增一个只读、安全的 YAML 文本视图,不新增任何 Tauri 命令
- 所有安全约束(路径、大小、编码、净化)沿用现有语义

**Non-Goals:**

- 不做 YAML 的 AST 级结构折叠、大纲或字段跳转(留给 reading-enhancements)
- 不在 YAML 视图中内嵌渲染多行字符串里的 Markdown
- 不引入编辑语义;系统级只读界限在 `openspec-project-view` change 中落地

## Decisions

**D1 内容类型由扩展名推导,后端返回 `kind` 字段**
在 `path_guard` 增加 `content_kind(path)`(返回 markdown/yaml),扫描/读取共用;`read_document` 的响应新增 `kind`。备选:前端自行判断扩展名 —— 否决,类型判断属于后端唯一权威的读取契约,前端不应重复推断。

**D2 扩展名判断拆成两个函数**
`is_content_extension`(.md/.markdown/.yml/.yaml)用于扫描与读取;`is_markdown_extension` 保持仅 Markdown,用于渲染与编辑会话。备选:一个带参数的函数 —— 否决,显式命名让渲染管线永远不会误收 YAML。

**D3 YAML 视图是纯前端组件,零新命令**
新增 `YamlView` 组件,数据来自现有 `read_document`,按 `kind` 在 `DocumentView` 分流。备选:后端新增 `render_yaml` 命令执行结构化解析 —— 否决,扩大命令面、把展示逻辑放回 Rust 不符合"最小命令面"与克制的产品原则,且纯文本展示无需后端参与。

**D4 校验用 `yaml` npm 包,高亮用手写行级标记**
使用 `yaml`(npm,eemeli)仅做合法性解析(parse 后即弃,不入状态);语法高亮用轻量行级规则(注释、键、字符串),不生成 AST。备选:(a) 完全自制 YAML 校验器 —— 否决,边界情况多且错误率高;(b) AST 驱动的高亮与折叠 —— 否决,复杂度超出本 change,折叠留给后续。

**D5 YAML 内容一律经文本节点渲染**
`YamlView` 只通过 `textContent`/转义后的文本节点输出,绝不使用 `dangerouslySetInnerHTML`;值内含 `<script>` 等文本时按字面显示(满足 yaml-viewing 的纯文本要求)。

**D6 查找复用现有引擎**
`collectTextNodeMatches` 直接作用于 YAML 视图文本,作用域标签为 `YAML 文本`;不新增查找逻辑。

## Risks / Trade-offs

- [大文件性能] 64 MiB 的 YAML 用行级高亮 + 整段 `<pre>` 渲染可能卡顿 → 按行渲染 + CSS containment,并在高亮前做行数保底(超过阈值的文件显示纯文本,不逐行高亮);后续 reading-enhancements 再做虚拟化。
- [依赖引入] `yaml` 是运行时打包依赖 → 仅打包 parse 能力,不引入网络请求;安装走 npm 离线缓存,协议同现有依赖。
- [多行字符串内的 Markdown 不渲染] 用户看到 `context: |` 里的原始 Markdown 文本 → 接受,认知负担的进一步优化由后续 change 处理。

## Migration Plan

无需数据迁移:升级后 YAML 文件自然出现在目录树与读取白名单中;不存在持久化状态变更。回滚即移除白名单与视图分流,无残留副作用。