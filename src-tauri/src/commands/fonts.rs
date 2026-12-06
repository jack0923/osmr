//! Tauri command exposing the installed font list.
//!
//! The command takes no arguments and returns only family names and capability
//! flags. Font discovery runs on a blocking worker and is cached for the
//! session, so the settings panel opens without waiting for the scan.

use crate::error::{AppError, ErrorCode};
use crate::fonts::{SystemFontFamily, collect_system_fonts};
use crate::state::AppState;
use tauri::State;

#[tauri::command]
pub async fn list_system_fonts(
    state: State<'_, AppState>,
) -> Result<Vec<SystemFontFamily>, AppError> {
    let cache = state.font_cache.clone();

    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<SystemFontFamily>, AppError> {
        if let Some(cached) = cache
            .lock()
            .map_err(|_| {
                AppError::new(
                    ErrorCode::FontEnumerationFailed,
                    "字体列表缓存不可用，请重试。",
                )
            })?
            .clone()
        {
            return Ok(cached);
        }

        let fonts = collect_system_fonts()
            .map_err(|message| AppError::new(ErrorCode::FontEnumerationFailed, message))?;

        *cache.lock().map_err(|_| {
            AppError::new(
                ErrorCode::FontEnumerationFailed,
                "字体列表缓存不可用，请重试。",
            )
        })? = Some(fonts.clone());

        Ok(fonts)
    })
    .await
    .map_err(|error| {
        AppError::new(
            ErrorCode::FontEnumerationFailed,
            format!("字体枚举任务失败：{error}"),
        )
    })?
}
