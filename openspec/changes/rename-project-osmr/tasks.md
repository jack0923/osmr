# Tasks

## 1. 身份与打包

- [ ] 1.1 package.json:name=osmr、description 改为 OpenSpec/SDD 专注阅读定位、repository 改为 https://gitee.com/mnongclub/osmr;同步 package-lock.json 顶层 name 两处。验证:两个文件 grep 无旧名,`npm run typecheck` 通过
- [ ] 1.2 src-tauri/Cargo.toml:name=osmr、[lib] 名 osmr_lib、authors 改为 OpenSpecMarkdownReader、description、repository。验证:`cargo metadata --no-deps` 解析成功且无旧名
- [ ] 1.3 src-tauri/tauri.conf.json:productName=OpenSpecMarkdownReader、identifier=pro.qyun.osmr、窗口 title=OpenSpecMarkdownReader。验证:JSON 合法且三个字段与新值一致
- [ ] 1.4 index.html 的 title 与 src/App.tsx 主标题改为 OpenSpecMarkdownReader。验证:typecheck 通过,dev 窗口标题与主标题显示全名
- [ ] 1.5 构建脚本(build.cmd、scripts/build.ps1、bench-build.ps1、build-frontend.mjs、verify.ps1):进程名 osmr、exe 路径 osmr.exe、缓存目录 node_modules/.cache/osmr、提示文案与头注。验证:`npx vitest run tests/build-scripts.test.ts` 通过
- [ ] 1.6 scripts/verify-close-watchdog.ps1:exe 路径、进程名 osmr、命令行匹配正则改为 pro\.qyun\.osmr、类名 MdreaderCloseTest→OsmdCloseTest、注释中的 bug 编号。验证:文件 grep 无旧名,6.3 跑一次回归

## 2. Rust 代码与测试

- [ ] 2.1 src-tauri/src/main.rs 改为 osmr_lib::run(),lib.rs 模块头注改名。验证:cargo check 通过
- [ ] 2.2 src-tauri/src/persistence.rs 与 commands/persistence.rs:数据子目录 join("osmr")、头注、单测夹具路径 D:\projects\osmr。验证:cargo test --test persistence 通过
- [ ] 2.3 src-tauri/src/security/edit_session.rs 临时文件前缀 .mdreader-save- → .osmr-save-。验证:cargo test --test save_atomic 与 --test edit_session 通过
- [ ] 2.4 src-tauri/tests/ 全部集成测试:osmr_lib 导入、temp 目录前缀(mdreader-store / mdreader-shared-store / mdreader-ws → osmr-*)、.mdreader-save- 断言同步。验证:cargo fmt --check、clippy、cargo test 全绿

## 3. 前端与测试

- [ ] 3.1 src/styles/app.css(@font-face 别名 ×4、CSS 变量 ×5 及头注)、appearance.ts(cssFamily ×2、STORAGE_KEY=osmr.appearance.v1)、scanExclusionStorage.ts(KEY_PREFIX=osmr:scan-exclude:)、FontPreview.tsx 问候语。验证:npm test 中 appearance/settings 相关测试通过
- [ ] 3.2 src/assets/fonts/README.md 别名表两行改为 OSMR 前缀。验证:字体二进制文件与 SHA-256 不变,README 无旧名
- [ ] 3.3 前端测试五文件(appearance.test.ts、settings.test.tsx、scan-exclusion-storage.test.ts、yaml-view.test.tsx 夹具、build-scripts.test.ts 临时目录前缀)断言同步。验证:npm test 全绿

## 4. 文档与 OpenSpec 文案

- [ ] 4.1 README.md:标题、产品描述、构建表中 exe 路径、运行说明;补充 BREAKING 提示(升级后旧设置与扫描排除项不再可见)。验证:README 无旧名,grep 构建路径与 scripts 一致
- [ ] 4.2 CLAUDE.md:项目名与"运行实例"表述、dev 实例 exe 路径 target/debug/osmr.exe。验证:无旧名
- [ ] 4.3 LICENSE:Copyright (c) 2026 OpenSpecMarkdownReader contributors。验证:无旧名
- [ ] 4.4 docs/ecosystem-research.md 品牌引用同步。验证:无旧名
- [ ] 4.5 openspec/specs/ui-icons/spec.md 的 Purpose 描述行直改(描述文本非需求);在途 change workspace-persistence 的 design/tasks 中 app_data_dir/mdreader 路径文本同步;workspace-watching 复查(当前无命中)。验证:openspec validate 通过,排除 archive 后 grep 无旧名

## 5. 残留清零与产物清理

- [ ] 5.1 全仓大小写不敏感 grep(排除 node_modules/.git/dist/temp/target/archive)允许仅归档目录命中;混合大小写变体(mdReader / MdReader / Mdreader)归零。验证:验收命令输出与预期一致
- [ ] 5.2 删除 node_modules/.cache/mdreader/、temp/、dev.log,cargo clean(推荐,首次重建变慢)。验证:旧缓存目录不存在,后续构建成功
- [ ] 5.3 目检 src-tauri/icons 是否含旧名文字;若含,重绘另立变更,不阻塞本 change。验证:目检结论记录

## 6. 集成验证与发布

- [ ] 6.1 npm run verify:quick 通过(frontend + rust 切片,Cargo.lock 随 cargo 自动刷新)。验证:退出码 0
- [ ] 6.2 release 构建一次(--no-bundle)确认产出 target/release/osmr.exe。验证:exe 存在且进程名为 osmr
- [ ] 6.3 可选:运行 scripts/verify-close-watchdog.ps1 回归看门狗。验证:脚本通过,窗口可正常关闭
- [ ] 6.4 gitee 仓库改名完成后 git remote set-url origin git@gitee.com:mnongclub/osmr.git。验证:git remote -v 指向新地址(仓库改名属仓库拥有者操作,可延后)
- [ ] 6.5 目录重命名 D:\mdreader → D:\osmr 并重开会话。验证:新路径下 git status 正常,dev 可启动

## Workflow follow-up

- 归档本 change,product-identity 合并为主 spec。
- 图标若含旧名文字:另立 change 重绘。
- osmr.qyun.pro 子域名是否注册:待用户决定,不影响本 change。