# Proposal

## Why

产品已确立"垂直 OpenSpec/SDD 审阅"的定位,而 mdreader 这个名字向外传达的是通用 Markdown 工具,与实际方向不符,给使用者错误预期。趁在途 change 尚未归档、产品仍为内部使用,一次性完成更名成本最低。

## What Changes

- 显示全名统一为 **OpenSpecMarkdownReader**:窗口标题、界面主标题、README/文档标题、Tauri `productName`(即 NSIS 安装名)。
- 技术标识统一为 **osmr**:npm 包名、Cargo 包名与库名(`osmr` / `osmr_lib`)、exe 与进程名、构建脚本引用与构建缓存目录。
- bundle identifier 定为 **`pro.qyun.osmr`**(自有域名 qyun.pro 反写);看门狗回归脚本的进程匹配正则随之更新。
- 存储命名空间统一改为 `osmr`:localStorage 键 `osmr.appearance.v1`、`osmr:scan-exclude:<路径>`;应用数据子目录 `<app_data_dir>/osmr`。**BREAKING**:更名前的已存设置与数据不再被读取。
- 内置字体别名改为 `OSMR HarmonyOS Sans SC` / `OSMR JetBrains Mono`,字体栈、设置面板、相关测试同步。
- 仓库文档中的仓库地址更新为 `https://gitee.com/mnongclub/osmr`(真实 gitee 仓库的重命名需仓库拥有者操作)。
- 仓库根目录 `D:\mdreader` 重命名为 `D:\osmr`(一次性,需重启会话)。
- 活跃 spec 与在途 change 中的旧名同步修正;归档 change 保持原样(历史记录)。

## Capabilities

### New Capabilities
- `product-identity`:产品命名契约。锁定显示全名 OpenSpecMarkdownReader、技术标识 osmr、bundle identifier `pro.qyun.osmr`、窗口与界面标题、存储键与字体别名的命名空间;后续任何品牌调整作为该能力的 delta 演进,避免命名散落改动。

### Modified Capabilities
无。

## Impact

- 源码与脚本:package.json / Cargo.toml / tauri.conf.json / index.html / 前端组件与样式 / 全部 Rust 测试的 crate 导入 / scripts 下 5 个脚本(build、bench、watchdog 正则等)。
- 文档与 OpenSpec:README、CLAUDE.md、docs/ecosystem-research.md、活跃 spec(ui-icons 描述行)、在途 change(workspace-persistence)。
- 构建:Cargo.lock 包名随 cargo 重建,target 缓存全部失效。
- 数据:应用数据目录随 identifier 变更为新路径;已保存的外观设置与扫描排除项被重置。
- 发布:无外部用户;gitee 远程仓库需手动重命名。