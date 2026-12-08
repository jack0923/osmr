//! 远程会话:一条 SSH 连接上的 SFTP 会话。
//!
//! 生命周期跟随远程工作区(设计 D3):工作区关闭或切换时整会话丢弃即断开;
//! 断线后由调用方按需 [`RemoteSession::reconnect`],重连尝试有界并退避。
//! 工作区的挂接在 open_workspace 的远程分支完成(任务 4.2)。

use std::sync::Arc;
use std::time::Duration;

use russh_sftp::client::SftpSession;

use crate::error::{AppError, ErrorCode};

use super::connection::{self, Connected, ConnectionOptions};

/// 首次连接之外的额外重试次数;总量 = 1 + RECONNECT_ATTEMPTS。
pub const RECONNECT_ATTEMPTS: usize = 2;
const RECONNECT_BACKOFF: Duration = Duration::from_millis(300);

struct RemoteInner {
    #[allow(dead_code)]
    connected: Connected,
    /// 共享句柄:扫描、轮询与读取各自持有一份,避免在长 IO 期间占用
    /// `AppState::remote_session` 锁;重连时整体替换。
    sftp: Arc<SftpSession>,
}

impl RemoteInner {
    async fn establish(options: &ConnectionOptions) -> Result<Self, AppError> {
        let connected = connect_with_retry(options).await?;
        let channel = connected
            .session
            .channel_open_session()
            .await
            .map_err(transport_error)?;
        channel
            .request_subsystem(true, "sftp")
            .await
            .map_err(transport_error)?;
        let sftp = SftpSession::new(channel.into_stream())
            .await
            .map_err(|error| {
                AppError::new(
                    ErrorCode::ConnectionFailed,
                    format!("SFTP 初始化失败：{error}"),
                )
            })?;
        Ok(Self {
            connected,
            sftp: Arc::new(sftp),
        })
    }
}

fn transport_error(error: russh::Error) -> AppError {
    AppError::new(
        ErrorCode::ConnectionFailed,
        format!("远程连接失败：{error}"),
    )
}

/// 有界重连:失败后短暂退避再试,返回最后一次错误。
async fn connect_with_retry(options: &ConnectionOptions) -> Result<Connected, AppError> {
    let mut last_error = None;
    for attempt in 0..=RECONNECT_ATTEMPTS {
        match connection::connect(options.clone()).await {
            Ok(connected) => return Ok(connected),
            Err(error) => {
                // 认证失败与指纹变更不可通过重试修复,立即失败。
                if !matches!(error.code, ErrorCode::ConnectionFailed | ErrorCode::IoError) {
                    return Err(error);
                }
                last_error = Some(error);
                if attempt < RECONNECT_ATTEMPTS {
                    tokio::time::sleep(RECONNECT_BACKOFF).await;
                }
            }
        }
    }
    Err(last_error.expect("at least one connection attempt"))
}

/// 远程工作区持有的会话句柄;丢弃即断开(Handle 与 SFTP 通道随之关闭)。
pub struct RemoteSession {
    options: ConnectionOptions,
    inner: Option<RemoteInner>,
}

impl RemoteSession {
    pub async fn open(options: ConnectionOptions) -> Result<Self, AppError> {
        let inner = RemoteInner::establish(&options).await?;
        Ok(Self {
            options,
            inner: Some(inner),
        })
    }

    pub fn is_connected(&self) -> bool {
        self.inner.is_some()
    }

    pub fn fingerprint(&self) -> Option<&str> {
        self.inner
            .as_ref()
            .map(|inner| inner.connected.fingerprint.as_str())
    }

    /// 当前 SFTP 会话的共享句柄;已关闭/断线时返回 CONNECTION_FAILED。
    ///
    /// 调用方可在释放会话锁后继续使用该句柄:重连只会替换新句柄,
    /// 旧句柄上的在途请求各自结束。
    pub fn sftp(&self) -> Result<Arc<SftpSession>, AppError> {
        self.inner
            .as_ref()
            .map(|inner| Arc::clone(&inner.sftp))
            .ok_or_else(|| AppError::new(ErrorCode::ConnectionFailed, "远程连接已断开"))
    }

    /// 关闭会话(工作区关闭/切换时调用);重复关闭幂等。
    pub fn close(&mut self) {
        self.inner = None;
    }

    /// 断线后按需重连:以原连接参数重建 SSH + SFTP,重试有界。
    pub async fn reconnect(&mut self) -> Result<(), AppError> {
        self.inner = None;
        let inner = RemoteInner::establish(&self.options).await?;
        self.inner = Some(inner);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recursive_connect_is_bounded() {
        // 参数约束的静态断言:有界重试与退避存在,且总量不是无限循环。
        const { assert!(RECONNECT_ATTEMPTS >= 1) };
        assert!(RECONNECT_BACKOFF > Duration::ZERO);
    }
}
