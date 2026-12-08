# Tasks

## 1. 现场快照数据模块

- [x] 1.1 新建 `src/features/workspace/readingSession.ts`:定义 `reading-session` 命名空间常量、v1 快照形状(`documents` / `activeIndex` / `scrollTop` / `selection` / `contentHash`)、序列化与解析校验(版本、结构、`isSafeRelativePath`、非负整数),非法结构整体作废、单项越界丢弃;用 `tests/reading-session.test.ts` 覆盖合法、坏版本、危险路径、越界数值与空快照场景并全部通过
- [x] 1.2 实现只读正文容器内文字选区的偏移编解码(跨文本节点、折叠选区、端点不在容器内的拒绝),用合成 DOM 的单元测试验证往返一致与越界安全丢弃

## 2. 现场捕获与落盘

- [x] 2.1 `DocumentView` 为只读正文容器挂接被动 `scroll` 与 `selectionchange` 监听,按约 400 ms 防抖上报现场(文档打开时立即上报),并在编辑模式下不上报;组件测试模拟滚动与选区变化,断言上报节流与编辑态静默
- [x] 2.2 `App` 实现现场落盘:文档成功打开即写入、切换工作区前强制捕获并在调用 `openWorkspace` 之前 await 写入、内容未变化跳过写入、失败静默不阻塞;测试断言写入发生在打开新工作区之前且存储失败时切换照常完成

## 3. 恢复编排

- [x] 3.1 `useWorkspace.openWorkspace` 成功后读取 `reading-session` 并解析活动文档;无有效快照时回退 `last-document` 末项;启动自动恢复效应改为复用同一路径,不再单独读取 `last-document`;扩展 `tests/workspace-restore.test.tsx` 覆盖快照恢复、回退与两者皆无三种结果
- [x] 3.2 `App` 一次性消费待恢复项:经普通打开流程打开文档并把位置数据交给 `DocumentView`,文档不在或读取失败时清错并停在待选态,StrictMode 下不重复恢复;更新 `tests/last-document-restore.test.tsx` 覆盖手动打开同样衔接与失败安静回退

## 4. 滚动与选区还原

- [x] 4.1 `DocumentView` 在渲染完成后应用 `clamp(记录值, 0, scrollHeight - clientHeight)` 的滚动位置;哈希一致时按文本偏移重建选区(不聚焦、不抢焦点),不一致或映射失败时放弃选区;恢复应用前暂停自动写入,防止 0 位置回写覆盖快照;新增组件测试断言哈希门控、越界丢弃与写入暂停
- [x] 4.2 恢复锚定期在正文图片 `load` 时重复应用目标偏移,首次用户滚动输入或超时后停止,避免图片异步加载导致跳位;测试验证监听解除时机,并在 `tauri dev` 中人工确认无视觉跳变

## 5. 集成验证

- [x] 5.1 运行 `npm run verify:quick`,前端切片(typecheck → 前端测试 → eslint)全部通过;若 diff 意外命中其他切片,按脚本自动追加并全部通过
- [x] 5.2 用 `tauri dev` 热更新实例人工验证:切换工作区再切回还原文档/滚动/选区;关闭重启还原滚动与选区;最近列表手动打开同样衔接;文档删除、内容外部修改、快照损坏时安静降级且无闪烁
- [x] 5.3 运行 `openspec validate restore-workspace-session --strict` 通过,确认规格增量与实现一致

## Workflow follow-up

- 实现完成并经用户确认后,走 `openspec-verify-change` 校验,再用 `openspec-archive-change` 归档并更新主规格。
- 归档后按项目约定运行 `npm run verify:quick` 复核工作树状态。