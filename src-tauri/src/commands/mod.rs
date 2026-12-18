pub mod ai_chat;
pub mod ai_dynamic;
pub mod document;
pub mod fonts;
pub mod image;
pub mod open;
pub mod persistence;
pub mod remote;
pub mod render;
pub mod translation;
pub mod update;
pub mod window;
pub mod workspace;

use std::sync::Arc;

use russh_sftp::client::SftpSession;

use crate::error::{AppError, ErrorCode};
use crate::remote::session::RemoteSession;
use crate::state::AppState;

fn remote_disconnected_error() -> AppError {
    AppError::new(ErrorCode::ConnectionFailed, "远程连接已断开")
}

async fn reconnect_remote_session(session: &mut RemoteSession) -> Result<(), AppError> {
    session.reconnect().await.map_err(|error| {
        AppError::new(
            ErrorCode::ConnectionFailed,
            format!("远程连接已断开，重连失败：{}", error.message),
        )
    })
}

/// 读取远程文档/图片前获取 SFTP 句柄:连接已断开时按需执行有界重连。
pub(crate) async fn remote_sftp_for_read(state: &AppState) -> Result<Arc<SftpSession>, AppError> {
    let mut guard = state.remote_session.lock().await;
    let session = guard.as_mut().ok_or_else(remote_disconnected_error)?;
    if !session.is_connected() {
        reconnect_remote_session(session).await?;
    }
    session.sftp().map_err(|_| remote_disconnected_error())
}

/// 读取因传输中断失败后丢弃旧连接并重建,返回新的 SFTP 句柄。
pub(crate) async fn reconnect_remote_sftp_for_read(
    state: &AppState,
) -> Result<Arc<SftpSession>, AppError> {
    let mut guard = state.remote_session.lock().await;
    let session = guard.as_mut().ok_or_else(remote_disconnected_error)?;
    session.close();
    reconnect_remote_session(session).await?;
    session.sftp().map_err(|_| remote_disconnected_error())
}
