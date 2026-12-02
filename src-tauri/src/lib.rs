//! MDReader application entry point.
//!
//! File-system, rendering and security logic lives entirely in this crate;
//! the frontend only talks to the nine registered commands below.

pub mod commands;
pub mod encoding;
pub mod error;
pub mod markdown;
pub mod scan;
pub mod security;
pub mod state;

use state::AppState;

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
            commands::document::read_document,
            commands::document::begin_edit,
            commands::document::save_document,
            commands::document::end_edit,
            commands::render::render_markdown,
            commands::image::read_image,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
