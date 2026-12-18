# product-identity Specification

## Purpose

产品命名与身份的单一契约：锁定显示全名 OpenSpecMarkdownReader、技术标识 osmr、bundle identifier 与各类数据命名空间，品牌信息不散落在实现中，后续任何品牌调整对该能力走 delta。

## Requirements

### Requirement: 显示全名为 OpenSpecMarkdownReader

产品对用户显示的完整名称 SHALL 为 OpenSpecMarkdownReader；主窗口标题与界面主标题 SHALL 使用该名称，不得出现更名前的旧名。

#### Scenario: 主窗口标题与界面主标题显示全名

- **WHEN** 用户启动应用并查看主窗口标题栏与界面主标题
- **THEN** 二者均显示 OpenSpecMarkdownReader，无旧名残留

### Requirement: 构建产物与依赖使用 osmr 技术标识

可执行文件、npm 包名、Cargo 包名与库名 SHALL 使用小写标识 osmr（exe 为 osmr.exe、库为 osmr_lib），运行进程名随之派生，构建脚本按 osmr 定位产物与进程。

#### Scenario: 可执行文件以 osmr 命名

- **WHEN** 用户构建应用或运行开发实例
- **THEN** 产物可执行文件名为 osmr.exe，运行中进程名与之对应

### Requirement: bundle identifier 固定为 pro.qyun.osmr

应用 bundle identifier SHALL 为 pro.qyun.osmr，作为 Windows 安装识别、升级检测与应用数据目录的根。

#### Scenario: 安装记录与应用数据目录以 identifier 为根

- **WHEN** 用户安装应用并查看 Windows 应用数据目录
- **THEN** 安装记录使用该 identifier，应用数据位于以 pro.qyun.osmr 命名的路径下

### Requirement: 持久化数据位于 osmr 命名空间

应用持久化数据（本地存储键、应用数据子目录）SHALL 使用 osmr 命名空间；更名前的旧命名空间数据不自动迁移、不被读取。

#### Scenario: 设置与扫描排除项写入新命名空间

- **WHEN** 用户保存外观设置或工作区扫描排除项
- **THEN** 外观设置写入以 osmr 开头的本地存储键（`osmr.appearance.v1`），文件数据位于应用数据目录下的 `osmr` 子目录：工作区私有数据容器存放于 `<app_data>/osmr/workspaces/<key>/data.json`，扫描排除项写入其中的 `scan-exclude` 命名空间

#### Scenario: 旧命名空间数据不被读取

- **WHEN** 同一 Windows 用户此前保存过更名前应用的数据，随后运行更名后的应用
- **THEN** 应用不读取旧命名空间中的键与文件，以默认状态启动

### Requirement: 内置字体 CSS 别名使用 OSMR 前缀

内置默认字体的 CSS 字体族别名 SHALL 以 OSMR 为前缀（`OSMR HarmonyOS Sans SC`、`OSMR JetBrains Mono`），字体文件本身保持原样；字体选择器与设置面板等界面中显示的名称 SHALL 保持原始字体名（`HarmonyOS Sans SC`、`JetBrains Mono`），不追加前缀。

#### Scenario: CSS 字体栈使用带前缀别名

- **WHEN** 应用加载或切换使用内置默认字体
- **THEN** CSS 字体族别名以 OSMR 为前缀，渲染效果与更名前一致

#### Scenario: 字体选择器中展示原始字体名

- **WHEN** 用户在字体设置中查看或选择内置默认字体
- **THEN** 字体选择器显示 `HarmonyOS Sans SC` 与 `JetBrains Mono` 原始名称，不带 OSMR 前缀