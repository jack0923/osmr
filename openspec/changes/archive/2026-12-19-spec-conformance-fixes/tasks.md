# Tasks

## 1. 打开失败保留旧会话

- [x] 1.1 `open_workspace_impl` 与 `open_file_impl` 在校验全部通过后才调用 `reset_active_sessions`，拒绝路径不改变当前工作区、扫描与编辑会话；核对远程打开与其他 `reset_active_sessions` 调用点
- [x] 1.2 补充 Rust 测试：打开失败时活动扫描（取消标志未置位）与编辑会话保持不变，当前工作区不变

## 2. 多路径打开只取首个受支持者

- [x] 2.1 新增前端路径筛选辅助（依赖后端 `resolveOpenPath` 判定受支持路径），`App.tsx` 运行中打开与 `useWorkspace.ts` 启动打开均按首个受支持路径处理，多路径提示其余已忽略；单路径无效保持既有提示/回退
- [x] 2.2 更新并补充前端测试：多路径首项有效、首项无效次项有效、全部无效回退、提示文案与调用次数

## 3. 远程读取按需重连

- [x] 3.1 在命令共享层实现远程 SFTP 读取前按需有界重连与传输失败后重连重试一次；接入远程文档读取与远程图片读取，重连失败返回 CONNECTION_FAILED
- [x] 3.2 补充远程集成测试：断开后读取文档/图片自动重连成功；服务端不可达时返回 CONNECTION_FAILED 且工作区状态不变

## 4. 编辑会话占用优先

- [x] 4.1 `begin_edit_impl` 在读取/哈希校验前检查已有活动会话并返回 EDIT_SESSION_ACTIVE；补充“已有会话 + 过期哈希”测试

## 5. 非 http(s) 链接无 pointer

- [x] 5.1 `src/styles/app.css` 将 pointer 规则收窄到 `.markdown-body a[href]`；补充样式守卫断言与 Markdown 渲染链接断言

## 6. 文案覆盖 Markdown 与 YAML

- [x] 6.1 更新 `App.tsx`、`WorkspaceTree.tsx`、`useWorkspace.ts` 中用户可见文案，覆盖 Markdown 与 YAML 文档；同步更新受影响测试断言

## 7. 验证与归档

- [x] 7.1 运行 `npm run verify:quick` 全绿
- [x] 7.2 校验并归档 OpenSpec change，运行 `openspec validate --specs` 通过
- [x] 7.3 直接修正 `font-settings` 持久化位置与 `editing-sessions` YAML 只读事实，并复核校验
