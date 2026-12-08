# Design

## Context

- 现状:应用无任何更新基础设施;安装器为 NSIS + `installMode: currentUser`(`src-tauri/tauri.conf.json`),per-user 安装、无需 UAC,适合静默更新。
- 发布是本地手动流程(`scripts/build.ps1`),版本号散在 `Cargo.toml` / `package.json` / `tauri.conf.json` 三处。
- 安全姿态为全白名单:`src-tauri/capabilities/default.json` 只开放 5 项插件权限,CSP 禁止 WebView 发起远端连接;现有命令均为自定义 command,Rust 侧完成全部逻辑。
- 开发工作将迁往局域网内的 Linux 强机,Windows 作为预览/验收端;内网存在一台可常驻服务的 Linux 主机。正式更新托管尚未就位,但协议与目录规格需先按最终形态定死。
- 进行中的 `remote-workspace` 与本变更在 `security-permissions/spec.md`、`lib.rs`、`Cargo.toml` 有交集,归档需排序。

## Goals / Non-Goals

**Goals:**

- 定义最终形态的更新协议:静态 JSON + 签名产物的目录规格,开发/正式仅端点前缀不同。
- 通道在构建期烘焙,两套密钥对隔离,debug 实例完全不参与。
- 客户端完整实现"静默检查 → 后台下载 → 轻提示 → 用户确认安装重启"链路。
- 提供零自研代码的内网 dev 更新服务部署方式与配套发布脚本。

**Non-Goals:**

- 正式通道的托管与发布(后续接入同规格静态托管)。
- 立即静默重启(路径 1)、退出时安装(路径 2)。
- 增量更新、灰度、回滚、自动发布流水线。
- 自研带上传 API 的更新服务(需要时另行评估)。
- Linux / macOS 客户端自更新。

## Decisions

### D1: 通道与端点由构建期环境变量派生

- `OSMR_CHANNEL`(缺省 `stable`,取 `dev` 时为开发通道)与 `OSMR_UPDATE_BASE`(端点前缀)在构建时通过 `option_env!` 注入;端点为 `{BASE}/updates/{channel}/latest.json`,产物为 `{BASE}/updates/{channel}/artifacts/<文件名>`。路径中保留 `{channel}` 段,允许未来同一主机同时承载两个通道;开发/正式的差异只剩 BASE。
- 每个通道内置独立 minisign 公钥:dev 构建用 dev 公钥,stable 构建用 stable 公钥。密钥对一次性生成,私钥只以环境变量形式存在于构建机(`TAURI_SIGNING_PRIVATE_KEY`),不入库。
- `cfg(debug_assertions)` 的实例不初始化更新模块:不检查、不展示入口。
- 备选:运行时配置文件/设置项切换通道——否决。它让正式构建具备运行时改指向的能力,削弱"构建期固定"的信任边界,并引入用户误切通道的风险。

### D2: 客户端逻辑放 Rust,用自定义 command 暴露

- 依赖 `tauri-plugin-updater`,但只在 Rust 侧使用其检查/下载/安装 API,通过 `app.updater_builder()` 在运行时注入端点与公钥(通道常量派生)。
- 新增自定义 command:`update_status`(当前版本、通道、状态快照)、`update_check`(手动检查)、`update_install`(用户确认后安装并重启);后台检查与下载的结果经 Tauri event 推送前端。capability 文件无需新增插件权限。
- 状态机在 Rust 内维护:`idle → checking → downloading → ready → installing`,ready 状态仅限本次会话(退出未安装则下次启动重新检查,代价是重下载 ~12.5 MB,可接受)。
- 24 小时门控与应用数据目录下的独立状态文件(`lastCheckAt` 等),沿用现有"原子写 + 损坏退化为空"的持久化模式;仅自动检查受门控,手动检查不受。
- 备选:前端 JS 插件 + `updater:default` + `process:allow-restart` 权限——否决,扩大 IPC 权限面,与现有最小命令面原则冲突。

### D3: 更新协议 = Tauri updater 标准静态 JSON

```json
{
  "version": "0.2.0-dev.4",
  "notes": "一句话摘要",
  "pub_date": "2026-12-08T12:00:00Z",
  "platforms": {
    "windows-x86_64": {
      "signature": "<.sig 文件内容>",
      "url": "{BASE}/updates/dev/artifacts/osmr_0.2.0-dev.4_x64-setup.exe"
    }
  }
}
```

- 端点恒为静态 JSON,无动态 204 / 模板占位;版本比较由客户端完成,服务端保持"哑静态"。
- 构建开启 `bundle.createUpdaterArtifacts`,产出安装包与 `.sig`;发布脚本读取 `.sig` 生成 JSON,URL 使用发布时的 `OSMR_UPDATE_BASE` 展开为绝对地址。
- 发布顺序:先写产物、最后原子替换 `latest.json`(temp + rename),客户端不会拿到指向缺失文件的 JSON。
- dev 版本号采用预发布语义(`x.y.z-dev.N`,N 逐次递增);通道隔离保证 stable/dev 互不比较。

### D4: 内网 dev 更新服务采用"纯静态目录 + 标准静态服务器"

- 服务端零自研代码:`python3 -m http.server 8730 --bind 0.0.0.0 --directory /srv/osmr-updates`(或等价 Caddy 配置)即满足检查与下载两个 GET;仓库内 `tools/update-server/` 只放部署说明、目录布局与 systemd 单元示例,不随应用打包。
- 数据目录布局即最终正式布局;正式接入时把同一目录放到 https 静态托管(nginx/Caddy/对象存储/Gitee 均可),只改 `OSMR_UPDATE_BASE`。
- 发布:`scripts/publish-update.mjs`(Node,零第三方依赖)校验版本、生成 JSON、按"产物先、JSON 后"写入目标目录;目标目录可为本地路径或经 `scp` 指向内网服务器。
- 内网 HTTP 可接受:真实信任根是 minisign 验签,TLS 仅提供传输保密;dev 包非机密。需要开启 updater 的 `dangerousInsecureTransportProtocol`(v2 配置名以实现时核实为准);stable 端点为 https,该开关不构成降级面。
- 备选:单文件自研服务(带 token 的 PUT /publish + /status)——本次不选,理由是最小化自研代码;若从 Windows 发版变得频繁再评估。

### D5: 生效链路(路径 3)

1. 启动后延迟数秒,经 24h 门控后台检查;失败静默。
2. 发现新版本 → 后台下载 → 插件完成签名校验 → 进入 `ready`,推送事件。
3. 前端以既有 Radix toast 体系弹出非模态轻提示:"新版本 x.y.z 已就绪" + "重启更新"动作;设置面板"关于/更新"区同样可见就绪状态。
4. 用户点击重启更新 → 先走与关闭窗口一致的未保存编辑确认;取消则中止,编辑保留。
5. 确认后调用 `update_install`:执行 NSIS 静默安装(per-user,无 UAC),随后重启应用;安装失败则回到 ready 并展示错误(手动路径)或静默留在当前版本(自动路径)。

- 安装器与退出/重启的交互细节(静默模式关闭运行中进程、安装后重启时序)以实现时对插件与 NSIS 模板的实测为准,列入实现首批验证项。
- 备选:下载完成立即装并重启——否决,打断阅读且未保存编辑处理复杂;退出时安装——本次列为非目标。

### D6: 安全边界

- 更新完整性由 minisign 保证;WebView CSP 不变(网络请求全部在 Rust 侧);capability 不新增插件权限。
- 稳定通道私钥丢失将导致已安装用户永久无法自动升级;两套私钥需离线备份,并在发布流程文档中注明。公钥随构建固化,密钥轮换需要随新版本分发新公钥,不支持远程轮换。
- `security-permissions` spec 的命令白名单与网络边界要求已按本变更更新(与 `remote-workspace` 的 delta 对齐合并为同一组要求,不再新增近似重复的网络要求);Purpose 同步更新。

### D7: 发布与版本一致性

- 版本号三处同步(`Cargo.toml` / `package.json` / `tauri.conf.json`)由发布脚本校验:`latest.json` 的版本必须与构建产物版本一致、且高于同通道上一版;不一致直接失败。
- `scripts/build.ps1` 透传签名私钥环境变量;构建成功后打印 `.sig` 路径,便于发布脚本消费。
- README 的"运行时完全离线"限制条目改写为"除远程工作区与更新检查外不发起网络请求",构建入口补充通道变量与发布步骤。

## Risks / Trade-offs

- [内网 HTTP 端点依赖 `dangerousInsecureTransportProtocol` 的 v2 支持] → 实现第一步即验证该配置项;若上游不支持,回退方案为内网反向代理终止 TLS + 合法的内网 CA(成本明显更高,仅作兜底)。
- [静默安装与运行中进程/重启存在竞态] → 实现首批任务中用 dev 通道实测安装+重启闭环,再铺开 UI。
- [重启会丢失内存中的阅读状态] → 用户主动确认,且 `restore-workspace-session` 落地后进一步无感;不在本变更内解决。
- [dev 通道版本号 `-dev.N` 递增依赖人工/脚本纪律] → 发布脚本校验新版本必须大于同通道已发布版本。
- [更新服务主机名/IP 变化会让已装 dev 构建失联] → 通过固定主机名(hosts 或内网 DNS)规避;BASE 编译期固定,换地址需重新构建 dev 包,接受。
- [凭据与产物在 dev 构建机上不入库,但易被忽略] → `.gitignore` 增加密钥文件名模式;发布文档明确私钥备份要求。
- [与 `remote-workspace` 改动同文件冲突] → 本变更 delta 以其 delta 结果为基线合并编写;归档必须由 `remote-workspace` 先行,若顺序颠倒,MODIFIED 头部不匹配将导致归档显式失败而非静默覆盖。

## Migration Plan

1. 一次性准备:生成 stable/dev 两套密钥对并备份私钥;把公钥分别写入配置;开启 `createUpdaterArtifacts`;更新 README 与 `.gitignore`。
2. dev 环境:在 Linux 主机建 `/srv/osmr-updates/updates/dev/`,起静态服务;构建 `OSMR_CHANNEL=dev OSMR_UPDATE_BASE=http://<linux>:8730` 的安装包并发布,Windows 安装后验证"检查 → 下载 → 提示 → 安装重启"闭环。
3. 正式环境:正式发布时把同规格目录部署到 https 静态托管,以 `OSMR_CHANNEL=stable`(默认)构建,`OSMR_UPDATE_BASE=https://<域名>`;无需改动客户端代码。
4. 回滚:回退应用代码即可;已升级到新版本的用户不能自动降级,需要手工安装旧安装包(文档注明)。

## Open Questions

- updater 允许 http 端点的确切配置键名与行为(`dangerousInsecureTransportProtocol`),实现首日核实,不影响任务拆分。
- toast 的展示时长与是否需要"稍后"动作,实现时结合 `visual-style` 动效规范微调。
- 产物保留数量(默认同通道保留最近 5 版),部署文档中沉淀。