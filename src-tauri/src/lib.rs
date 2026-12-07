//! OpenSpecMarkdownReader application entry point.
//!
//! File-system, rendering and security logic lives entirely in this crate;
//! the frontend only talks to the registered commands below.

pub mod commands;
pub mod encoding;
pub mod error;
pub mod fonts;
pub mod markdown;
pub mod persistence;
pub mod scan;
pub mod security;
pub mod state;
pub mod watch;

use std::time::Duration;

use state::AppState;
use tauri::WindowEvent;

/// How long the frontend has to acknowledge a close request before the
/// watchdog assumes the webview is gone and closes the window itself.
const CLOSE_ACK_TIMEOUT: Duration = Duration::from_secs(5);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::workspace::open_workspace,
            commands::workspace::scan_workspace,
            commands::workspace::cancel_scan,
            commands::persistence::workspace_registry,
            commands::persistence::workspace_registry_remove,
            commands::persistence::workspace_data_get,
            commands::persistence::workspace_data_set,
            commands::document::read_document,
            commands::document::begin_edit,
            commands::document::save_document,
            commands::document::end_edit,
            commands::render::render_markdown,
            commands::image::read_image,
            commands::fonts::list_system_fonts,
            commands::window::acknowledge_close_request,
        ])
        .on_window_event(|window, event| {
            if !matches!(event, WindowEvent::CloseRequested { .. }) {
                return;
            }
            // The frontend intercepts close requests to guard unsaved edits,
            // and Tauri prevents the native close while it does. Arm a
            // watchdog so a dead or hung webview cannot make the window
            // unclosable: the frontend acknowledges immediately, and only a
            // silent webview loses the race.
            let token = commands::window::CLOSE_WATCHDOG.arm();
            let window = window.clone();
            std::thread::spawn(move || {
                std::thread::sleep(CLOSE_ACK_TIMEOUT);
                if commands::window::CLOSE_WATCHDOG.is_pending(token) {
                    let _ = window.destroy();
                }
            });
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
