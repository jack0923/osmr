//! 远程路径守卫:与本地 `security::path_guard` 同一约束体系的远程对应物。
//!
//! 远程路径是 POSIX 绝对路径;拒绝空路径、相对路径与 `..` 组件,包含判定
//! 按组件边界进行;符号链接依据 SFTP 属性一律拒绝(与本地一致)。

use russh_sftp::protocol::FileAttributes;

use crate::error::{AppError, ErrorCode};

fn invalid(message: &str) -> AppError {
    AppError::new(ErrorCode::InvalidPath, message)
}

/// 校验并归一远程绝对路径:折叠重复斜杠与 `.`,拒绝 `..`、控制字符。
/// 根目录固定归一为 `/`。
pub fn normalize_remote_path(path: &str) -> Result<String, AppError> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(invalid("远程路径不能为空"));
    }
    if !trimmed.starts_with('/') {
        return Err(invalid("远程路径必须是绝对路径"));
    }
    if trimmed.chars().any(char::is_control) {
        return Err(invalid("远程路径包含非法字符"));
    }

    let mut components = Vec::new();
    for segment in trimmed.split('/') {
        match segment {
            "" | "." => continue,
            ".." => return Err(invalid("远程路径不能包含 `..` 组件")),
            other => components.push(other),
        }
    }
    Ok(if components.is_empty() {
        "/".to_string()
    } else {
        format!("/{}", components.join("/"))
    })
}

/// 组件级包含判定:两者都应是 [`normalize_remote_path`] 的输出。
pub fn is_within_remote(root: &str, candidate: &str) -> bool {
    if root == "/" {
        return candidate.starts_with('/');
    }
    let prefix = format!("{root}/");
    candidate == root || candidate.starts_with(&prefix)
}

/// 拒绝符号链接:SFTP lstat/readdir 属性判定(与本地"一律拒链"一致)。
pub fn ensure_not_symlink(attributes: &FileAttributes) -> Result<(), AppError> {
    if attributes.is_symlink() {
        return Err(AppError::new(ErrorCode::NotAFile, "拒绝访问符号链接"));
    }
    Ok(())
}

/// 把工作区相对路径拼接到远程根并校验包含;绝对路径与越界一律拒绝。
pub fn resolve_relative_in_remote(root: &str, relative: &str) -> Result<String, AppError> {
    if relative.trim_start().starts_with('/') {
        return Err(invalid("路径必须是工作区相对路径"));
    }
    let root = normalize_remote_path(root)?;
    let base = root.trim_end_matches('/');
    let candidate = normalize_remote_path(&format!("{base}/{relative}"))?;
    if !is_within_remote(&root, &candidate) {
        return Err(AppError::new(
            ErrorCode::OutsideWorkspace,
            "路径不在当前工作区内，已拒绝访问",
        ));
    }
    Ok(candidate)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_absolute_posix_paths() {
        assert_eq!(
            normalize_remote_path("/srv//project/./docs/").unwrap(),
            "/srv/project/docs"
        );
        assert_eq!(
            normalize_remote_path("  /srv/project  ").unwrap(),
            "/srv/project"
        );
        assert_eq!(normalize_remote_path("/").unwrap(), "/");
        assert_eq!(normalize_remote_path("//").unwrap(), "/");
    }

    #[test]
    fn rejects_empty_relative_and_parent_components() {
        for path in [
            "",
            "   ",
            "srv/project",
            "../srv",
            "/srv/../etc",
            "/a/../../b",
        ] {
            let error = normalize_remote_path(path).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidPath, "path={path:?}");
        }
        let error = normalize_remote_path("/srv/\u{0}bad").unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidPath);
    }

    #[test]
    fn containment_is_component_wise() {
        assert!(is_within_remote("/srv/proj", "/srv/proj"));
        assert!(is_within_remote("/srv/proj", "/srv/proj/docs/a.md"));
        assert!(!is_within_remote("/srv/proj", "/srv/proj-evil/a.md"));
        assert!(!is_within_remote("/srv/proj", "/srv"));
        assert!(is_within_remote("/", "/anything/here"));
        assert!(!is_within_remote("/", "relative"));
    }

    #[test]
    fn relative_resolution_rejects_absolute_and_escape() {
        assert_eq!(
            resolve_relative_in_remote("/srv/proj", "docs/a.md").unwrap(),
            "/srv/proj/docs/a.md"
        );
        assert_eq!(
            resolve_relative_in_remote("/srv/proj/", "./docs//a.md").unwrap(),
            "/srv/proj/docs/a.md"
        );
        for relative in ["/etc/passwd", "../outside.md", "docs/../../escape.md"] {
            let error = resolve_relative_in_remote("/srv/proj", relative).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidPath, "relative={relative:?}");
        }
    }

    #[test]
    fn symlinks_are_rejected_by_attributes() {
        let mut attrs = FileAttributes::default();
        attrs.set_symlink(true);
        let error = ensure_not_symlink(&attrs).unwrap_err();
        assert_eq!(error.code, ErrorCode::NotAFile);

        let mut dir = FileAttributes::default();
        dir.set_dir(true);
        assert!(ensure_not_symlink(&dir).is_ok());

        let mut regular = FileAttributes::default();
        regular.set_regular(true);
        assert!(ensure_not_symlink(&regular).is_ok());
    }
}
