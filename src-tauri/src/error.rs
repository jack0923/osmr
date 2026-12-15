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
    InvalidConnection,
    AuthFailed,
    ConnectionFailed,
    HostKeyChanged,
    RemoteReadOnly,
    UpdateDisabled,
    UpdateCheckFailed,
    UpdateDownloadFailed,
    UpdateInstallFailed,
    UpdateNotReady,
    TranslationFailed,
    TranslationBlocked,
    AiNotConfigured,
    AiAuthFailed,
    AiModelRejected,
    AiRequestFailed,
    AiCatalogFailed,
    InvalidAiConfig,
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
            ErrorCode::InvalidConnection => "INVALID_CONNECTION",
            ErrorCode::AuthFailed => "AUTH_FAILED",
            ErrorCode::ConnectionFailed => "CONNECTION_FAILED",
            ErrorCode::HostKeyChanged => "HOST_KEY_CHANGED",
            ErrorCode::RemoteReadOnly => "REMOTE_READ_ONLY",
            ErrorCode::UpdateDisabled => "UPDATE_DISABLED",
            ErrorCode::UpdateCheckFailed => "UPDATE_CHECK_FAILED",
            ErrorCode::UpdateDownloadFailed => "UPDATE_DOWNLOAD_FAILED",
            ErrorCode::UpdateInstallFailed => "UPDATE_INSTALL_FAILED",
            ErrorCode::UpdateNotReady => "UPDATE_NOT_READY",
            ErrorCode::TranslationFailed => "TRANSLATION_FAILED",
            ErrorCode::TranslationBlocked => "TRANSLATION_BLOCKED",
            ErrorCode::AiNotConfigured => "AI_NOT_CONFIGURED",
            ErrorCode::AiAuthFailed => "AI_AUTH_FAILED",
            ErrorCode::AiModelRejected => "AI_MODEL_REJECTED",
            ErrorCode::AiRequestFailed => "AI_REQUEST_FAILED",
            ErrorCode::AiCatalogFailed => "AI_CATALOG_FAILED",
            ErrorCode::InvalidAiConfig => "INVALID_AI_CONFIG",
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_shape_is_stable() {
        let error = AppError::new(ErrorCode::ConnectionFailed, "无法连接");
        let value = serde_json::to_value(&error).expect("serializes");
        assert_eq!(value["code"], "CONNECTION_FAILED");
        assert_eq!(value["message"], "无法连接");
        assert!(value.get("details").is_some(), "details key always present");
        assert!(value["details"].is_null());
    }

    #[test]
    fn remote_error_codes_are_screaming_snake_case() {
        for (code, expected) in [
            (ErrorCode::AuthFailed, "AUTH_FAILED"),
            (ErrorCode::ConnectionFailed, "CONNECTION_FAILED"),
            (ErrorCode::HostKeyChanged, "HOST_KEY_CHANGED"),
            (ErrorCode::RemoteReadOnly, "REMOTE_READ_ONLY"),
            (ErrorCode::InvalidConnection, "INVALID_CONNECTION"),
        ] {
            assert_eq!(code.as_str(), expected);
            assert_eq!(
                serde_json::to_value(code).expect("code serializes"),
                expected,
                "serde form matches as_str"
            );
        }
    }

    #[test]
    fn details_carry_expected_and_observed() {
        let error = AppError::new(ErrorCode::HostKeyChanged, "指纹变更")
            .with_details(serde_json::json!({"expected": "SHA256:a", "observed": "SHA256:b"}));
        let value = serde_json::to_value(&error).expect("serializes");
        assert_eq!(value["details"]["expected"], "SHA256:a");
        assert_eq!(value["details"]["observed"], "SHA256:b");
    }

    #[test]
    fn ai_error_codes_are_screaming_snake_case() {
        for (code, expected) in [
            (ErrorCode::AiNotConfigured, "AI_NOT_CONFIGURED"),
            (ErrorCode::AiAuthFailed, "AI_AUTH_FAILED"),
            (ErrorCode::AiModelRejected, "AI_MODEL_REJECTED"),
            (ErrorCode::AiRequestFailed, "AI_REQUEST_FAILED"),
            (ErrorCode::AiCatalogFailed, "AI_CATALOG_FAILED"),
            (ErrorCode::InvalidAiConfig, "INVALID_AI_CONFIG"),
        ] {
            assert_eq!(code.as_str(), expected);
            assert_eq!(
                serde_json::to_value(code).expect("code serializes"),
                expected,
                "serde form matches as_str"
            );
        }
    }
}
