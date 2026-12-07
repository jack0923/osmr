//! Application error model shared by every Tauri command.
//!
//! Every command returns `Result<T, AppError>`; the error serializes to the
//! JSON shape described in `data-model.md` §9:
//! `{ "code": "OUTSIDE_WORKSPACE", "message": "...", "details": null }`.

use serde::Serialize;
use std::fmt;

/// Stable machine-readable error codes used by the frontend.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ErrorCode {
    NoWorkspace,
    InvalidPath,
    OutsideWorkspace,
    NotADirectory,
    NotAFile,
    NotFound,
    FileTooLarge,
    UnsupportedMediaType,
    DecodeError,
    NoEditSession,
    EditSessionActive,
    EditSessionMismatch,
    Conflict,
    ScanCancelled,
    ScanInProgress,
    FontEnumerationFailed,
    StoreWriteFailed,
    StoreValueTooLarge,
    IoError,
}

impl ErrorCode {
    pub fn as_str(self) -> &'static str {
        match self {
            ErrorCode::NoWorkspace => "NO_WORKSPACE",
            ErrorCode::InvalidPath => "INVALID_PATH",
            ErrorCode::OutsideWorkspace => "OUTSIDE_WORKSPACE",
            ErrorCode::NotADirectory => "NOT_A_DIRECTORY",
            ErrorCode::NotAFile => "NOT_A_FILE",
            ErrorCode::NotFound => "NOT_FOUND",
            ErrorCode::FileTooLarge => "FILE_TOO_LARGE",
            ErrorCode::UnsupportedMediaType => "UNSUPPORTED_MEDIA_TYPE",
            ErrorCode::DecodeError => "DECODE_ERROR",
            ErrorCode::NoEditSession => "NO_EDIT_SESSION",
            ErrorCode::EditSessionActive => "EDIT_SESSION_ACTIVE",
            ErrorCode::EditSessionMismatch => "EDIT_SESSION_MISMATCH",
            ErrorCode::Conflict => "CONFLICT",
            ErrorCode::ScanCancelled => "SCAN_CANCELLED",
            ErrorCode::ScanInProgress => "SCAN_IN_PROGRESS",
            ErrorCode::FontEnumerationFailed => "FONT_ENUMERATION_FAILED",
            ErrorCode::StoreWriteFailed => "STORE_WRITE_FAILED",
            ErrorCode::StoreValueTooLarge => "STORE_VALUE_TOO_LARGE",
            ErrorCode::IoError => "IO_ERROR",
        }
    }
}

/// Error payload rejected by every command.
#[derive(Debug, Clone, Serialize)]
pub struct AppError {
    pub code: ErrorCode,
    pub message: String,
    pub details: Option<serde_json::Value>,
}

impl AppError {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            details: None,
        }
    }

    pub fn with_details(mut self, details: serde_json::Value) -> Self {
        self.details = Some(details);
        self
    }

    pub fn io(error: &std::io::Error) -> Self {
        Self::new(ErrorCode::IoError, format!("文件系统操作失败：{error}"))
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::NotFound, message)
    }

    pub fn invalid_path(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidPath, message)
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code.as_str(), self.message)
    }
}

impl std::error::Error for AppError {}

impl From<std::io::Error> for AppError {
    fn from(error: std::io::Error) -> Self {
        AppError::io(&error)
    }
}
