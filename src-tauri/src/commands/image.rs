//! `read_image`: the only way the frontend can obtain local image bytes.
//!
//! Paths are workspace-relative; the command canonicalizes them, checks
//! containment, rejects symlinks and non-files, enforces the MIME allow-list
//! and a 32 MiB cap, then returns Base64. MIME is derived from the extension
//! only — never by content sniffing.

use crate::error::{AppError, ErrorCode};
use crate::security::path_guard::{has_parent_dir, has_root_component, is_within};
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use russh_sftp::client::SftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::StatusCode;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;

use crate::state::AppState;

/// Upper bound for a single image.
pub const MAX_IMAGE_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageData {
    pub mime: String,
    pub size_bytes: u64,
    pub data_base64: String,
}

/// Extension → MIME mapping. Must match `contracts/image-command.md` §3.
pub fn image_mime_for_extension(extension: &str) -> Option<&'static str> {
    match extension.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "bmp" => Some("image/bmp"),
        "ico" => Some("image/x-icon"),
        "avif" => Some("image/avif"),
        "svg" => Some("image/svg+xml"),
        _ => None,
    }
}

pub fn is_allowed_image_path(path: &Path) -> bool {
    path.extension()
        .and_then(|extension| extension.to_str())
        .and_then(image_mime_for_extension)
        .is_some()
}

/// Validate a workspace-relative path string.
pub fn validate_relative_path(relative: &str) -> Result<PathBuf, AppError> {
    let trimmed = relative.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_path("图片路径不能为空"));
    }
    if trimmed.contains(':') {
        return Err(AppError::invalid_path(
            "图片路径必须是工作区相对路径（不得为绝对路径或包含盘符）",
        ));
    }
    let path = PathBuf::from(trimmed);
    if path.is_absolute() || has_root_component(&path) {
        return Err(AppError::invalid_path(
            "图片路径必须是工作区相对路径（不得以 / 或 \\ 开头）",
        ));
    }
    if has_parent_dir(&path) {
        return Err(AppError::invalid_path("图片路径不能包含 `..` 组件"));
    }
    Ok(path)
}

/// Resolve and read an image relative to a canonical workspace root.
pub fn read_image_relative(root: &Path, relative: &str) -> Result<ImageData, AppError> {
    let relative_path = validate_relative_path(relative)?;
    let joined = root.join(&relative_path);

    let canonical = fs::canonicalize(&joined).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => AppError::not_found("图片文件不存在"),
        _ => AppError::io(&error),
    })?;

    if !is_within(root, &canonical) {
        return Err(AppError::new(
            ErrorCode::OutsideWorkspace,
            "图片路径不在当前工作区内，已拒绝访问",
        ));
    }

    let metadata = fs::symlink_metadata(&joined).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => AppError::not_found("图片文件不存在"),
        _ => AppError::io(&error),
    })?;
    if metadata.file_type().is_symlink() || !metadata.is_file() {
        return Err(AppError::new(
            ErrorCode::NotAFile,
            "图片目标不是普通文件（可能是目录或符号链接）",
        ));
    }

    let extension = joined
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or_default();
    let mime = image_mime_for_extension(extension).ok_or_else(|| {
        AppError::new(
            ErrorCode::UnsupportedMediaType,
            "不支持的图片类型（仅允许 png/jpg/jpeg/gif/webp/bmp/ico/avif/svg）",
        )
    })?;

    if metadata.len() > MAX_IMAGE_BYTES {
        return Err(AppError::new(
            ErrorCode::FileTooLarge,
            format!("图片超过 {} MiB 上限", MAX_IMAGE_BYTES / (1024 * 1024)),
        ));
    }

    let bytes = fs::read(&canonical).map_err(|error| AppError::io(&error))?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(AppError::new(
            ErrorCode::FileTooLarge,
            "图片超过 32 MiB 上限",
        ));
    }

    Ok(ImageData {
        mime: mime.to_string(),
        size_bytes: bytes.len() as u64,
        data_base64: BASE64.encode(bytes),
    })
}

fn map_remote_image_error(error: SftpError) -> AppError {
    match &error {
        SftpError::Status(status) if status.status_code == StatusCode::NoSuchFile => {
            AppError::not_found("图片文件不存在")
        }
        SftpError::Status(status) if status.status_code == StatusCode::PermissionDenied => {
            AppError::new(ErrorCode::IoError, "远程读取被拒绝：权限不足")
        }
        _ => AppError::new(
            ErrorCode::ConnectionFailed,
            format!("远程读取失败：{error}"),
        ),
    }
}

/// 远程工作区图片读取:同一约束集(相对路径、拒链、类型白名单、32 MiB)。
pub async fn read_image_remote_impl(
    state: &AppState,
    relative: String,
) -> Result<ImageData, AppError> {
    let remote_root = {
        let workspace = state.workspace.read().expect("workspace lock poisoned");
        let workspace = workspace
            .as_ref()
            .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))?;
        workspace
            .remote_ref()
            .map(|(_, root)| root.to_string())
            .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "当前不是远程工作区"))?
    };
    let remote_path = crate::remote::path::resolve_relative_in_remote(&remote_root, &relative)?;
    let extension = Path::new(&remote_path)
        .extension()
        .and_then(|extension| extension.to_str())
        .unwrap_or_default();
    let mime = image_mime_for_extension(extension).ok_or_else(|| {
        AppError::new(
            ErrorCode::UnsupportedMediaType,
            "不支持的图片类型（仅允许 png/jpg/jpeg/gif/webp/bmp/ico/avif/svg）",
        )
    })?;

    // 连接已断开时按需有界重连;读取期间不持有会话锁,不阻塞轮询/扫描。
    let first = {
        let sftp = super::remote_sftp_for_read(state).await?;
        read_remote_image_with(&sftp, &remote_path, mime).await
    };
    match first {
        Err(error) if error.code == ErrorCode::ConnectionFailed => {
            // 传输中断:丢弃旧连接重建后重试一次,重连失败返回 CONNECTION_FAILED。
            let sftp = super::reconnect_remote_sftp_for_read(state).await?;
            read_remote_image_with(&sftp, &remote_path, mime).await
        }
        other => other,
    }
}

async fn read_remote_image_with(
    sftp: &SftpSession,
    remote_path: &str,
    mime: &str,
) -> Result<ImageData, AppError> {
    let attributes = sftp
        .symlink_metadata(remote_path)
        .await
        .map_err(map_remote_image_error)?;
    if attributes.is_symlink() || !attributes.is_regular() {
        return Err(AppError::new(
            ErrorCode::NotAFile,
            "图片目标不是普通文件（可能是目录或符号链接）",
        ));
    }
    if attributes.size.unwrap_or(0) > MAX_IMAGE_BYTES {
        return Err(AppError::new(
            ErrorCode::FileTooLarge,
            format!("图片超过 {} MiB 上限", MAX_IMAGE_BYTES / (1024 * 1024)),
        ));
    }

    let bytes = sftp
        .read(remote_path)
        .await
        .map_err(map_remote_image_error)?;
    if bytes.len() as u64 > MAX_IMAGE_BYTES {
        return Err(AppError::new(
            ErrorCode::FileTooLarge,
            "图片超过 32 MiB 上限",
        ));
    }

    Ok(ImageData {
        mime: mime.to_string(),
        size_bytes: bytes.len() as u64,
        data_base64: BASE64.encode(bytes),
    })
}

pub fn read_image_impl(state: &AppState, path: String) -> Result<ImageData, AppError> {
    let root = state
        .current_root()
        .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))?;
    read_image_relative(&root, &path)
}

#[tauri::command]
pub async fn read_image(state: State<'_, AppState>, path: String) -> Result<ImageData, AppError> {
    let is_remote = state
        .workspace
        .read()
        .expect("workspace lock poisoned")
        .as_ref()
        .is_some_and(|workspace| workspace.remote_ref().is_some());
    if is_remote {
        read_image_remote_impl(state.inner(), path).await
    } else {
        read_image_impl(state.inner(), path)
    }
}
