//! 更新状态机(design D2/D5):idle → checking → downloading → ready → installing。
//!
//! 自动路径受 24 小时门控且失败完全静默;手动路径把失败以稳定错误码返回前端。
//! 下载完成后经插件用通道公钥验签,ready 仅限本次会话(安装包字节不落盘)。

use crate::error::{AppError, ErrorCode};
use crate::state::now_millis;
use crate::update::UPDATE_STATE_EVENT;
use crate::update::channel::{self, UpdateConfig};
use crate::update::gate::{self, UpdateGate};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

/// 启动后延迟数秒再检查,避开首屏加载。
pub const AUTO_CHECK_DELAY: Duration = Duration::from_secs(5);
/// 单次检查/下载请求超时;超时按失败处理(自动路径静默)。
const REQUEST_TIMEOUT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdatePhase {
    Idle,
    Checking,
    Downloading,
    Ready,
    Installing,
}

/// IPC 状态快照:`update_status` 返回值,也是 `update://state` 事件 payload。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSnapshot {
    /// debug 构建或未注入更新端点时为 false(前端不展示检查入口)。
    pub enabled: bool,
    /// "stable" / "dev";禁用时为 null。
    pub channel: Option<&'static str>,
    pub current_version: String,
    /// dev 通道构建在版本展示中标识为开发版。
    pub dev_build: bool,
    pub phase: UpdatePhase,
    pub version: Option<String>,
    pub notes: Option<String>,
    /// 手动检查或安装的简明失败文案;自动检查失败不写入(完全静默)。
    pub error: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum UpdateCheckOutcome {
    /// 已是最新版本。
    UpToDate,
    /// 发现新版本并已完成下载与验签。
    Ready,
}

struct Inner {
    phase: UpdatePhase,
    update: Option<Update>,
    bytes: Option<Vec<u8>>,
    error: Option<String>,
}

impl Default for Inner {
    fn default() -> Self {
        Self {
            phase: UpdatePhase::Idle,
            update: None,
            bytes: None,
            error: None,
        }
    }
}

pub struct UpdateService<R: Runtime = tauri::Wry> {
    app: AppHandle<R>,
    config: Option<UpdateConfig>,
    current_version: String,
    gate: UpdateGate,
    inner: Mutex<Inner>,
    /// 串行化检查/下载流程,避免自动检查与手动检查并发覆盖状态。
    check_lock: tokio::sync::Mutex<()>,
}

impl<R: Runtime> UpdateService<R> {
    pub fn new(app: AppHandle<R>, gate_path: PathBuf) -> Self {
        let config = channel::compile_time_config();
        match &config {
            Some(config) => eprintln!(
                "[update] 更新模块已启用：channel={} endpoint={}",
                config.channel.as_str(),
                config.endpoint
            ),
            None if cfg!(debug_assertions) => {
                eprintln!("[update] 更新模块未启用：debug 构建不参与更新")
            }
            None => eprintln!("[update] 更新模块未启用：构建期未注入 OSMR_UPDATE_BASE"),
        }
        Self::assembled(app, gate_path, config)
    }

    fn assembled(app: AppHandle<R>, gate_path: PathBuf, config: Option<UpdateConfig>) -> Self {
        Self {
            current_version: app.package_info().version.to_string(),
            app,
            config,
            gate: UpdateGate::at(gate_path),
            inner: Mutex::new(Inner::default()),
            check_lock: tokio::sync::Mutex::new(()),
        }
    }

    pub fn enabled(&self) -> bool {
        self.config.is_some()
    }

    pub fn snapshot(&self) -> UpdateSnapshot {
        let inner = self.inner.lock().expect("update lock poisoned");
        UpdateSnapshot {
            enabled: self.config.is_some(),
            channel: self.config.as_ref().map(|config| config.channel.as_str()),
            current_version: self.current_version.clone(),
            dev_build: self
                .config
                .as_ref()
                .is_some_and(|config| config.channel.is_dev()),
            phase: inner.phase,
            version: inner.update.as_ref().map(|update| update.version.clone()),
            notes: inner.update.as_ref().and_then(|update| update.body.clone()),
            error: inner.error.clone(),
        }
    }

    /// 自动路径:受 24h 门控,发现新版本后后台下载;任何失败完全静默。
    pub async fn run_automatic_check(&self) {
        let Some(config) = self.config.clone() else {
            return;
        };
        let now = now_millis();
        if !gate::is_due(self.gate.last_check_at(), now) {
            return;
        }
        // 无论成败都记录本次尝试;写入失败不影响检查本身。
        let _ = self.gate.record_check(now);

        let _guard = self.check_lock.lock().await;
        self.begin_checking();
        match self.check_and_download(&config).await {
            Ok(Some((update, bytes))) => self.set_ready(update, bytes),
            Ok(None) => self.finish_up_to_date(),
            Err(error) => {
                eprintln!("[update] 自动检查失败：{}", error.message);
                self.finish_failure(None);
            }
        }
    }

    /// 手动路径:不受门控;结果与失败直接返回给设置面板。
    pub async fn check_now(&self) -> Result<UpdateCheckOutcome, AppError> {
        let Some(config) = self.config.clone() else {
            return Err(AppError::new(
                ErrorCode::UpdateDisabled,
                "当前构建不参与更新",
            ));
        };
        let _ = self.gate.record_check(now_millis());

        let _guard = self.check_lock.lock().await;
        self.begin_checking();
        match self.check_and_download(&config).await {
            Ok(Some((update, bytes))) => {
                self.set_ready(update, bytes);
                Ok(UpdateCheckOutcome::Ready)
            }
            Ok(None) => {
                self.finish_up_to_date();
                Ok(UpdateCheckOutcome::UpToDate)
            }
            Err(error) => {
                self.finish_failure(Some(error.message.clone()));
                Err(error)
            }
        }
    }

    /// 用户确认后安装并重启。Windows 下插件启动 NSIS 静默安装后退出当前进程,
    /// 安装器再以 `/R` 重启应用;失败时回到 ready 供重试。Linux / macOS 的
    /// 自更新不在支持范围(design Non-Goals),在触达安装器前拒绝。
    pub fn install(&self) -> Result<(), AppError> {
        let (update, bytes) = {
            let inner = self.inner.lock().expect("update lock poisoned");
            if inner.phase != UpdatePhase::Ready {
                return Err(AppError::new(
                    ErrorCode::UpdateNotReady,
                    "没有已下载就绪的更新",
                ));
            }
            let (Some(update), Some(bytes)) = (&inner.update, &inner.bytes) else {
                return Err(AppError::new(
                    ErrorCode::UpdateNotReady,
                    "没有已下载就绪的更新",
                ));
            };
            (update.clone(), bytes.clone())
        };

        #[cfg(not(target_os = "windows"))]
        {
            let _ = (&update, &bytes);
            Err(AppError::new(
                ErrorCode::UpdateInstallFailed,
                "自动更新仅支持 Windows。",
            ))
        }

        #[cfg(target_os = "windows")]
        {
            self.mutate(|inner| {
                inner.phase = UpdatePhase::Installing;
                inner.error = None;
            });

            match update.install(&bytes) {
                // Windows 下进程已在 install 内退出。
                Ok(()) => Ok(()),
                Err(err) => {
                    let message = "安装更新失败，请稍后重试。";
                    self.mutate(|inner| {
                        inner.phase = UpdatePhase::Ready;
                        inner.error = Some(message.to_string());
                    });
                    Err(update_error(ErrorCode::UpdateInstallFailed, message, err))
                }
            }
        }
    }

    async fn check_and_download(
        &self,
        config: &UpdateConfig,
    ) -> Result<Option<(Update, Vec<u8>)>, AppError> {
        let updater = self
            .app
            .updater_builder()
            .timeout(REQUEST_TIMEOUT)
            .endpoints(vec![config.endpoint.clone()])
            .map_err(|err| update_error(ErrorCode::UpdateCheckFailed, "更新服务地址无效。", err))?
            .pubkey(config.pubkey.clone())
            .build()
            .map_err(|err| {
                update_error(ErrorCode::UpdateCheckFailed, "更新模块初始化失败。", err)
            })?;

        let update = updater.check().await.map_err(|err| {
            update_error(
                ErrorCode::UpdateCheckFailed,
                "无法连接更新服务，请稍后重试。",
                err,
            )
        })?;
        let Some(update) = update else {
            return Ok(None);
        };

        self.begin_download(&update);
        // download 内完成签名校验;失败时不接受任何字节。
        let bytes = update.download(|_, _| {}, || {}).await.map_err(|err| {
            update_error(
                ErrorCode::UpdateDownloadFailed,
                "更新包下载或签名校验失败，请稍后重试。",
                err,
            )
        })?;
        Ok(Some((update, bytes)))
    }

    fn begin_checking(&self) {
        self.mutate(|inner| {
            inner.phase = UpdatePhase::Checking;
            inner.error = None;
        });
    }

    fn begin_download(&self, update: &Update) {
        let update = update.clone();
        self.mutate(|inner| {
            inner.phase = UpdatePhase::Downloading;
            inner.update = Some(update);
            inner.bytes = None;
            inner.error = None;
        });
    }

    fn set_ready(&self, update: Update, bytes: Vec<u8>) {
        self.mutate(|inner| {
            inner.phase = UpdatePhase::Ready;
            inner.update = Some(update);
            inner.bytes = Some(bytes);
            inner.error = None;
        });
    }

    /// 已是最新:已有就绪更新时保持 ready,否则回到 idle。
    fn finish_up_to_date(&self) {
        self.mutate(|inner| {
            inner.error = None;
            if inner.update.is_some() && inner.bytes.is_some() {
                inner.phase = UpdatePhase::Ready;
            } else {
                inner.phase = UpdatePhase::Idle;
                inner.update = None;
                inner.bytes = None;
            }
        });
    }

    fn finish_failure(&self, error: Option<String>) {
        self.mutate(|inner| {
            inner.error = error;
            if inner.update.is_some() && inner.bytes.is_some() {
                inner.phase = UpdatePhase::Ready;
            } else {
                inner.phase = UpdatePhase::Idle;
                inner.update = None;
                inner.bytes = None;
            }
        });
    }

    fn mutate(&self, change: impl FnOnce(&mut Inner)) {
        {
            let mut inner = self.inner.lock().expect("update lock poisoned");
            change(&mut inner);
        }
        let _ = self.app.emit(UPDATE_STATE_EVENT, self.snapshot());
    }
}

fn update_error(code: ErrorCode, message: &str, cause: impl std::fmt::Display) -> AppError {
    AppError::new(code, message).with_details(serde_json::json!({ "cause": cause.to_string() }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::{SocketAddr, TcpListener};
    use std::thread;
    use tauri::test::{MockRuntime, mock_builder, mock_context, noop_assets};

    // 一次性测试密钥(非生产密钥)及其对固定测试载荷的签名。
    const TEST_PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDEyOUMwRjFFOTA1QUE3NzEKUldSeHAxcVFIZytjRWxSNTZmRkdPd24zdEo5N0VidWR3VGVaYVhuT3pIV1BaNmNVVXRFRWFNZjEK";
    const TEST_SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSeHAxcVFIZytjRW0rdTFvQ3BzUDBYM2hqb1ZRZHhSTTFrUU1xWWFtSW5udXVwNFkwS281UVRmMmo3cXNmWk1YQUZZdkFOd3lNTldaQ3luaUhTN0JKWXA4bU1mNHBiL2dZPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2NzI2MDA3CWZpbGU6YXJ0aWZhY3QuYmluCnE4M2V1Nkx1VDZUNkgyc1FLb0Yvd1ZHZ1lWOXQ0aTdFWUhNWGxtUVpVV1lWT1B6NnM3b2xUMkFNYzc2UTJ0Q0ZXbVpML20xNFpFemEyK2t1cTZSOEJ3PT0K";
    const TEST_TAMPERED_SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVSeHAxcVFIZytjRW9XZEdTV0t1dHNZcXZwNTZrcTk0OGxmMmt5cDRFQnUyWlVXQUpNeENSNzYwOUhTSGtGTWovb04vWmJyZ0l1M1N1dlZORTVjRzZqWVJYdCs5b1h3RUFJPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk2NzI2MDExCWZpbGU6dGFtcGVyZWQuYmluCjBBK2crY1paUG5pREFLY1E0NG1DTU5SN1MxUE0velNyS05xaGxyc2tRaWE2ZGEvYlNJdlJBNXNkRGJKMzVnbWsyaUFiS3FvMUs1b1AwWXFCd3h2ZUJRPT0K";
    const TEST_ARTIFACT: &[u8] = b"osmr-update-test-artifact-v1";

    fn manifest(target: &str, version: &str, url: &str, signature: &str) -> String {
        serde_json::json!({
            "version": version,
            "notes": "测试更新",
            "pub_date": "2026-12-08T00:00:00Z",
            "platforms": {
                target: { "signature": signature, "url": url }
            }
        })
        .to_string()
    }

    /// 本地临时静态服务器:只响应检查 JSON 与产物下载两个 GET。
    struct TestServer {
        addr: SocketAddr,
    }

    impl TestServer {
        fn start(artifact: &'static [u8], version: &str, signature: &'static str) -> Self {
            let listener = TcpListener::bind("127.0.0.1:0").expect("bind test server");
            let addr = listener.local_addr().expect("test server addr");
            let target = tauri_plugin_updater::target().expect("supported test target");
            let manifest = manifest(
                &target,
                version,
                &format!("http://{addr}/artifact.bin"),
                signature,
            );
            thread::spawn(move || {
                for stream in listener.incoming() {
                    let Ok(mut stream) = stream else { break };
                    let mut request = Vec::new();
                    let mut buffer = [0u8; 1024];
                    while !request.windows(4).any(|window| window == b"\r\n\r\n") {
                        match stream.read(&mut buffer) {
                            Ok(0) | Err(_) => break,
                            Ok(read) => request.extend_from_slice(&buffer[..read]),
                        }
                    }
                    let request = String::from_utf8_lossy(&request);
                    let path = request
                        .lines()
                        .next()
                        .and_then(|line| line.split_whitespace().nth(1))
                        .unwrap_or("/");
                    let (status, content_type, body): (&str, &str, &[u8]) = match path {
                        "/latest.json" => ("200 OK", "application/json", manifest.as_bytes()),
                        "/artifact.bin" => ("200 OK", "application/octet-stream", artifact),
                        _ => ("404 Not Found", "text/plain", b"not found"),
                    };
                    let header = format!(
                        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        body.len()
                    );
                    let _ = stream.write_all(header.as_bytes());
                    let _ = stream.write_all(body);
                    let _ = stream.flush();
                }
            });
            Self { addr }
        }

        fn endpoint(&self) -> tauri::Url {
            tauri::Url::parse(&format!("http://{}/latest.json", self.addr)).expect("endpoint")
        }
    }

    fn mock_app() -> tauri::App<MockRuntime> {
        let mut context = mock_context(noop_assets());
        context.config_mut().plugins.0.insert(
            "updater".into(),
            serde_json::json!({
                "pubkey": TEST_PUBKEY,
                "dangerousInsecureTransportProtocol": true
            }),
        );
        mock_builder()
            .plugin(tauri_plugin_updater::Builder::new().build())
            .build(context)
            .expect("mock app")
    }

    fn testing_service(
        app: &tauri::App<MockRuntime>,
        endpoint: tauri::Url,
        dir: &tempfile::TempDir,
    ) -> UpdateService<MockRuntime> {
        UpdateService::assembled(
            app.handle().clone(),
            dir.path().join(crate::update::gate::STATE_FILE_NAME),
            Some(UpdateConfig {
                channel: channel::Channel::Dev,
                endpoint,
                pubkey: TEST_PUBKEY.to_string(),
            }),
        )
    }

    #[tokio::test]
    async fn local_static_server_check_and_download_succeed() {
        let app = mock_app();
        let dir = tempfile::tempdir().expect("temp dir");
        let server = TestServer::start(TEST_ARTIFACT, "9.9.9", TEST_SIGNATURE);
        let service = testing_service(&app, server.endpoint(), &dir);

        let outcome = service.check_now().await.expect("check succeeds");
        assert_eq!(outcome, UpdateCheckOutcome::Ready);

        let snapshot = service.snapshot();
        assert_eq!(snapshot.phase, UpdatePhase::Ready);
        assert_eq!(snapshot.version.as_deref(), Some("9.9.9"));
        assert_eq!(snapshot.notes.as_deref(), Some("测试更新"));
        assert!(snapshot.error.is_none());
    }

    #[tokio::test]
    async fn same_version_reports_up_to_date() {
        let app = mock_app();
        let dir = tempfile::tempdir().expect("temp dir");
        let server = TestServer::start(TEST_ARTIFACT, "0.1.0", TEST_SIGNATURE);
        let service = testing_service(&app, server.endpoint(), &dir);

        let outcome = service.check_now().await.expect("check succeeds");
        assert_eq!(outcome, UpdateCheckOutcome::UpToDate);
        assert_eq!(service.snapshot().phase, UpdatePhase::Idle);
    }

    #[tokio::test]
    async fn signature_mismatch_is_rejected() {
        let app = mock_app();
        let dir = tempfile::tempdir().expect("temp dir");
        let server = TestServer::start(TEST_ARTIFACT, "9.9.9", TEST_TAMPERED_SIGNATURE);
        let service = testing_service(&app, server.endpoint(), &dir);

        let error = service.check_now().await.expect_err("must reject");
        assert_eq!(error.code, ErrorCode::UpdateDownloadFailed);
        let snapshot = service.snapshot();
        assert_eq!(snapshot.phase, UpdatePhase::Idle);
        assert!(snapshot.error.is_some());
    }

    #[tokio::test]
    async fn install_without_ready_update_is_rejected() {
        let app = mock_app();
        let dir = tempfile::tempdir().expect("temp dir");
        let server = TestServer::start(TEST_ARTIFACT, "9.9.9", TEST_SIGNATURE);
        let service = testing_service(&app, server.endpoint(), &dir);

        let error = service.install().expect_err("not ready");
        assert_eq!(error.code, ErrorCode::UpdateNotReady);
    }
}
