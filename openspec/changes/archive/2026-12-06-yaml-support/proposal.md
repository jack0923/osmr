# Proposal

## Why

产品定位转向"审阅 SDD / OpenSpec 工具集生成的文档":这些产物中 Markdown(spec / plan / tasks)与 YAML(config.yaml / manifest / workflow)同等重要,而 MDReader 目前只识别 `.md` / `.markdown`,YAML 配置在扫描、树、读取、渲染全链路中完全不可见,用户无法在应用内审阅最核心的配置文档。

## What Changes

- 扫描与目录树纳入 `.yml` / `.yaml` 常规文件,与 Markdown 文档并列收集、计数与展示,通用 Markdown 浏览(双模式之一)的现有行为不变。
- `read_document` 的扩展名白名单增加 `.yml` / `.yaml`,并在响应中新增内容类型标识(`markdown` / `yaml`),前端据此选择渲染器;文档大小上限、UTF-8 解码、哈希元数据等既有约束对 YAML 同样生效。
- 文档内查找的作用域扩大:YAML 视图中的文本同样可查(沿用字面量、大小写不敏感与循环导航语义)。
- 新增 `yaml-viewing` 能力:YAML 内容以只读、结构感知的视图展示,注释保留、内容安全转义,非法 YAML 降级为原文并提示。
- 本 change 不引入编辑语义:YAML 没有编辑入口;OpenSpec 文档与 YAML 的系统级只读界限在后续 change(`openspec-project-view`)中统一落地。

## Capabilities

### New Capabilities

- `yaml-viewing`:YAML 配置内容的只读优化展示(结构感知、注释保留、安全渲染、非法内容降级)。

### Modified Capabilities

- `workspace-scanning`:扫描范围与树内容从"仅 Markdown"扩展为"Markdown 与 YAML"。
- `document-reading`:扩展名白名单与内容类型标识;YAML 复用既有解码与规格约束。
- `in-document-find`:查找作用域覆盖 YAML 视图。

## Impact

- 后端:`src-tauri/src/security/path_guard.rs`(扩展名判断)、`src-tauri/src/scan.rs`(收集规则)、`src-tauri/src/commands/document.rs`(白名单与内容类型)、`src-tauri/src/commands/workspace.rs`(事件计数口径)。
- 前端:`src/types/ipc.ts`(`DocumentContent` 增加内容类型字段)、`src/components/DocumentView.tsx`(按内容类型分流)、新增 YAML 视图组件与样式;`src/features/find` 覆盖 YAML 视图作用域。
- 测试:`src-tauri/tests/scan.rs`、`tests/workspace-scan.test.tsx`、`tests/find.test.ts`、新增 YAML 读取与视图测试。