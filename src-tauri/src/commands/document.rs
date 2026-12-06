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
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::State;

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
    })
}

pub fn begin_edit_impl(
    state: &AppState,
    path: String,
    expected_hash: String,
) -> Result<BeginEditResponse, AppError> {
    let root = require_root(state)?;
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
pub fn read_document(
    state: State<'_, AppState>,
    path: String,
) -> Result<DocumentContent, AppError> {
    read_document_impl(state.inner(), path)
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
