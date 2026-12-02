//! `render_markdown`: Rust-side parsing + sanitization for both the read-only
//! view and the editing preview.

use crate::error::{AppError, ErrorCode};
use crate::markdown::render_document;
use crate::security::path_guard::{ensure_markdown_extension, resolve_file_in_workspace};
use crate::state::AppState;
use serde::Serialize;
use tauri::State;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderResponse {
    pub html: String,
}

pub fn render_markdown_impl(
    state: &AppState,
    path: String,
    content: String,
) -> Result<RenderResponse, AppError> {
    let root = state
        .current_root()
        .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))?;
    let canonical = resolve_file_in_workspace(&root, &path)?;
    ensure_markdown_extension(&canonical)?;
    let html = render_document(&content, &canonical, &root)?;
    Ok(RenderResponse { html })
}

#[tauri::command]
pub fn render_markdown(
    state: State<'_, AppState>,
    path: String,
    content: String,
) -> Result<RenderResponse, AppError> {
    render_markdown_impl(state.inner(), path, content)
}
