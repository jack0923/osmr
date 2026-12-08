//! 更新命令(change auto-update):状态快照、手动检查与安装重启。
//!
//! 检查、下载与安装全部在 Rust 侧完成;capability 不授予 updater 插件的
//! JS 权限,前端只能经这三个命令与 `update://state` 事件接触更新功能。

use crate::error::AppError;
use crate::update::{UpdateCheckOutcome, UpdateService, UpdateSnapshot};
use tauri::State;

#[tauri::command]
pub fn update_status(service: State<'_, UpdateService>) -> UpdateSnapshot {
    service.snapshot()
}

/// 手动检查:不受 24h 门控;发现新版本即后台下载并验签,完成后返回 ready。
#[tauri::command]
pub async fn update_check(
    service: State<'_, UpdateService>,
) -> Result<UpdateCheckOutcome, AppError> {
    service.check_now().await
}

/// 用户确认后安装并重启;未保存编辑的确认由前端在调用前完成。
#[tauri::command]
pub fn update_install(service: State<'_, UpdateService>) -> Result<(), AppError> {
    service.install()
}
