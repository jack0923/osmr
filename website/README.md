# OpenSpecMarkdownReader 官网（website/）

静态单页官网，无构建步骤、无第三方请求。直接打开 `index.html` 或本地起静态服务即可预览。

```bash
python3 -m http.server 8080 --directory website
# http://127.0.0.1:8080/
```

## 结构

| 路径 | 内容 |
| --- | --- |
| `index.html` | 页面全部内容：首屏应用窗口、专注 / 远程 / 翻译三节、边界表、下载区与页脚 |
| `styles.css` | 设计 token 与全部样式；字体、颜色、间距沿用 `DESIGN.md` |
| `main.js` | 首屏演示的宽度与原文 / 译文切换；翻译进度条的入场动画 |
| `assets/app-icon.svg` | 品牌图标（来自 `design/`） |
| `assets/fonts/` | JetBrains Mono 与 HarmonyOS Sans SC（中文按页面字符集子集化），许可全文在 `LICENSES/` |
| `assets/og.png` | 1200×630 社交预览图，由页面首屏截取 |

## 上线前需要替换

1. **下载按钮**：`index.html` 下载区有注释标出位置。把当前的 `disabled` 按钮换成真实安装包链接，例如：
   ```html
   <a class="btn btn-primary btn-lg" href="https://…/osmr_0.1.5_x64-setup.exe">下载 Windows 安装包</a>
   ```
   同时更新 `download-note` 的说明。
2. **社交图地址**：`og:image` 目前是相对路径，部署后改成绝对 URL。
3. **版本号**：`tauri.conf.json` / `package.json` 升版本时，同步页面与下载区的 `v0.1.5`。

## 演示数据

界面示意中的文档、远程连接信息、译文与进度数字均为合成示例，页面已明确标注。页面不包含用户评价、案例或性能基准。

## 设计来源与取舍

视觉世界来自 `DESIGN.md` 的「田野笔记的阅读桌」：米纸 / 纸面、墨玉只用于可操作与焦点、琥珀只用于注意、朱砂只用于错误；JetBrains Mono + HarmonyOS Sans SC；纸面 2px 圆角 + 3px 墨玉顶线；只有纸面与窗口有阴影。

- 站点自有排版使用编辑尺度（展示标题、12–13px 注释），与应用的 UI 字号阶梯不同；字体族、颜色与材质不变。
- `--ink-muted` 采用 `#686c6e`：应用原值 `#7a7e80` 在米纸上为 3.73:1，低于正文 AA；新值在米纸上 4.82:1、纸面 5.26:1。
- 页面固定为浅色纸面（`color-scheme: light`）：这张阅读桌就是日光下的纸。
- 首屏窗口与翻译窗口是可操作的高保真复刻（宽度、原文 / 译文可切换），不是截图。
- 响应式断点 1180 / 980 / 760 / 520 / 380；≤760px 隐藏目录树与主导航，保留下载入口。

设计检测器的例外记录在 `.impeccable/config.json`，每条都带原因（应用界面微字号、纸面套窗口、朱砂/墨玉语义、米纸画布等）。

## 资产与许可

- 源码：<https://github.com/jack0923/osmr>
- 应用图标：`design/app-icon.svg`、`design/app-icon-1024.png`。
- 字体：`src/assets/fonts/`；许可全文见 `assets/fonts/LICENSES/`。
- 应用以 MIT 许可发布。