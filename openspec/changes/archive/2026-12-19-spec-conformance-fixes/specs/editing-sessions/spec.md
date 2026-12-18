# Spec Delta

## MODIFIED Requirements

### Requirement: 编辑会话全局唯一
同一时间至多存在一个编辑会话;已有会话时请求建立新会话必须(SHALL)返回 EDIT_SESSION_ACTIVE,该检查先于哈希基线、扩展名与文件内容校验;会话在显式结束或切换工作区时被清除。

#### Scenario: 已有会话时再建立新会话
- **WHEN** 一个文档处于编辑状态时请求进入另一个文档的编辑模式
- **THEN** 返回 EDIT_SESSION_ACTIVE,现有会话保持不变

#### Scenario: 已有会话且请求哈希过期
- **WHEN** 一个文档处于编辑状态时,请求以过期哈希为另一文档建立编辑会话
- **THEN** 返回 EDIT_SESSION_ACTIVE,现有会话保持不变,不产生新的会话状态

#### Scenario: 结束会话后可建立新会话
- **WHEN** 显式结束当前编辑会话后请求建立新会话
- **THEN** 新会话成功建立

#### Scenario: 切换工作区清除会话
- **WHEN** 打开新工作区后调用保存
- **THEN** 旧会话已失效,保存返回 NO_EDIT_SESSION
