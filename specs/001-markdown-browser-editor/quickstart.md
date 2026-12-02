# Quickstart Validation Guide: Markdown 桌面浏览与编辑

**Feature**: `001-markdown-browser-editor` | **Date**: 2026-12-03

本指南用于在实现完成后手动验证端到端行为，并给出自动化测试入口。它不包含实现代码；
数据形状见 `data-model.md`，接口见 `contracts/`。

## 1. 前置条件

- Windows 10 或更高版本，已安装 WebView2 Runtime
- Rust 1.99+（`rustc --version`）
- Node.js 22+ 与 npm（`node --version`）
- 首次构建需可访问 crates.io 与 npm registry（仅构建期；运行时离线）

## 2. 安装与运行

```bash
npm install
npm run tauri dev        # 开发模式启动桌面应用
npm run tauri build      # 生成 Windows 安装包（发布验证）
```

预期：应用窗口打开，左侧显示空工作区提示，顶部显示“打开文件夹”入口。

## 3. 准备验证工作区

在一个临时目录中创建如下结构（`docs-fixture/`）：

```text
docs-fixture/
├── README.md                    # 普通 Markdown
├── guide/
│   ├── intro.md
│   ├── advanced.markdown
│   └── assets/
│       └── diagram.png          # 任意小图片
├── notes/
│   └── empty-dir/               # 无 Markdown，应被剪除
├── .hidden/
│   └── secret.md                # 不应出现在树中
├── page.html                    # 不应出现在树中
├── data.txt                     # 不应出现在树中
└── large.md                     # 约 10MB，可用脚本重复段落生成
```

另创建两个安全样例：

- `unsafe.md`：包含 `<script>alert('xss')</script>`、`<img src="https://example.com/a.png">`、
  `[外链](https://example.com)`、`- [x] 任务`、表格、代码块。
- `crlf.md`：使用 CRLF 换行；`bom.md`：UTF-8 BOM。

## 4. 场景验证

### S1. 打开文件夹与层级树（FR-001~008，SC-001）

1. 点击“打开文件夹”，选择 `docs-fixture/`。
2. 观察树在扫描过程中逐步出现，界面保持可操作。
3. 完成后检查：
   - 仅显示 `.md` / `.markdown`；
   - `guide/intro.md` 位于 `guide` 节点下；
   - `.hidden/`、`page.html`、`data.txt`、`empty-dir/` 不显示；
   - 目录可折叠/展开；
   - 顶部显示工作区名称与文件总数。

**Pass**: 上述全部满足；扫描 1,000 个 md 文件时 3 秒内出现可交互树（可用生成脚本扩容验证）。

### S2. 只读浏览与渲染安全（FR-009~012，SC-002/003/007）

1. 点击 `unsafe.md`。
2. 检查文档以**只读**模式打开，界面有明确“只读”标识。
3. 确认标题、列表、表格、代码块、任务列表复选框正常渲染。
4. 确认脚本未执行（无弹窗），远程图片未加载（可在开发者工具 Network 中确认无请求），
   本地图片 `diagram.png` 经 `read_image` 读取后以 Blob URL 正常显示；Network 中不应出现
   任何自定义协议请求。
5. 点击外链：应由系统默认浏览器打开，应用窗口不导航。
6. 打开 1MB 文档，内容 1 秒内可读；打开 10MB 文档，3 秒内可交互（允许加载提示）。

**Pass**: 无脚本执行、无远程请求、外链走系统浏览器；性能满足预算。

### S3. 编辑模式与显式保存（FR-013~023，SC-003/005）

1. 在只读模式确认没有可用的保存入口；若通过开发者工具直接调用 `save_document`，应返回
   `NO_EDIT_SESSION`。
2. 点击“编辑”按钮：仅当前文档进入编辑模式，出现清晰标识与源文本编辑区。
3. 修改内容，观察预览更新（防抖，不阻塞输入）。
4. 点击保存：提示保存成功，磁盘文件内容更新；继续编辑仍可用。
5. 点击“完成/退出编辑”：回到只读模式。
6. 重新打开该文件，确认修改存在。

**Pass**: 只读时系统拒绝写入；编辑与保存按显式动作发生；无自动保存。

### S4. 未保存修改与外部冲突（FR-020~021，SC-005）

1. 进入编辑模式修改内容但不保存，点击另一个文件。
2. 预期弹出确认（保存 / 放弃 / 取消）；选择“取消”应留在当前文档且修改不丢失。
3. 再次尝试关闭窗口，同样应拦截并确认。
4. 冲突：编辑文档 A，用外部编辑器修改并保存 A，然后在应用中保存 A。
5. 预期提示冲突并**不覆盖**外部修改；可选择重新加载磁盘版本或取消保存。

**Pass**: 无静默丢弃；冲突时不写盘，原文件保持外部版本。

### S5. 文档内查找（FR-024~028，SC-004）

1. 打开 `README.md`，按 `Ctrl+F` 或点击查找。
2. 输入一个出现多次的词：显示匹配总数，全部高亮，当前项突出。
3. 点击下一个/上一个：循环跳转并滚动到对应位置。
4. 输入不存在的词：显示“无结果”，不报错。
5. 进入编辑模式重复查找：查找栏仍可用，作用于源文本。

**Pass**: 计数、高亮、导航与无结果状态均正确；只读/编辑两种模式可用。

### S6. 范围边界（FR-029~031，SC-007）

- 树中不存在 `page.html`；应用内无“导出”菜单或按钮。
- 查找不会跨文件搜索，也不存在全工作区搜索结果面板。

### S7. 安全边界抽查

在开发模式下通过开发者工具执行以下检查（仅本地验证）：

1. 调用 `read_document` 传入 `C:\\Windows\\win.ini`：应返回 `OUTSIDE_WORKSPACE`。
2. 在 `docs-fixture` 内创建指向外部的符号链接（如可行），确认扫描不跟随；对链接指向的图片
   调用 `read_image` 应返回 `NOT_A_FILE` 或 `OUTSIDE_WORKSPACE`。
3. 调用 `read_image` 传入工作区外的路径或非图片扩展名：应返回 `OUTSIDE_WORKSPACE` 或
   `UNSUPPORTED_MEDIA_TYPE`。
4. `unsafe.md` 渲染结果中不应出现 `<script`、`onclick=`、`javascript:`，也不应出现可加载的
   远程图片 `src`。

**Pass**: 所有越界与不可信输入被拒绝或清除。

## 5. 自动化测试

```bash
# Rust：路径、扫描、清洗、图片 command、保存、会话
cargo test --manifest-path src-tauri/Cargo.toml

# 前端：树、查找、模式状态
npm test

# 类型检查与构建
npm run build
```

预期：全部通过；无 ignored 的安全测试。测试必须离线可运行。

## 6. 故障排查

| 现象 | 排查 |
|------|------|
| 窗口空白/命令被拒 | 检查 CSP `connect-src` 是否含 `ipc: http://ipc.localhost` |
| 本地图片不显示 | 检查 `read_image` 返回的错误码、`data-local-image` 是否为工作区相对路径、CSP `img-src` 是否含 `blob:` |
| 保存失败 Access denied | 文件被其他程序占用或只读；确认未被杀毒软件锁定后重试 |
| 树中缺少文件 | 确认扩展名为 `.md`/`.markdown`、非 `.` 开头、非符号链接 |
| 开发模式热更新被 CSP 拦截 | 检查 `devCsp` 是否放行 `http://localhost:1420` 与 `ws://localhost:1420` |
