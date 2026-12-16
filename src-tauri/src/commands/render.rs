//! `render_markdown`: Rust-side parsing + sanitization for both the read-only
//! view and the editing preview.

use crate::error::{AppError, ErrorCode};
use crate::markdown::{render_document, render_document_remote, render_inline};
use crate::security::path_guard::{ensure_markdown_extension, resolve_file_in_workspace};
use crate::state::AppState;
use serde::Serialize;
use std::path::Path;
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
    // 远程工作区:纯字符串解析,图片占位符交给远程读取通道;不做本地 IO。
    let remote_root = {
        let workspace = state.workspace.read().expect("workspace lock poisoned");
        workspace
            .as_ref()
            .and_then(|workspace| workspace.remote_ref().map(|(_, root)| root.to_string()))
    };
    if let Some(remote_root) = remote_root {
        let remote_path = crate::remote::path::normalize_remote_path(&path)?;
        if !crate::remote::path::is_within_remote(&remote_root, &remote_path) {
            return Err(AppError::new(
                ErrorCode::OutsideWorkspace,
                "路径不在当前工作区内，已拒绝访问",
            ));
        }
        ensure_markdown_extension(Path::new(&remote_path))?;
        let html = render_document_remote(&content, &remote_path, &remote_root)?;
        return Ok(RenderResponse { html });
    }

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

/// Render inline Markdown text (e.g. an AI answer) to sanitized HTML.
/// Accepts plain text only and never touches the filesystem.
pub fn render_markdown_inline_impl(content: &str) -> RenderResponse {
    RenderResponse {
        html: render_inline(content),
    }
}

#[tauri::command]
pub fn render_markdown_inline(content: String) -> RenderResponse {
    render_markdown_inline_impl(&content)
}
