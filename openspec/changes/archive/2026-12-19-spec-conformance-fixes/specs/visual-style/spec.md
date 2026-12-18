# Spec Delta

## MODIFIED Requirements

### Requirement: 光标语义必须与交互能力一致

悬停光标 SHALL 只表达真实存在的交互能力：文本光标 SHALL 仅用于真正可编辑的控件，pointer SHALL 仅用于可点击的元素，不可编辑、不可点击或禁用的区域一律使用普通箭头；不得引入与现有能力不符的光标，无对应交互时统一回落普通箭头。阅读正文中的链接仅当带有有效 `href`（http/https）且确实可点击时使用 pointer；不具有有效 `href` 的链接（包括非 http(s) 链接）MUST 使用普通箭头。

#### Scenario: 只读内容使用普通箭头

- **WHEN** 鼠标悬停在只读模式下的正文、标题、代码、YAML 源码，或编辑模式下的渲染预览区
- **THEN** 光标为普通箭头；即使文本可以被选中复制，也不显示文本光标

#### Scenario: 可编辑控件使用文本光标

- **WHEN** 鼠标悬停在编辑模式的源文本编辑区、查找或设置中的输入控件上
- **THEN** 光标为文本光标，提示该区域可以输入

#### Scenario: 可点击元素使用 pointer

- **WHEN** 鼠标悬停在按钮、链接、可展开项、目录树行等可点击区域
- **THEN** 光标为 pointer；不可点击区域不使用 pointer

#### Scenario: 非 http(s) 链接使用普通箭头

- **WHEN** 鼠标悬停在 Markdown 正文中指向本地路径、相对路径或其他非 http(s) 目标的链接上
- **THEN** 该链接没有可点击的 `href`，光标保持普通箭头，不显示 pointer

#### Scenario: 禁用控件使用普通箭头

- **WHEN** 鼠标悬停在禁用状态的按钮或其他控件上
- **THEN** 光标为普通箭头，不显示 not-allowed 或其他拒绝含义的光标

#### Scenario: 未提供的交互不引入特殊光标

- **WHEN** 任何区域没有拖拽、等待、帮助等对应交互能力
- **THEN** 不使用 resize、wait/progress、help、crosshair 等特殊光标，一律回落为普通箭头

#### Scenario: 切换主题光标语义不变

- **WHEN** 用户切换主题或系统明暗外观变化
- **THEN** 各区域的光标语义保持不变，光标只随交互能力变化，不随主题变化
