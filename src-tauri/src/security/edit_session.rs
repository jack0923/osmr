//! Backend-authoritative editing sessions and atomic saves.
//!
//! A document may only be written while an [`EditSession`] created by
//! `begin_edit` exists. The session owns the target path, the hash baseline,
//! and the original encoding, so a compromised frontend cannot redirect a
//! write to another file.

use crate::encoding::Eol;
use crate::error::{AppError, ErrorCode};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// One active edit session (at most one globally).
#[derive(Debug, Clone)]
pub struct EditSession {
    pub session_id: String,
    pub document_path: PathBuf,
    pub base_hash: String,
    pub eol: Eol,
    pub had_bom: bool,
    pub created_at: u64,
}

/// Result of a successful save.
#[derive(Debug, Clone)]
pub struct SaveOutcome {
    pub hash: String,
    pub size_bytes: u64,
    pub saved_at: u64,
}

/// Write `bytes` to `target` via a same-directory temporary file followed by
/// an atomic rename. On Windows, `Access denied` from a transient file lock is
/// retried a handful of times. On failure the original file is left untouched.
pub fn atomic_write(target: &Path, bytes: &[u8]) -> Result<(), AppError> {
    let directory = target
        .parent()
        .ok_or_else(|| AppError::new(ErrorCode::IoError, "目标路径没有父目录，无法写入"))?;

    let mut temp = tempfile::Builder::new()
        .prefix(".mdreader-save-")
        .suffix(".tmp")
        .tempfile_in(directory)
        .map_err(|error| AppError::io(&error))?;

    temp.write_all(bytes)
        .map_err(|error| AppError::io(&error))?;
    temp.as_file()
        .sync_all()
        .map_err(|error| AppError::io(&error))?;

    let mut attempts: u32 = 0;
    let mut temp = temp;
    loop {
        match temp.persist(target) {
            Ok(_) => return Ok(()),
            Err(error) => {
                let retryable =
                    error.error.kind() == std::io::ErrorKind::PermissionDenied && attempts < 5;
                if retryable {
                    attempts += 1;
                    std::thread::sleep(Duration::from_millis(50 * u64::from(attempts)));
                    temp = error.file;
                } else {
                    // Dropping `error.file` removes the temporary file.
                    return Err(AppError::new(
                        ErrorCode::IoError,
                        format!("保存失败，原文件未被修改：{}", error.error),
                    ));
                }
            }
        }
    }
}

/// Re-read the file on disk and return its raw bytes.
pub fn read_disk_bytes(path: &Path) -> Result<Vec<u8>, AppError> {
    fs::read(path).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => AppError::not_found("文件已不存在，无法保存"),
        _ => AppError::io(&error),
    })
}
