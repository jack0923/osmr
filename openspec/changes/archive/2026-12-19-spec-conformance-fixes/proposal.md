# Proposal

## Why

规格与实现出现若干偏离：打开本地工作区或单文件会话时在校验路径前就清理旧扫描与编辑会话，导致失败的打开请求破坏当前会话；多路径打开请求总是取 `paths[0]`，首个不受支持的路径会阻塞后续受支持路径，且提示仍为“一次只能打开一个”；远程文档/图片断线后不按需重连，只返回 CONNECTION_FAILED；建立编辑会话先校验哈希再检查已有会话，导致过期哈希掩盖 EDIT_SESSION_ACTIVE；非 http(s) 链接没有 `href` 却仍显示 pointer 光标；界面文案把所有受支持文档统称为 Markdown 文件，未覆盖 YAML。

## What Changes

- **打开失败不得清理旧状态**：本地工作区、单文件会话的路径与类型校验全部通过后才取消旧扫描、清除旧编辑会话；关闭远程会话同样只在成功路径发生。被拒绝的打开请求保持当前工作区、扫描、编辑会话与最近记录不变。
- **多路径打开只取第一个受支持者**：启动参数与运行中打开请求（第二实例/窗口拖放）依次校验路径，跳过不存在、不支持扩展名等不受支持路径，只处理首个受支持的目录或 Markdown/YAML 文档；多路径时提示其余已被忽略，仅单路径无效时走既有错误提示/回退流程。
- **远程读取按需重连**：读取远程文档或图片前若会话已断开则执行现有有界重连，传输失败时强制重连后重试一次；重连失败返回 CONNECTION_FAILED，不改变远程工作区状态与已加载内容。
- **编辑会话占用优先**：已有活动编辑会话时先返回 EDIT_SESSION_ACTIVE，再执行远程只读、扩展名与哈希基线校验。
- **光标语义与能力一致**：仅带 `href` 的可点击链接显示 pointer；Markdown 渲染的非 http(s) 链接不输出 `href`，保持普通箭头。
- **文案覆盖 Markdown 与 YAML**：扫描、空态、文件计数、目录树无障碍名称与文件对话框标题改用覆盖两类受支持文档的表述。

## Capabilities

### New Capabilities

（无——本变更修正既有能力实现与规格的一致性。）

### Modified Capabilities

- `workspace-scanning`: 明确校验通过前不得清理旧扫描与编辑会话；文档计数与空态等界面文案必须覆盖 Markdown 与 YAML。
- `single-file-session`: 被拒绝的单文件打开请求必须保持当前工作区、扫描、编辑会话与数据不变。
- `open-requests`: 明确受支持路径范围与多路径筛选行为，不受支持路径不阻塞后续受支持路径。
- `remote-workspace`: 明确断线后的远程读取按需有界重连及失败返回 CONNECTION_FAILED。
- `editing-sessions`: 明确已有活动会话优先于哈希基线校验返回 EDIT_SESSION_ACTIVE。
- `visual-style`: 明确 pointer 仅用于带有效 `href` 的可点击链接，非 http(s) 链接使用普通箭头。

## Impact

- **Rust**：`src-tauri/src/commands/workspace.rs`、`open.rs`、`document.rs`、`image.rs`、`commands/mod.rs`；相关集成/单元测试。
- **前端**：`src/App.tsx`、`src/features/workspace/useWorkspace.ts`、`src/components/WorkspaceTree.tsx`、`src/styles/app.css` 及共享打开路径筛选辅助模块；相关 RTL 与样式守卫测试。
- **规格**：新增 `workspace-scanning`、`single-file-session`、`open-requests`、`remote-workspace`、`editing-sessions`、`visual-style` delta；另做两处直接规格事实修正（字体设置持久化位置、YAML 不进入编辑会话）。
