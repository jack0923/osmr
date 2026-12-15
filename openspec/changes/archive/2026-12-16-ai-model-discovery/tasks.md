# Tasks

## 1. 在线目录解析、过滤与缓存（Rust）

- [x] 1.1 重写 `ai/catalog.rs`：复用 `reqwest` + `serde`，不引入 `models-dev-rs`、不维护具体供应商与模型 ID 清单；按 provider/model 逐条容错解析 models.dev、按协议过滤、限制响应和条目大小；无有效目录保留旧缓存。仅原生对应条目可使用协议默认端点，拒绝模板/非 HTTPS 等非法地址。支持模型级 `provider.api` / `provider.npm` 覆盖，缺省时继承供应商字段，拒绝不支持协议及不安全地址；测试覆盖真实结构脱敏 fixture、单条异常与整体错误、模型级端点及协议、过滤与排序。
- [x] 1.2 `persistence.rs` 增加 `ai-catalog.json` 读写（`read_ai_catalog` / `write_ai_catalog`，版本化信封 + 容错）；实现 `AiCatalogView` 构建（合并 discovered 模型、TTL 24 小时 `stale` 判定、DTO 不暴露 `baseUrl` / `protocol`）；验证单测覆盖跨重启保留、损坏/版本不符读为无缓存、陈旧判定、合并优先与 DTO 字段。
- [x] 1.3 `error.rs` 增加 `AI_CATALOG_FAILED` 并补充序列化断言；验证错误码单测通过。

## 2. 目录获取、官方发现与刷新编排（Rust）

- [x] 2.1 `src-tauri/Cargo.toml` 为 `reqwest` 增加 `system-proxy` 特性；验证 `cargo test` 通过且依赖树不含 aws-lc。
- [x] 2.2 新增 `ai/refresh.rs`：实现目录获取（GET 固定 models.dev 端点，网络/解析失败映射 `AI_CATALOG_FAILED`）与当前所选、已保存密钥且端点已确认的供应商 `/models` 发现（OpenAI 兼容、Anthropic、Gemini；结果与目录并集合并，不宣称全部可用；不查询其他供应商；单家失败静默；错误与日志不含密钥）；用本地 TCP mock 验证三种协议、认证、响应解析与范围控制。
- [x] 2.3 实现刷新编排 `refresh_catalog` 与 `AppState` 刷新互斥闸门（等待后若已有刷新完成则直接返回缓存、不重复请求）；失败保留旧缓存、无缓存失败返回 `AI_CATALOG_FAILED`；验证测试覆盖并发不重复请求与失败回退。

## 3. Tauri 命令

- [x] 3.1 `commands/ai.rs`：`ai_catalog` 改为返回 `AiCatalogView`（只读缓存不联网）；新增异步 `ai_catalog_refresh`；`ai_config_get` / `ai_config_set` / `ai_key_set` 按当前缓存目录校验 provider；`ai_model_test` 从目录取 `base_url` 与协议；`persistence::read_ai_config` 保留形状校验、provider 归属校验移至命令层；`lib.rs` 注册新命令；验证命令测试在未打开工作区时全部通过、`npm run verify:rust` 通过。

- [x] 3.2 实现后端端点校验与用户确认门禁：受限命令展示并确认当前目录的规范化地址，按 provider + 端点持久化确认、拒绝目录变更竞态；测试与发现统一执行目标地址/DNS 校验并禁携密重定向，允许系统 TUN/fake-IP 虚拟地址，显式 HTTP/环境代理无法保证安全时拒绝发送。测试覆盖首次确认、拒绝、变更、DNS 重绑定、代理、TUN/fake-IP 与重定向，确认密钥未发送至未授权目标。

## 4. 前端类型、命令封装与数据层

- [x] 4.1 `src/types/ipc.ts` 与 `src/api/commands.ts`：`AiModel`、`AiCatalogView`、`AI_CATALOG_FAILED` 错误码、`aiCatalog()` 新返回形状、新增 `aiCatalogRefresh()`；验证 `npx tsc --noEmit` 通过。
- [x] 4.2 更新 `src/features/settings/aiModel.ts`：模型查找适配 `models` 命名、错误码到文案补充 `AI_CATALOG_FAILED`；验证对应 vitest 单测通过。
- [x] 4.3 扩展 `useAiModel`：读取目录视图、`stale` 时自动后台刷新、显式 `refreshModels()`（防重复、失败保留旧列表并给可读错误）、刷新后重新读取配置；验证 hook 测试覆盖缓存有效不刷新、过期自动刷新、显式刷新成功/失败、刷新中不重复请求、刷新不改已保存配置、加载失败可重试。

## 5. 设置面板「模型」分组与文档

- [x] 5.1 更新 `AiModelPanel`：服务商下拉按已保存密钥分组（`optgroup`）、模型列表来自目录/发现视图、新增「刷新模型列表」按钮与状态/错误、无缓存空态与重试、服务商文档链接、已保存但不在列表的模型保留显示；增加首次发密钥前及端点改变后的目标展示与用户确认；验证组件测试覆盖各状态及拒绝确认不发请求。
- [x] 5.2 扩展 `.settings-ai-*` 样式（刷新行与状态），沿用语义 token；验证 `npm run verify:frontend` 通过，并在最小窗口人工确认无横向溢出、切换分组无高度跳变。
- [x] 5.3 扩展 `tests/settings.test.tsx` 模型分组场景：无缓存自动刷新后展示列表、自动刷新失败回退缓存、显式刷新与失败提示、刷新不覆盖已保存配置；验证 `npx vitest run tests/settings.test.tsx` 通过。
- [x] 5.4 更新 README 的模型设置说明（在线目录来源、缓存与刷新时机、官方模型发现、隐私与联网时机、无硬编码清单）。

## 6. 集成与人工验证

- [x] 6.1 运行 `npm run verify:quick`，确认前端与 Rust 切片全部通过且未命中性能热路径。
- [x] 6.2 使用 `npm run tauri dev` 人工验证：首次打开模型分组在线获取目录并展示供应商与模型；切换服务商与模型生效；已保存密钥服务商刷新后出现官方发现模型；断网/失败时给出可读提示并回退缓存；刷新进行中不可重复触发；刷新不改已保存配置；如用户提供真实密钥验证连接测试成功。
- [x] 6.3 按现有 cargo-xwin 流程验证 Windows 目标可编译：`XWIN_ARCH=x86_64 XWIN_HTTP_RETRIES=8 npm run tauri -- build --no-bundle --runner cargo-xwin --target x86_64-pc-windows-msvc`。
- [x] 6.4 若本变更进入发布构建，先运行 `npm run verify` 全量门禁并记录结果（2026-12-16：全量门禁通过，含 SC-001/SC-002 性能测试）。
