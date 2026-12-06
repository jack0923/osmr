# Spec Delta

## ADDED Requirements

### Requirement: 查找必须覆盖 YAML 视图
YAML 视图打开时,查找必须(SHALL)在该视图显示的文本(含注释)中生效,沿用字面量匹配、大小写不敏感、计数与循环导航语义;静态高亮上限在此作用域同样适用。

#### Scenario: 在 YAML 视图中查询
- **WHEN** 打开 YAML 文档并在其中输入查询
- **THEN** 匹配覆盖视图中的可见文本,计数与上一个/下一个导航基于 YAML 视图作用域