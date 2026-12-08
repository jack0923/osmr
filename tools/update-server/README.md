# 内网 dev 更新服务

零自研代码的静态更新服务:一个纯静态目录 + 任意静态 HTTP 服务器即可满足
Tauri updater 的检查与下载两个 GET。本目录**不随应用打包**,只沉淀部署方式、
目录布局与保留策略。

## 目录布局(与正式环境一致)

```
/srv/osmr-updates/
└── updates/
    ├── stable/
    │   ├── latest.json
    │   └── artifacts/
    │       └── OpenSpecMarkdownReader_<版本>_x64-setup.exe
    └── dev/
        ├── latest.json
        └── artifacts/
            └── OpenSpecMarkdownReader_<版本>_x64-setup.exe
```

- 客户端检查端点固定为 `{BASE}/updates/{channel}/latest.json`,产物 URL 为
  `{BASE}/updates/{channel}/artifacts/<文件名>`;`{channel}` 段保留,同一主机可
  同时承载 stable 与 dev。
- 正式环境接入时把同一目录放到 https 静态托管,只替换构建期的
  `OSMR_UPDATE_BASE`,协议字段与路径规格不变。
- `latest.json` 采用 Tauri updater 标准静态格式(版本、说明、发布时间、
  平台签名的绝对下载地址),由 `scripts/publish-update.mjs` 生成。

## 启动

仓库自带零依赖的 Node 静态服务(不列目录、`no-store`、逐请求日志),跨平台,
本地验收(含 Windows)推荐直接使用:

```bash
# 默认服务仓库内 .update-server/(已 gitignore),监听 0.0.0.0:8730
npm run updater

# 指定发布目录/端口/监听地址(经 -- 透传参数)
npm run updater -- --dir /srv/osmr-updates --port 8730 --host 0.0.0.0
```

也可用环境变量 `OSMR_UPDATE_ROOT` / `OSMR_UPDATE_PORT` / `OSMR_UPDATE_HOST`
提供默认值。启动后打印各通道的检查端点;请求日志形如
`[updater] GET /updates/dev/latest.json 200 412B`,便于验收时核对出站请求。

部署到内网服务器时仍可使用任意静态服务器运行同一目录:

```bash
# 目录准备(一次性)
sudo mkdir -p /srv/osmr-updates/updates/dev/artifacts
sudo chown -R osmr-updates:osmr-updates /srv/osmr-updates

# 前台运行
python3 -m http.server 8730 --bind 0.0.0.0 --directory /srv/osmr-updates
```

验证:

```bash
curl -i http://127.0.0.1:8730/updates/dev/latest.json   # 200
curl -i http://127.0.0.1:8730/updates/dev/missing.json  # 404
```

等价的 Caddy 配置(可选):

```
:8730 {
  root * /srv/osmr-updates
  file_server browse
}
```

## systemd

见 `systemd/osmr-updates.service`:

```bash
sudo cp systemd/osmr-updates.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now osmr-updates
systemctl status osmr-updates
```

## 安全说明

- 内网 HTTP 可接受:真实信任根是 minisign 验签,TLS 只提供传输保密;dev 包
  非机密。应用为内网 http 端点启用了 `dangerousInsecureTransportProtocol`,
  但端点由构建期固定,不存在运行时改指向的入口。
- `python3 -m http.server` 会列出目录内容;仅在内网使用,或换用不列目录的
  `npm run updater` / Caddy / nginx。
- 私钥只存在于构建机环境变量(`TAURI_SIGNING_PRIVATE_KEY`),绝不进入服务
  目录、仓库或安装包;stable/dev 两套私钥需离线备份。

## 产物保留策略

- 每个通道保留最近 5 个版本(含 `latest.json` 指向的当前版本)。
- 清理顺序:先删最旧的 `artifacts/*`,最后才允许替换 `latest.json`;永远不要
  删除 `latest.json` 当前指向的产物。
- 发布脚本先写产物、最后原子替换 `latest.json`,客户端不会拿到指向缺失文件
  的清单。
- 已升级用户不能自动降级;回退需手工安装旧安装包(README 已注明)。