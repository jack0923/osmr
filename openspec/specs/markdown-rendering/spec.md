# markdown-rendering Specification

## Purpose

把 Markdown 源文本渲染为净化后的 HTML,只读视图与编辑预览共用同一渲染管线。输出不含可执行脚本;本地图片以占位符交付,不输出可加载地址。

## Requirements

### Requirement: 渲染必须支持 GFM 扩展
渲染必须(SHALL)支持表格、删除线、任务列表与脚注等 GFM 语法。

#### Scenario: GFM 语法被渲染
- **WHEN** 文档包含表格、删除线文本、任务列表或脚注
- **THEN** 输出 HTML 包含对应的结构化元素

### Requirement: 输出必须经白名单净化
输出 HTML 必须(SHALL)通过白名单净化:不含脚本与事件处理器属性;链接仅 http(s) 携带 href 且附带 rel noopener noreferrer;相对 URL 与其他协议必须被拒绝。

#### Scenario: 内联脚本被移除
- **WHEN** 文档中出现 `<script>` 或带 on* 属性的元素
- **THEN** 输出 HTML 中不存在脚本内容或事件处理器

#### Scenario: http(s) 链接保留 href
- **WHEN** 链接目标以 http:// 或 https:// 开头
- **THEN** 输出保留 href,并携带 rel noopener noreferrer

#### Scenario: 非 http(s) 链接不带 href
- **WHEN** 链接目标是相对路径或其他协议
- **THEN** 输出保留链接文本但不带 href

### Requirement: 本地图片必须只以占位符出现
指向工作区内允许图片类型的相对路径图片必须(SHALL)渲染为带 data-local-image 属性(值为工作区相对路径)的 img 元素,永远不输出 src;远程、data:、绝对路径、超出工作区或缺失的图片必须被丢弃,仅保留 alt 文本。

#### Scenario: 本地相对图片生成占位符
- **WHEN** 文档引用同工作区内允许类型的相对路径图片且文件存在
- **THEN** 输出 `<img data-local-image="相对路径">`,无 src 属性

#### Scenario: 不可加载的图片保留 alt 文本
- **WHEN** 图片是远程 URL、data: URI、绝对路径、工作区外路径或文件缺失
- **THEN** 图片标签被移除,alt 文本保留在输出中

### Requirement: 渲染目标必须受工作区约束
渲染请求的文档路径必须(SHALL)解析为工作区内常规文件,且扩展名为 `.md` / `.markdown`。

#### Scenario: 工作区外的渲染目标被拒绝
- **WHEN** 渲染请求携带的文档路径不在工作区内
- **THEN** 返回 OUTSIDE_WORKSPACE 错误,不产生 HTML