# editing-sessions Specification

## Purpose

后端权威的编辑会话与原子保存:只有经由编辑会话的保存操作才能修改磁盘上的文档。外部修改将被冲突检测拦截,写入失败不破坏原文件。

## Requirements

### Requirement: 编辑会话全局唯一
同一时间至多存在一个编辑会话;已有会话时请求建立新会话必须(SHALL)返回 EDIT_SESSION_ACTIVE;会话在显式结束或切换工作区时被清除。

#### Scenario: 已有会话时再建立新会话
- **WHEN** 一个文档处于编辑状态时请求进入另一个文档的编辑模式
- **THEN** 返回 EDIT_SESSION_ACTIVE,现有会话保持不变

#### Scenario: 结束会话后可建立新会话
- **WHEN** 显式结束当前编辑会话后请求建立新会话
- **THEN** 新会话成功建立

#### Scenario: 切换工作区清除会话
- **WHEN** 打开新工作区后调用保存
- **THEN** 旧会话已失效,保存返回 NO_EDIT_SESSION

### Requirement: 建立会话必须通过哈希基线校验
进入编辑模式必须(SHALL)携带前端读取到的哈希,且必须与磁盘当前 SHA-256 一致才能建立会话;不一致必须返回 CONFLICT,不得改变任何会话状态。

#### Scenario: 文件被外部修改后进入编辑
- **WHEN** 前端持有的哈希与磁盘当前内容不符时请求建立会话
- **THEN** 返回 CONFLICT(含期望与实际哈希),会话不建立

### Requirement: 保存只接受会话凭证与文本
保存命令只接受会话 id 与文本内容;目标路径与编码由后端持有的会话决定,前端不能将写入重定向到其他文件;无活动会话必须(SHALL)返回 NO_EDIT_SESSION,会话 id 不匹配必须返回 EDIT_SESSION_MISMATCH。

#### Scenario: 只读模式下保存被拒绝
- **WHEN** 没有活动编辑会话时调用保存
- **THEN** 返回 NO_EDIT_SESSION,磁盘不变

#### Scenario: 会话 id 不匹配
- **WHEN** 保存携带的会话 id 与当前会话不符
- **THEN** 返回 EDIT_SESSION_MISMATCH,磁盘不变

### Requirement: 保存前必须重检磁盘冲突
保存时必须(SHALL)重新读取磁盘字节并与会话基线哈希比较;不一致必须拒绝保存并返回 CONFLICT,不得改动磁盘文件。

#### Scenario: 编辑期间文件被外部修改
- **WHEN** 会话建立后磁盘文件内容发生变化,随后请求保存
- **THEN** 返回 CONFLICT,磁盘保持外部修改后的内容

### Requirement: 保存必须原子且失败无损
写入必须(SHALL)通过同目录临时文件完成后原子替换;任何失败都必须保证原文件保持原样;Windows 上短暂的文件占用必须做有限次重试。

#### Scenario: 保存成功
- **WHEN** 会话有效且磁盘无冲突时请求保存
- **THEN** 文档内容被替换为新文本编码后的字节,临时文件不残留

#### Scenario: 替换失败时原文件无损
- **WHEN** 原子替换因系统原因失败
- **THEN** 返回错误,原文件内容未被修改,临时文件被清理

### Requirement: 保存必须还原 BOM 与行尾风格
保存必须(SHALL)按会话记录的 had_bom 与 eol 编码:CRLF 文档恢复 CRLF,带 BOM 文档恢复 BOM;保存成功后基线哈希必须更新为新内容,允许连续保存。

#### Scenario: CRLF 且带 BOM 的文档保存后风格不变
- **WHEN** 编辑一个 CRLF + BOM 文档并保存
- **THEN** 磁盘字节保持 CRLF 行尾与 BOM 前缀

#### Scenario: 连续保存
- **WHEN** 首次保存成功后再做修改并再次保存
- **THEN** 第二次保存成功,基线哈希随之推进

### Requirement: 保存内容受 64 MiB 上限约束
编码后超过 64 MiB 的内容必须(SHALL)拒绝保存并返回 FILE_TOO_LARGE,磁盘不变。

#### Scenario: 超大内容保存被拒绝
- **WHEN** 待保存内容编码后超过 64 MiB
- **THEN** 返回 FILE_TOO_LARGE,不写入磁盘