# yaml-viewing Specification

## Purpose

以只读、结构感知的方式展示 YAML 配置内容,让用户在审阅 OpenSpec 文档时能够安全、清晰地阅读配置而不产生额外的认知负担。

## Requirements

### Requirement: YAML 内容必须按纯文本安全展示
YAML 内容必须(SHALL)以转义后的纯文本渲染:值中的 HTML 标签、脚本与属性字符按字面显示,绝不作为页面结构解析或脚本执行。

#### Scenario: 含 HTML 字符的值
- **WHEN** YAML 值中包含 `<script>`、`<img>` 等标签文本
- **THEN** 页面按字面显示该文本,不产生对应元素,也不执行脚本

### Requirement: 视图必须结构感知
YAML 视图必须(SHALL)对键、值、注释进行视觉区分,并显示与原文一一对应的行号;原文内容与顺序保持不变。

#### Scenario: 键值与注释可区分
- **WHEN** 打开包含键、嵌套值与注释的 YAML 文档
- **THEN** 键、值、注释以不同样式呈现,行号与原文逐行对应

### Requirement: 无效 YAML 必须降级展示
无法解析的 YAML 必须(SHALL)以原文完整展示,并附带醒目的格式错误提示;查找、滚动与选中复制不受影响。

#### Scenario: 解析失败时仍可完整阅读
- **WHEN** YAML 内容存在语法错误
- **THEN** 界面显示错误提示,原文以纯文本完整可见,查找仍然可用

### Requirement: YAML 视图必须只读
YAML 视图必须(SHALL)不提供任何编辑入口:不进入编辑模式,不建立编辑会话,保存操作不可达。

#### Scenario: 打开 YAML 文档无编辑入口
- **WHEN** 打开一个 YAML 文档
- **THEN** 界面不出现编辑入口,任何保存路径不被激活(无编辑会话则保存被拒绝)