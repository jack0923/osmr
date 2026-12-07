# Design

## Context

动机与范围见 proposal.md;行为契约见 specs/product-identity/spec.md。

当前旧名 `mdreader` / `MDReader` 散布于约 50 个文件、137 处(大小写敏感统计,另含 `Mdreader` 混合变体与 `.mdreader-save-`、`mdreader:scan-exclude:` 等拼接词)。identifier 为 `com.mdreader.desktop`;git 远程为 `git@gitee.com:mnongclub/mdreader.git`;在途 change workspace-persistence 的实现代码与文档基于旧名构建。归档 change 是历史记录,不修改;git 历史不重写。

## Goals / Non-Goals

**Goals:**

- 更名完成后,全仓除 `openspec/changes/archive/` 与 git 历史外,旧名的任何大小写变体归零,并可用一条 grep 命令断言。
- 命名与 product-identity 契约逐字一致。

**Non-Goals:**

- 不迁移旧数据(有意丢失,spec 已明确不读取);不重写 git 历史;不修改字体二进制文件(HarmonyOS 许可禁止修改后分发);不改任何能力行为;不动归档 change;不重绘图标(见开放问题)。

## Decisions

### D1 双名制:显示全名 + 技术标识

- 显示名 **OpenSpecMarkdownReader**:productName(即 NSIS 安装名)、窗口标题、界面主标题、README/文档标题、LICENSE 署名。
- 技术标识 **osmr**:npm 包名、Cargo `osmr` / `osmr_lib`、exe 与进程名、构建缓存目录、脚本路径引用、存储键前缀、数据子目录、临时文件前缀 `.osmr-save-`。
- 理由:长名给人读、小写 token 给机器读;延续 `mdreader → MDReader` 的双写惯例。
- 备选:全小写 osmr 作显示名 —— 放弃,标题栏无品牌感;`OSMR` 缩写作显示名 —— 放弃,用户指定全名。

### D2 identifier = pro.qyun.osmr

- 由自有域名 qyun.pro 反写;它是 Windows 上的应用身份根:安装/升级识别、`%APPDATA%/<identifier>` 数据目录、`%LOCALAPPDATA%/<identifier>`(WebView2 用户数据)。
- 影响:改名后系统视为全新应用;watchdog 脚本的进程命令行正则 `com\.mdreader\.desktop` → `pro\.qyun\.osmr`。
- 备选:保持 `com.*` 段 —— 放弃,无域名所有佐证;用旧子域名 `pro.qyun.osmd` —— 放弃,产品标识已是 osmr。

### D3 存储命名空间整体迁到 osmr,不向后读

- localStorage:`osmr.appearance.v1`、`osmr:scan-exclude:<路径>`;文件数据:`<app_data_dir>/osmr/`。
- 旧键与旧目录不读取、不迁移——用户少且内部使用,迁移逻辑是永远的债务。
- 备选:启动时读旧键导入 —— 放弃,理由同上。

### D4 字体只改别名,文件不动

- CSS 别名与设置面板:`MDReader HarmonyOS Sans SC` → `OSMR HarmonyOS Sans SC`、`MDReader JetBrains Mono` → `OSMR JetBrains Mono`;`src/assets/fonts/` 二进制与 SHA-256 原样。

### D5 替换工艺:两轮大小写敏感批量替换 + 结构化修正 + 残留清零

- 第 1 轮 `MDReader` → `OpenSpecMarkdownReader`(显示名);第 2 轮 `mdreader` → `osmr`(技术标识)。
- 混合变体单独枚举(如 `MdreaderCloseTest` → `OsmdCloseTest`),不使用不区分大小写的全局替换,避免误伤自然语言。
- identifier、repository 字段、描述文案等结构字段不参与批量替换,单独手工赋新值。
- 验收命令:tasks 中记录,排除 `node_modules`、`.git`、`dist`、`temp`、`target`、`archive` 后全仓 grep,允许命中仅剩归档目录。

### D6 旧产物清理

- `node_modules/.cache/mdreader/` → 删除(纯缓存);`src-tauri/target/` → `cargo clean`(推荐,旧 fingerprint/旧 exe 一并清掉;代价是下一次构建变慢);`dist/` 由下一次构建覆盖;`temp/`、`dev.log` 为开发残留,顺手删除。
- 更名前的 `%APPDATA%/com.mdreader.desktop`、`%LOCALAPPDATA%/com.mdreader.desktop` 成为孤儿目录:应用不再写入,也不代为删除,README 提示可手动清理。

### D7 仓库与远程的顺序

- 文档中的 repository 字段先写 `https://gitee.com/mnongclub/osmr`;真实 gitee 仓库改名由拥有者操作,完成后 `git remote set-url origin git@gitee.com:mnongclub/osmr.git`。两步顺序无强依赖,但文档字段以"待 gitee 改名生效"标注,避免误导。

### D8 目录重命名放最后一步

- 全部替换、验证、构建通过后,再执行 `D:\mdreader` → `D:\osmr`;会话工作路径随之失效,需重开会话。若因句柄占用失败,由用户在资源管理器手动重命名。
- 备选:先改目录名再改内容 —— 放弃,会在实施中途打断会话与 dev 热更新。

## 改名映射总表

**A. 身份与打包**

| 位置 | 改动 |
| --- | --- |
| package.json | name=osmr、description、repository 字段 |
| package-lock.json | 顶层 name 字段 ×2 |
| src-tauri/Cargo.toml | name=osmr、[lib] osmr_lib、authors、description、repository |
| src-tauri/Cargo.lock | 包名条目(cargo 重建自动刷新) |
| src-tauri/tauri.conf.json | productName=OpenSpecMarkdownReader、identifier=pro.qyun.osmr、窗口 title |
| build.cmd、scripts/build.ps1、bench-build.ps1 | 进程名 osmr、exe 路径 osmr.exe、提示文案 |
| scripts/build-frontend.mjs | 缓存目录 node_modules/.cache/osmr |
| scripts/verify.ps1 | 头注 |
| scripts/verify-close-watchdog.ps1 | exe 路径、进程名、正则 pro\.qyun\.osmr、类名 OsmdCloseTest、注释中的 bug 编号 |

**B. Rust**

| 位置 | 改动 |
| --- | --- |
| src/main.rs | osmr_lib::run() |
| src/lib.rs | 模块头注 |
| src/persistence.rs | join("osmr")、头注、单测夹具路径 D:\projects\osmr |
| src/commands/persistence.rs | join("osmr") ×2 |
| src/security/edit_session.rs | 临时文件前缀 .osmr-save- |
| src-tauri/tests/ ×15 | osmr_lib 导入、temp 前缀 mdreader-store/shared-store/ws → osmr-*、.mdreader-save- 断言 |

**C. 前端**

| 位置 | 改动 |
| --- | --- |
| index.html | title |
| src/App.tsx | 主标题 h1 |
| src/styles/app.css | 头注、@font-face ×4 别名、CSS 变量 ×5 |
| src/features/settings/appearance.ts | STORAGE_KEY osmr.appearance.v1、cssFamily ×2 |
| src/features/workspace/scanExclusionStorage.ts | KEY_PREFIX osmr:scan-exclude: |
| src/components/FontPreview.tsx | 问候文案 |
| src/assets/fonts/README.md | 别名表两行(字体文件与哈希不动) |
| tests/appearance.test.ts、settings.test.tsx、scan-exclusion-storage.test.ts、yaml-view.test.tsx、build-scripts.test.ts | 别名/键断言、夹具 `name: mdreader`、临时目录前缀 |

**D. 文档与 OpenSpec**

| 位置 | 改动 |
| --- | --- |
| README.md | 标题、产品描述、exe 路径、进程操作说明 |
| CLAUDE.md | 项目名、dev 实例 exe 路径 |
| LICENSE | Copyright (c) 2026 OpenSpecMarkdownReader contributors |
| docs/ecosystem-research.md | 品牌引用 |
| openspec/specs/ui-icons/spec.md | Purpose 描述行中的旧名直改(描述文本,非需求变更) |
| openspec/changes/workspace-persistence/ | design/tasks 中 app_data_dir/mdreader 路径文本;workspace-watching 实施时复查 |
| openspec/changes/archive/** | 不动 |

**E. 数据与环境(BREAKING)**

- localStorage 新键生效后旧键不再读取;`%APPDATA%` / `%LOCALAPPDATA%` 下旧 identifier 目录成孤儿(不自动删除)。
- dev/release 实例 exe 均变为 osmr.exe;watchdog 与 bench 脚本依赖新名,首次运行需先构建对应产物。

## Risks / Trade-offs

- [旧设置与扫描排除项不可见] → 明确接受,spec 已写明 BREAKING;README 说明升级即重置。
- [watchdog 正则与 identifier 必须同批改] → 同 PR/同提交修改;实施后以 verify-close-watchdog 跑一次回归。
- [cargo clean 后首次构建显著变慢] → cargo clean 设为推荐而非强制;不 clean 仅残留磁盘垃圾,不影响行为。
- [文档字段先于真实 gitee 仓库改名] → 字段标注"待 gitee 改名生效";远程 URL 待改名后 set-url。
- [目录重命名句柄占用失败] → 置于最后一步,失败则用户手动完成。
- [图标资源若含旧名文字] → 见开放问题,实施前目检确认。

## Migration Plan

1. (用户)gitee 侧仓库改名 → `git remote set-url origin git@gitee.com:mnongclub/osmr.git`。
2. 实施批:C/A/B/D 四类文件按 D5 工艺替换与修正;清理旧产物(D6)。
3. 残留清零验收 + `npm run verify:quick` 通过(frontend + rust 切片);Cargo.lock 由 cargo 自动刷新。
4. 构建一次 release 验证 osmr.exe 产物(可选跑 verify-close-watchdog 回归)。
5. 目录重命名 D:\mdreader → D:\osmr,重开会话。
6. 归档本 change,product-identity 合并为主 spec。

无回滚需求(内部使用);旧版安装包直接卸载即可。

## Open Questions

- 图标资源(`src-tauri/icons/*.png/ico/icns`)是否含有旧名文字,需目检确认;若含,图标重绘另立变更,不在本 change 阻塞。
- 是否注册/绑定 `osmr.qyun.pro` 子域名:仅影响官网或未来深链,与本 change 无依赖,待用户决定。