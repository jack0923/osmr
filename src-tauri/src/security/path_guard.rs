//! Path normalisation and workspace confinement.
//!
//! Every file path accepted from the frontend goes through this module:
//! empty / relative / `..`-bearing paths are rejected, the target is
//! canonicalized, compared component-wise against the authorized workspace
//! root, and symlinks or non-regular files are refused.

use crate::error::{AppError, ErrorCode};
use std::fs;
use std::path::{Component, Path, PathBuf};

/// True when any component is `..` (rejected even if it would stay inside).
pub fn has_parent_dir(path: &Path) -> bool {
    path.components()
        .any(|component| matches!(component, Component::ParentDir))
}

/// True when any component is a root or a Windows prefix.
pub fn has_root_component(path: &Path) -> bool {
    path.components()
        .any(|component| matches!(component, Component::RootDir | Component::Prefix(_)))
}

/// Component-wise "is `candidate` inside `root`" check.
///
/// Both paths must already be canonicalized so that prefix casing and
/// verbatim prefixes agree; this also prevents sibling directories such as
/// `root-evil` from matching a `root` prefix.
pub fn is_within(root: &Path, candidate: &Path) -> bool {
    let mut root_components = root.components();
    let mut candidate_components = candidate.components();
    loop {
        match (root_components.next(), candidate_components.next()) {
            (Some(a), Some(b)) => {
                if a != b {
                    return false;
                }
            }
            (Some(_), None) => return false,
            (None, _) => return true,
        }
    }
}

/// Serialize a path with forward slashes (wire format for tree ids).
pub fn path_to_slash(path: &Path) -> String {
    path.components()
        .map(|component| component.as_os_str().to_string_lossy().into_owned())
        .collect::<Vec<_>>()
        .join("/")
}

/// Strip Windows verbatim prefixes for display: `\\?\D:\x` -> `D:\x`.
pub fn display_path(path: &Path) -> String {
    let text = path.to_string_lossy().into_owned();
    if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = text.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        text
    }
}

/// Workspace-relative slash path, or `None` when `path` is outside `root`.
pub fn relative_slash(root: &Path, path: &Path) -> Option<String> {
    path.strip_prefix(root).ok().map(path_to_slash)
}

/// Validate a user-supplied absolute path string without touching the disk.
pub fn validate_absolute_path(path_str: &str) -> Result<PathBuf, AppError> {
    let trimmed = path_str.trim();
    if trimmed.is_empty() {
        return Err(AppError::invalid_path("路径不能为空"));
    }
    let path = PathBuf::from(trimmed);
    if !path.is_absolute() {
        return Err(AppError::invalid_path("路径必须是绝对路径"));
    }
    if has_parent_dir(&path) {
        return Err(AppError::invalid_path("路径不能包含 `..` 组件"));
    }
    Ok(path)
}

/// Canonicalize a folder chosen as the workspace root.
pub fn canonicalize_workspace(path_str: &str) -> Result<PathBuf, AppError> {
    let path = validate_absolute_path(path_str)?;
    let metadata = fs::metadata(&path).map_err(|_| {
        AppError::new(
            ErrorCode::NotADirectory,
            "所选路径不存在或无法访问，请选择一个文件夹",
        )
    })?;
    if !metadata.is_dir() {
        return Err(AppError::new(
            ErrorCode::NotADirectory,
            "所选路径不是文件夹",
        ));
    }
    fs::canonicalize(&path).map_err(|error| {
        AppError::new(
            ErrorCode::InvalidPath,
            format!("无法规范化工作区路径：{error}"),
        )
    })
}

/// Resolve and validate a Markdown document path inside the workspace.
///
/// The returned path is canonicalized and is guaranteed to be a regular
/// (non-symlink) file inside `root`. Extension checks happen in the caller.
pub fn resolve_file_in_workspace(root: &Path, path_str: &str) -> Result<PathBuf, AppError> {
    let candidate = validate_absolute_path(path_str)?;

    let link_meta = fs::symlink_metadata(&candidate).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => AppError::not_found("文件或目录不存在"),
        _ => AppError::io(&error),
    })?;
    if link_meta.file_type().is_symlink() {
        return Err(AppError::new(ErrorCode::NotAFile, "拒绝访问符号链接"));
    }
    if link_meta.is_dir() {
        return Err(AppError::new(
            ErrorCode::NotAFile,
            "目标是一个目录，不是文件",
        ));
    }

    let canonical = fs::canonicalize(&candidate).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => AppError::not_found("文件或目录不存在"),
        _ => AppError::io(&error),
    })?;

    if !is_within(root, &canonical) {
        return Err(AppError::new(
            ErrorCode::OutsideWorkspace,
            "路径不在当前工作区内，已拒绝访问",
        ));
    }

    let metadata = fs::metadata(&canonical).map_err(|error| AppError::io(&error))?;
    if metadata.is_dir() {
        return Err(AppError::new(
            ErrorCode::NotAFile,
            "目标是一个目录，不是文件",
        ));
    }
    if !metadata.is_file() {
        return Err(AppError::new(ErrorCode::NotAFile, "目标不是普通文件"));
    }

    Ok(canonical)
}

/// Markdown extensions accepted by the application (case-insensitive).
pub fn is_markdown_extension(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| {
            let lower = ext.to_ascii_lowercase();
            lower == "md" || lower == "markdown"
        })
        .unwrap_or(false)
}

/// Reject documents whose extension is not `.md` / `.markdown`.
pub fn ensure_markdown_extension(path: &Path) -> Result<(), AppError> {
    if is_markdown_extension(path) {
        Ok(())
    } else {
        Err(AppError::new(
            ErrorCode::UnsupportedMediaType,
            "仅支持 .md 或 .markdown 文件",
        ))
    }
}
