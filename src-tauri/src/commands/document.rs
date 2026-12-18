//! Document read and edit-session commands.
//!
//! `read_document` is read-only. Writing is only possible through
//! `save_document`, which accepts nothing but a session id and the new text;
//! the path and encoding come from the backend-owned session.

use crate::encoding::{
    DecodedDocument, Eol, MAX_DOCUMENT_BYTES, decode_bytes, encode_text, ensure_size_limit,
    sha256_hex,
};
use crate::error::{AppError, ErrorCode};
use crate::security::edit_session::{EditSession, SaveOutcome, atomic_write, read_disk_bytes};
use crate::security::path_guard::{
    content_kind, display_path, ensure_content_extension, ensure_markdown_extension, is_within,
    relative_slash, resolve_file_in_workspace,
};
use crate::state::{AppState, now_millis};
use russh_sftp::client::SftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::StatusCode;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::State;

/// 远程文档的远端签名(design D8):未来保存前定向 stat 比对使用。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteSignature {
    pub mtime: u64,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentContent {
    pub path: String,
    pub relative_path: String,
    pub content: String,
    pub hash: String,
    pub eol: Eol,
    pub had_bom: bool,
    pub size_bytes: u64,
    pub modified_at: u64,
    /// Content kind derived from the extension: `"markdown"` or `"yaml"`.
    pub kind: String,
    /// 远程工作区文档的远端签名;本地文档为 null。
    pub remote_signature: Option<RemoteSignature>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BeginEditResponse {
    pub session_id: String,
    pub eol: Eol,
    pub had_bom: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveDocumentResponse {
    pub hash: String,
    pub size_bytes: u64,
    pub saved_at: u64,
}

fn require_root(state: &AppState) -> Result<PathBuf, AppError> {
    state
        .current_root()
        .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))
}

/// Raw read result shared by the read-only and edit-session paths.
struct ReadFile {
    canonical: PathBuf,
    decoded: DecodedDocument,
    size_bytes: u64,
    modified_at: u64,
    kind: &'static str,
}

fn read_markdown(root: &Path, path_str: &str) -> Result<ReadFile, AppError> {
    let canonical = resolve_file_in_workspace(root, path_str)?;
    ensure_content_extension(&canonical)?;
    let kind = content_kind(&canonical).ok_or_else(|| {
        AppError::new(
            ErrorCode::UnsupportedMediaType,
            "仅支持 .md、.markdown、.yml 或 .yaml 文件",
        )
    })?;

    let metadata = fs::metadata(&canonical).map_err(|error| AppError::io(&error))?;
    ensure_size_limit(metadata.len(), MAX_DOCUMENT_BYTES)?;

    let bytes = fs::read(&canonical).map_err(|error| AppError::io(&error))?;
    ensure_size_limit(bytes.len() as u64, MAX_DOCUMENT_BYTES)?;

    let decoded = decode_bytes(&bytes)?;
    let modified_at = metadata
        .modified()
        .ok()
        .and_then(|modified| modified.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0);

    Ok(ReadFile {
        canonical,
        decoded,
        size_bytes: metadata.len(),
        modified_at,
        kind,
    })
}

pub fn read_document_impl(state: &AppState, path: String) -> Result<DocumentContent, AppError> {
    let root = require_root(state)?;
    let read = read_markdown(&root, &path)?;
    let relative_path = relative_slash(&root, &read.canonical).unwrap_or_else(|| path.clone());

    Ok(DocumentContent {
        path: display_path(&read.canonical),
        relative_path,
        content: read.decoded.content,
        hash: read.decoded.hash,
        eol: read.decoded.eol,
        had_bom: read.decoded.had_bom,
        size_bytes: read.size_bytes,
        modified_at: read.modified_at,
        kind: read.kind.to_string(),
        remote_signature: None,
    })
}

fn map_remote_read_error(error: SftpError) -> AppError {
    match &error {
        SftpError::Status(status) if status.status_code == StatusCode::NoSuchFile => {
            AppError::not_found("文件或目录不存在")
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

fn remote_relative(root: &str, path: &str) -> String {
    if path == root {
        return String::new();
    }
    if root == "/" {
        return path.trim_start_matches('/').to_string();
    }
    path.strip_prefix(&format!("{root}/"))
        .unwrap_or(path)
        .to_string()
}

/// 远程工作区文档读取:远程路径守卫 + 拒链 + SFTP 读取 + 远端签名。
pub async fn read_document_remote_impl(
    state: &AppState,
    path: String,
) -> Result<DocumentContent, AppError> {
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
    let remote_path = crate::remote::path::normalize_remote_path(&path)?;
    if !crate::remote::path::is_within_remote(&remote_root, &remote_path) {
        return Err(AppError::new(
            ErrorCode::OutsideWorkspace,
            "路径不在当前工作区内，已拒绝访问",
        ));
    }
    ensure_content_extension(Path::new(&remote_path))?;
    let kind = content_kind(Path::new(&remote_path)).ok_or_else(|| {
        AppError::new(
            ErrorCode::UnsupportedMediaType,
            "仅支持 .md、.markdown、.yml 或 .yaml 文件",
        )
    })?;

    // 连接已断开时按需有界重连;读取期间不持有会话锁,不阻塞轮询/扫描。
    let first = {
        let sftp = super::remote_sftp_for_read(state).await?;
        read_remote_document_with(&sftp, &remote_root, &remote_path, kind).await
    };
    match first {
        Err(error) if error.code == ErrorCode::ConnectionFailed => {
            // 传输中断:丢弃旧连接重建后重试一次,重连失败返回 CONNECTION_FAILED。
            let sftp = super::reconnect_remote_sftp_for_read(state).await?;
            read_remote_document_with(&sftp, &remote_root, &remote_path, kind).await
        }
        other => other,
    }
}

async fn read_remote_document_with(
    sftp: &SftpSession,
    remote_root: &str,
    remote_path: &str,
    kind: &'static str,
) -> Result<DocumentContent, AppError> {
    let attributes = sftp
        .symlink_metadata(remote_path)
        .await
        .map_err(map_remote_read_error)?;
    if attributes.is_symlink() {
        return Err(AppError::new(ErrorCode::NotAFile, "拒绝访问符号链接"));
    }
    if attributes.is_dir() {
        return Err(AppError::new(
            ErrorCode::NotAFile,
            "目标是一个目录，不是文件",
        ));
    }
    if !attributes.is_regular() {
        return Err(AppError::new(ErrorCode::NotAFile, "目标不是普通文件"));
    }
    ensure_size_limit(attributes.size.unwrap_or(0), MAX_DOCUMENT_BYTES)?;

    let bytes = sftp
        .read(remote_path)
        .await
        .map_err(map_remote_read_error)?;
    ensure_size_limit(bytes.len() as u64, MAX_DOCUMENT_BYTES)?;
    let decoded = decode_bytes(&bytes)?;
    let mtime = attributes.mtime.unwrap_or(0) as u64;

    Ok(DocumentContent {
        path: remote_path.to_string(),
        relative_path: remote_relative(remote_root, remote_path),
        content: decoded.content,
        hash: decoded.hash,
        eol: decoded.eol,
        had_bom: decoded.had_bom,
        size_bytes: bytes.len() as u64,
        modified_at: mtime.saturating_mul(1000),
        kind: kind.to_string(),
        remote_signature: Some(RemoteSignature {
            mtime,
            size: attributes.size.unwrap_or(bytes.len() as u64),
        }),
    })
}

pub fn begin_edit_impl(
    state: &AppState,
    path: String,
    expected_hash: String,
) -> Result<BeginEditResponse, AppError> {
    // 远程工作区一律只读(editing-sessions 规格)。
    let is_remote = state
        .workspace
        .read()
        .expect("workspace lock poisoned")
        .as_ref()
        .is_some_and(|workspace| workspace.remote_ref().is_some());
    if is_remote {
        return Err(AppError::new(
            ErrorCode::RemoteReadOnly,
            "远程工作区为只读，无法进入编辑模式",
        ));
    }

    let root = require_root(state)?;
    // 编辑会话全局唯一:已有活动会话时先返回 EDIT_SESSION_ACTIVE,
    // 不再读取磁盘或比较哈希基线(editing-sessions 规格)。
    let mut guard = state
        .edit_session
        .lock()
        .expect("edit session lock poisoned");
    if guard.is_some() {
        return Err(AppError::new(
            ErrorCode::EditSessionActive,
            "已有其他文档处于编辑状态，请先结束当前编辑",
        ));
    }

    let read = read_markdown(&root, &path)?;
    // Editing stays Markdown-only: YAML documents are view-only, so an edit
    // session can never be created for them regardless of UI state.
    ensure_markdown_extension(&read.canonical)?;

    if read.decoded.hash != expected_hash {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "文件在打开后被修改，请重新加载后再进入编辑模式",
        )
        .with_details(serde_json::json!({
            "expectedHash": expected_hash,
            "actualHash": read.decoded.hash,
        })));
    }

    let session = EditSession {
        session_id: uuid::Uuid::new_v4().to_string(),
        document_path: read.canonical,
        base_hash: read.decoded.hash,
        eol: read.decoded.eol,
        had_bom: read.decoded.had_bom,
        created_at: now_millis(),
    };
    let response = BeginEditResponse {
        session_id: session.session_id.clone(),
        eol: session.eol,
        had_bom: session.had_bom,
    };
    *guard = Some(session);
    Ok(response)
}

fn save_session(
    session: &mut EditSession,
    content: &str,
    root: &Path,
) -> Result<SaveOutcome, AppError> {
    if !is_within(root, &session.document_path) {
        return Err(AppError::new(
            ErrorCode::NoEditSession,
            "编辑会话已失效，请重新进入编辑模式",
        ));
    }

    let disk_bytes = read_disk_bytes(&session.document_path)?;
    let disk_hash = sha256_hex(&disk_bytes);
    if disk_hash != session.base_hash {
        return Err(AppError::new(
            ErrorCode::Conflict,
            "文件已被外部修改，保存被阻止，请重新加载磁盘版本或取消保存",
        )
        .with_details(serde_json::json!({
            "baseHash": session.base_hash,
            "diskHash": disk_hash,
        })));
    }

    let encoded = encode_text(content, session.eol, session.had_bom);
    ensure_size_limit(encoded.len() as u64, MAX_DOCUMENT_BYTES)?;

    atomic_write(&session.document_path, &encoded)?;
    session.base_hash = sha256_hex(&encoded);

    Ok(SaveOutcome {
        hash: session.base_hash.clone(),
        size_bytes: encoded.len() as u64,
        saved_at: now_millis(),
    })
}

pub fn save_document_impl(
    state: &AppState,
    session_id: String,
    content: String,
) -> Result<SaveDocumentResponse, AppError> {
    let mut guard = state
        .edit_session
        .lock()
        .expect("edit session lock poisoned");
    let root = require_root(state)?;

    let session = match guard.as_mut() {
        Some(session) if session.session_id == session_id => session,
        Some(_) => {
            return Err(AppError::new(
                ErrorCode::EditSessionMismatch,
                "编辑会话与目标文档不匹配",
            ));
        }
        None => {
            return Err(AppError::new(
                ErrorCode::NoEditSession,
                "当前没有编辑会话，保存被拒绝（只读模式）",
            ));
        }
    };

    let outcome = save_session(session, &content, &root)?;
    Ok(SaveDocumentResponse {
        hash: outcome.hash,
        size_bytes: outcome.size_bytes,
        saved_at: outcome.saved_at,
    })
}

pub fn end_edit_impl(state: &AppState, session_id: String) -> Result<(), AppError> {
    let mut guard = state
        .edit_session
        .lock()
        .expect("edit session lock poisoned");
    if guard
        .as_ref()
        .map(|session| session.session_id == session_id)
        .unwrap_or(false)
    {
        *guard = None;
    }
    Ok(())
}

#[tauri::command]
pub async fn read_document(
    state: State<'_, AppState>,
    path: String,
) -> Result<DocumentContent, AppError> {
    let is_remote = state
        .workspace
        .read()
        .expect("workspace lock poisoned")
        .as_ref()
        .is_some_and(|workspace| workspace.remote_ref().is_some());
    if is_remote {
        read_document_remote_impl(state.inner(), path).await
    } else {
        read_document_impl(state.inner(), path)
    }
}

#[tauri::command]
pub fn begin_edit(
    state: State<'_, AppState>,
    path: String,
    expected_hash: String,
) -> Result<BeginEditResponse, AppError> {
    begin_edit_impl(state.inner(), path, expected_hash)
}

#[tauri::command]
pub fn save_document(
    state: State<'_, AppState>,
    session_id: String,
    content: String,
) -> Result<SaveDocumentResponse, AppError> {
    save_document_impl(state.inner(), session_id, content)
}

#[tauri::command]
pub fn end_edit(state: State<'_, AppState>, session_id: String) -> Result<(), AppError> {
    end_edit_impl(state.inner(), session_id)
}
