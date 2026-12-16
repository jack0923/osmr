//! OpenSpecMarkdownReader application entry point.
//!
//! File-system, rendering and security logic lives entirely in this crate;
//! the frontend only talks to the registered commands below.

pub mod ai;
pub mod commands;
pub mod encoding;
pub mod error;
pub mod fonts;
pub mod markdown;
pub mod open_request;
pub mod persistence;
pub mod remote;
pub mod scan;
pub mod security;
pub mod state;
pub mod translation;
pub mod update;
pub mod watch;

use std::sync::atomic::Ordering;
use std::time::Duration;

use state::AppState;
#[cfg(not(debug_assertions))]
use tauri::Emitter;
use tauri::{Manager, WindowEvent};

/// How long the frontend has to acknowledge a close request before the
/// watchdog assumes the webview is gone and closes the window itself.
const CLOSE_ACK_TIMEOUT: Duration = Duration::from_secs(5);

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // 单实例只在发布版启用:Windows 互斥名按应用标识派生,dev 与已安装的
    // release 会互相抢占并转交参数,破坏两者并存的开发约定。插件必须最先注册。
    #[cfg(not(debug_assertions))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
        let paths = open_request::paths_from_args(argv);
        if paths.is_empty() {
            return;
        }
        app.state::<AppState>().push_open_paths(paths);
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        let _ = app.emit("open-request://pending", ());
    }));

    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        // Rust-side updater: the plugin's JS commands are never permitted in
        // capabilities/default.json; updates go through the update commands.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            commands::open::take_open_requests,
            commands::open::open_file,
            commands::open::resolve_open_path,
            commands::workspace::open_workspace,
            commands::workspace::scan_workspace,
            commands::workspace::cancel_scan,
            commands::persistence::workspace_registry,
            commands::persistence::workspace_registry_remove,
            commands::persistence::workspace_registry_mark_unavailable,
            commands::persistence::workspace_data_get,
            commands::persistence::workspace_data_set,
            commands::remote::connections_list,
            commands::remote::connection_create,
            commands::remote::connection_update,
            commands::remote::connection_delete,
            commands::remote::connection_set_credential,
            commands::remote::connection_probe,
            commands::remote::connection_probe_input,
            commands::remote::connection_trust_host,
            commands::workspace::open_remote_workspace,
            commands::ai_dynamic::ai_catalog,
            commands::ai_dynamic::ai_catalog_refresh,
            commands::ai_dynamic::ai_config_get,
            commands::ai_dynamic::ai_config_set,
            commands::ai_dynamic::ai_key_set,
            commands::ai_dynamic::ai_key_clear,
            commands::ai_dynamic::ai_endpoint_get,
            commands::ai_dynamic::ai_endpoint_confirm,
            commands::ai_dynamic::ai_model_test,
            commands::ai_chat::ai_chat_ask,
            commands::document::read_document,
            commands::document::begin_edit,
            commands::document::save_document,
            commands::document::end_edit,
            commands::render::render_markdown,
            commands::render::render_markdown_inline,
            commands::image::read_image,
            commands::translation::translation_lookup,
            commands::translation::translation_translate,
            commands::fonts::list_system_fonts,
            commands::window::acknowledge_close_request,
            commands::update::update_status,
            commands::update::update_check,
            commands::update::update_install,
        ])
        .setup(|app| {
            // 启动参数(文件关联/拖到图标)先入队,前端挂载后决定恢复还是打开。
            let startup_paths = open_request::startup_paths();
            if !startup_paths.is_empty() {
                app.state::<AppState>().push_open_paths(startup_paths);
            }
            // 更新模块:release 构建按构建期通道启用;debug 构建不初始化任何检查。
            let gate_path = commands::persistence::store_for(app.handle())
                .root()
                .join(update::gate::STATE_FILE_NAME);
            app.manage(update::UpdateService::new(app.handle().clone(), gate_path));
            update::spawn_startup_check(app.handle());
            Ok(())
        })
        .on_window_event(|window, event| {
            // 远程轮询按窗口焦点降频(workspace-watching 规格:聚焦 ≤5s、
            // 失焦 ≤30s)。取反存储,未收到任何焦点事件时按聚焦处理。
            if let WindowEvent::Focused(focused) = event {
                let state = window.state::<AppState>();
                state.window_blurred.store(!focused, Ordering::Relaxed);
                return;
            }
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
