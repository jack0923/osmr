//! 自动更新(change auto-update;design D1/D2)。
//!
//! 通道与端点由构建期环境变量固定,debug 构建完全不参与更新。检查、后台下载、
//! 签名校验与安装全部在 Rust 侧完成;前端只能经 `update_*` 命令与
//! `update://state` 事件观察状态并确认安装。

pub mod channel;
pub mod gate;
pub mod service;

use tauri::{AppHandle, Manager, Runtime};

pub use channel::{Channel, UpdateConfig};
pub use service::{
    AUTO_CHECK_DELAY, UpdateCheckOutcome, UpdatePhase, UpdateService, UpdateSnapshot,
};

/// 更新状态快照事件:payload 为 [`UpdateSnapshot`]。
pub const UPDATE_STATE_EVENT: &str = "update://state";

/// 启动后延迟发起一次自动检查(design D5):受 24h 门控且失败完全静默。
pub fn spawn_startup_check<R: Runtime>(app: &AppHandle<R>) {
    if !app.state::<UpdateService<R>>().enabled() {
        return;
    }
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(AUTO_CHECK_DELAY).await;
        handle
            .state::<UpdateService<R>>()
            .run_automatic_check()
            .await;
    });
}
