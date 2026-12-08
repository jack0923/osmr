//! 远程 SSH 连接:密码/密钥文件认证、首次连接指纹回报与 TOFU 锁定、
//! 指纹变更拒绝、连接超时(设计 D3/D4)。
//!
//! 返回的 `Connected.session` 是 SSH 会话句柄,调用方必须与后续 SFTP
//! 会话一同存活;丢弃句柄即关闭连接。

use std::sync::{Arc, Mutex};
use std::time::Duration;

use russh::client;
use russh::keys::{HashAlg, PrivateKeyWithHashAlg, PublicKeyOrCertificate};
use serde_json::json;

use crate::error::{AppError, ErrorCode};
use crate::persistence::ConnectionAuth;

/// 连接(握手 + 认证)总超时:自动恢复不阻塞启动(设计 D4)。
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Clone)]
pub struct ConnectionOptions {
    pub host: String,
    pub port: u16,
    pub user: String,
    pub auth: ConnectionAuth,
    /// 密钥文件认证时的本机私钥路径。
    pub key_path: Option<String>,
    /// 密码或密钥口令;只写不读。
    pub secret: Option<String>,
    /// 已锁定的服务器指纹;None 表示首次连接(接受任意密钥并回报观测值)。
    pub expected_fingerprint: Option<String>,
}

pub struct Connected {
    /// SSH 会话句柄;必须与后续 SFTP 会话一同存活。
    pub session: russh::client::Handle<ClientHandler>,
    /// 本次握手观测到的服务器指纹(`SHA256:...`)。
    pub fingerprint: String,
}

impl std::fmt::Debug for Connected {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter
            .debug_struct("Connected")
            .field("fingerprint", &self.fingerprint)
            .finish_non_exhaustive()
    }
}

/// 客户端处理器:记录观测指纹并按 TOFU 比对。
pub struct ClientHandler {
    expected_fingerprint: Option<String>,
    observed: Arc<Mutex<Option<String>>>,
}

impl ClientHandler {
    fn new(expected_fingerprint: Option<String>) -> (Self, Arc<Mutex<Option<String>>>) {
        let observed = Arc::new(Mutex::new(None));
        (
            Self {
                expected_fingerprint,
                observed: Arc::clone(&observed),
            },
            observed,
        )
    }
}

fn fingerprint_of(server_key: &PublicKeyOrCertificate) -> String {
    match server_key {
        PublicKeyOrCertificate::PublicKey { key, .. } => {
            key.fingerprint(HashAlg::Sha256).to_string()
        }
        PublicKeyOrCertificate::Certificate(certificate) => certificate
            .public_key()
            .fingerprint(HashAlg::Sha256)
            .to_string(),
    }
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        server_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        let fingerprint = fingerprint_of(server_key);
        *self.observed.lock().expect("fingerprint lock poisoned") = Some(fingerprint.clone());
        Ok(match &self.expected_fingerprint {
            Some(expected) => expected == &fingerprint,
            None => true,
        })
    }
}

/// 建立连接并完成认证;整体受 `CONNECT_TIMEOUT` 约束。
pub async fn connect(options: ConnectionOptions) -> Result<Connected, AppError> {
    match tokio::time::timeout(CONNECT_TIMEOUT, connect_inner(options)).await {
        Ok(result) => result,
        Err(_) => Err(AppError::new(
            ErrorCode::ConnectionFailed,
            "连接超时，请检查服务器地址与网络",
        )),
    }
}

async fn connect_inner(options: ConnectionOptions) -> Result<Connected, AppError> {
    let (handler, observed) = ClientHandler::new(options.expected_fingerprint.clone());
    let config = Arc::new(client::Config {
        inactivity_timeout: Some(Duration::from_secs(30)),
        keepalive_interval: Some(Duration::from_secs(20)),
        ..Default::default()
    });

    let mut session =
        match client::connect(config, (options.host.as_str(), options.port), handler).await {
            Ok(session) => session,
            Err(error) => return Err(classify_handshake_error(&options, &observed, &error)),
        };

    authenticate(&mut session, &options).await?;

    let fingerprint = observed
        .lock()
        .expect("fingerprint lock poisoned")
        .clone()
        .ok_or_else(|| AppError::new(ErrorCode::ConnectionFailed, "未能获取服务器指纹"))?;
    Ok(Connected {
        session,
        fingerprint,
    })
}

fn classify_handshake_error(
    options: &ConnectionOptions,
    observed: &Arc<Mutex<Option<String>>>,
    error: &russh::Error,
) -> AppError {
    let observed_fingerprint = observed.lock().expect("fingerprint lock poisoned").clone();
    if let (Some(expected), Some(observed_key)) =
        (&options.expected_fingerprint, observed_fingerprint)
        && expected != &observed_key
    {
        return AppError::new(ErrorCode::HostKeyChanged, "服务器指纹已变更，连接被拒绝")
            .with_details(json!({ "expected": expected, "observed": observed_key }));
    }
    AppError::new(
        ErrorCode::ConnectionFailed,
        format!("无法连接服务器：{error}"),
    )
}

async fn authenticate(
    session: &mut russh::client::Handle<ClientHandler>,
    options: &ConnectionOptions,
) -> Result<(), AppError> {
    match options.auth {
        ConnectionAuth::Password => {
            let Some(secret) = options.secret.as_deref() else {
                return Err(AppError::new(
                    ErrorCode::AuthFailed,
                    "缺少密码，请重新输入凭据",
                ));
            };
            let result = session
                .authenticate_password(options.user.clone(), secret)
                .await
                .map_err(|error| {
                    AppError::new(ErrorCode::AuthFailed, format!("认证失败：{error}"))
                })?;
            if !result.success() {
                return Err(AppError::new(
                    ErrorCode::AuthFailed,
                    "认证失败，请检查用户名或密码",
                ));
            }
        }
        ConnectionAuth::KeyFile => {
            let Some(path) = options.key_path.as_deref() else {
                return Err(AppError::new(
                    ErrorCode::InvalidConnection,
                    "缺少密钥文件路径",
                ));
            };
            let key =
                russh::keys::load_secret_key(path, options.secret.as_deref()).map_err(|error| {
                    AppError::new(ErrorCode::AuthFailed, format!("无法加载密钥文件：{error}"))
                })?;
            let key = PrivateKeyWithHashAlg::new(Arc::new(key), Some(HashAlg::Sha256));
            let result = session
                .authenticate_publickey(options.user.clone(), key)
                .await
                .map_err(|error| {
                    AppError::new(ErrorCode::AuthFailed, format!("认证失败：{error}"))
                })?;
            if !result.success() {
                return Err(AppError::new(
                    ErrorCode::AuthFailed,
                    "认证失败，请检查密钥或用户名",
                ));
            }
        }
    }
    Ok(())
}
