# Proposal

## Why

应用目前只以文件夹工作区为单位打开：既不能单独打开一个文件，也无法通过“双击 Markdown 文件”或“把文件/文件夹拖到桌面图标”进入应用。用户处理单个文档时被迫先选择一个文件夹，入口过重。

## What Changes

- **单文件会话**：文件不属于任何已知工作区时，以其父目录为授权根打开；不递归扫描、不登记最近工作区、不参与启动恢复，目录树仅含该文件。
- **文件打开路由**：文件在当前工作区内则原地打开（不重扫）；在最近记录中的其他工作区则切换该工作区并打开该文件；否则进入单文件会话。已知工作区 = 当前工作区 + 最近记录中路径仍存在的本地条目，嵌套时取最深根。
- **打开请求通道**：启动参数（文件关联、拖到图标）、第二实例参数转交、窗口原生拖放、应用内“打开文件”（含 Ctrl+O）；请求统一经过未保存修改守卫。
- **启动优先级**：存在启动打开请求时跳过最近工作区的自动恢复。
- **文件关联**：安装器声明 `.md` / `.markdown` 关联，双击即交给本应用；卸载时清理。
- 单文件会话侧栏提供“打开所在文件夹”，升级为完整工作区并自动回到该文件位置。

## Capabilities

### New Capabilities

- `single-file-session`: 单文件会话的授权根、无扫描展示、不登记/不恢复、与父目录工作区共享数据、升级为完整工作区，以及文件打开路由的归属判定。
- `open-requests`: 启动参数、第二实例转交、窗口原生拖放与应用内打开文件的请求通道，多路径取舍、启动优先级、未保存守卫与文件关联安装行为。

### Modified Capabilities

- `workspace-persistence`: 启动时自动恢复最近工作区让路给启动打开请求；单文件会话不产生登记，也不参与恢复。

## Impact

- Rust：`src-tauri/src/lib.rs`（插件与启动参数）、新增打开请求/路由命令、`state.rs`（工作区模式）、`commands/workspace.rs`、`security/path_guard.rs`、`Cargo.toml`（single-instance 依赖）。
- 前端：`App.tsx`（打开请求路由与守卫）、`features/workspace/useWorkspace.ts`、`api/commands.ts`、`api/events.ts`、`components/WorkspacePicker.tsx`、空状态与侧栏。
- 配置：`tauri.conf.json` 的 `bundle.fileAssociations`。
- 平台：文件关联与第二实例为 Windows 安装版行为；开发环境用启动参数与窗口拖放验证。