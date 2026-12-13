# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

任何使用 AI 辅助 OpenSpec/SDD 开发的单人开发者，在桌面环境中审阅工具链生成的 proposal、spec、task 等 Markdown 文档与 YAML 配置，需要在不离开应用的前提下完成长文档通读、查找、必要修改与文档切换。普通 Markdown 阅读是次要场景。

## Product Purpose

OpenSpecMarkdownReader 是一款专注 OpenSpec/SDD 文档审阅的桌面应用：把分散在工作区中的 Markdown 与 YAML 文档以舒适、清晰、低干扰的方式呈现，降低长文档审阅的阅读与认知负担；同时为普通 Markdown 文件提供友好的阅读体验。成功意味着长时间审阅仍然舒适，查看、查找与必要编辑不必切换到其他工具。

## Positioning

以「阅读舒适优先」为不可替代之处：为长时间审阅 SDD 文档设计的纸面阅读体验（阅读内容始终是视觉焦点、低刺激克制的界面框架、稳定的排版与行宽），叠加工作区级的安全与离线约束——这是通用 Markdown 阅读器与代码编辑器难以同时提供的组合。

## Operating Context

- AI 辅助的 OpenSpec/SDD 工作流：工作区内是工具生成的 Markdown 文档与 YAML 配置，审阅以通读、查找、少量修改为主。
- 桌面环境（Tauri 2 WebView 外壳），单窗口、单活动文档；当前发布 Windows 10+ 版本，未来可能支持 macOS（未承诺时间）。
- 本地文件夹工作区，以及通过 SSH/SFTP 连接的远程工作区（只读）。
- 应用内更新：构建期固定 stable / dev 通道与签名验签，经内网静态更新服务分发。
- 界面文案以中文为主；被审阅文档中英文混排（中英文字体可独立设置）。

## Capabilities and Constraints

已实现的能力：

- Markdown 渲染：`pulldown-cmark` 解析 + `ammonia` 白名单清洗；本地图片经受控通道读取；代码块与行内代码始终等宽。
- YAML 只读、结构感知的文本视图，不提供编辑。
- 工作区扫描与变更监听：目录树扁平化 + 虚拟滚动；本地与远程工作区行为一致。
- 远程工作区（SSH/SFTP）只读访问；首次连接 TOFU 指纹锁定，指纹变更一律拒绝；凭据存入系统凭据管理器（当前实现为 Windows 凭据管理器）。
- 文档内查找覆盖只读可见文本与编辑源文本；大小写不敏感；静态高亮上限 5,000，匹配总数与导航不受上限影响。
- 编辑会话：只读模式由后端强制；保存仅接受会话 ID 与文本，SHA-256 冲突检测，同目录临时文件 + 原子替换。
- 字体设置：中英文字体独立选择；内嵌默认字体 HarmonyOS Sans SC 与 JetBrains Mono，离线可用；设置即时生效并跨重启保留。
- 工作区现场恢复、窗口关闭安全确认、签名自动更新（当前仅面向 Windows，stable / dev 双通道）。
- 设置面板按「外观 / 更新 / 关于」分组，左侧分类导航。

约束：

- 仅支持 UTF-8（可含 BOM，保留原 BOM 与 LF/CRLF 风格）；文档读取上限 64 MiB，图片上限 32 MiB。
- 仅支持 `.md` / `.markdown` / `.yml` / `.yaml`；不浏览独立 HTML 文件；不提供导出、文件创建、删除、移动或重命名。
- 单窗口、单活动文档；不提供标签页或并排视图。
- 远程工作区只读，不支持远程编辑或保存。
- 安全边界：CSP 禁止脚本与远程资源；前端不直接接触文件系统、不具备网络能力；网络仅由后端发起，且只连接用户配置的远程工作区与构建期固定的更新端点。
- 路径统一规范化并按组件校验位于授权工作区内，拒绝 `..` 与符号链接。

## Brand Commitments

- 显示全名为 OpenSpecMarkdownReader（主窗口标题与界面主标题）；技术标识 `osmr`；bundle identifier `pro.qyun.osmr`；持久化命名空间以 `osmr` 开头；内置字体别名使用 OSMR 前缀。
- 更名前的旧名不得出现在界面中；旧命名空间数据不迁移、不被读取。
- 视觉约束是绑定承诺：阅读纸面始终是视觉焦点、低刺激克制、长阅读排版舒适、语义色角色跨主题稳定；新增主题与控件不得弱化。详见 `openspec/specs/visual-style/spec.md`。

## Evidence on Hand

- 20 份能力 spec：`openspec/specs/*/spec.md`（产品身份、阅读、编辑、工作区、远程、安全、设置、视觉等）。
- OpenSpec change 与归档：`openspec/changes/`（含 `archive/`）。
- `README.md`：构建、更新通道、远程工作区、字体设置与已知限制。
- 内嵌字体与许可全文：`src/assets/fonts/` 及 `LICENSES/`。
- 测试：前端 Vitest（`tests/`），Rust 单元/集成/性能测试（含 SC-001/SC-002 预算）；手工验收用 SFTP fixture（`src-tauri/examples/fixture_sftp_server`）。
- 无营销站点、无用户评价或案例、无公开基准；不要虚构此类材料。

## Product Principles

1. 阅读舒适优先：长阅读的舒适度是不可漂移的底线；界面框架不与阅读内容争夺注意力，排版、行宽与视觉层次为长时间审阅服务。
2. 审阅而非管理：聚焦查看、查找与必要编辑，不承担文件管理职责（无创建、删除、移动、重命名、导出）。
3. 安全由后端强制：前端不直接接触文件系统与网络；路径必须位于授权工作区内；写入只能经编辑会话；远程工作区只读。
4. 离线可靠、网络最小化：本地阅读与编辑不依赖网络；网络仅限用户配置的远程工作区与构建期固定的更新端点。
5. SDD 工作流优先：OpenSpec/SDD 生成的 Markdown/YAML 是首要内容类型，普通 Markdown 作为兼容场景获得同等友好的阅读体验。

## Accessibility & Inclusion

- 阅读正文、标题、链接与主要界面文字满足 WCAG AA 普通文本对比度要求，明暗主题一致。
- 状态不得只靠颜色传达；键盘焦点必须清晰可见；遵循系统「减少动态效果」；光标语义与真实交互能力一致。
- 细节约束见 `openspec/specs/visual-style/spec.md`。