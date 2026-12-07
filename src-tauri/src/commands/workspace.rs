//! Workspace lifecycle commands and scan event streaming.

use super::persistence::store_for;
use crate::error::{AppError, ErrorCode};
use crate::persistence::{self, PersistenceStore};
use crate::scan::{ScanBatch, ScanObserver, ScanOptions, ScanWarning, TreeEntry, run_scan};
use crate::security::path_guard::{canonicalize_workspace, display_path};
use crate::state::{ActiveScan, AppState, WorkspaceRoot, WorkspaceStatus, now_millis};
use crate::watch;
use serde::Serialize;
use std::fs;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceResponse {
    pub root_path: String,
    pub display_path: String,
    pub opened_at: u64,
    pub status: WorkspaceStatus,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanStartedResponse {
    pub scan_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanStartedPayload {
    scan_id: String,
    root_path: String,
    started_at: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanBatchPayload {
    scan_id: String,
    entries: Vec<TreeEntry>,
    directories_scanned: u64,
    files_found: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanWarningPayload {
    scan_id: String,
    path: String,
    reason: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanFinishedPayload {
    scan_id: String,
    directories_scanned: u64,
    files_found: u64,
    warning_count: usize,
    elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanCancelledPayload {
    scan_id: String,
    files_found: u64,
    elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScanFailedPayload {
    scan_id: String,
    error: AppError,
}

struct EventScanObserver {
    app: AppHandle,
    scan_id: String,
}

impl ScanObserver for EventScanObserver {
    fn on_batch(&mut self, batch: ScanBatch) {
        let _ = self.app.emit(
            "scan://batch",
            ScanBatchPayload {
                scan_id: self.scan_id.clone(),
                entries: batch.entries,
                directories_scanned: batch.directories_scanned,
                files_found: batch.files_found,
            },
        );
    }

    fn on_warning(&mut self, warning: ScanWarning) {
        let _ = self.app.emit(
            "scan://warning",
            ScanWarningPayload {
                scan_id: self.scan_id.clone(),
                path: warning.path,
                reason: warning.reason,
            },
        );
    }
}

/// Authorize a new workspace root, cancelling any scan and edit session that
/// belonged to the previous workspace.
pub fn open_workspace_impl(
    state: &AppState,
    store: &PersistenceStore,
    path: String,
) -> Result<WorkspaceResponse, AppError> {
    if let Some(previous_scan) = state.scan.lock().expect("scan lock poisoned").take() {
        previous_scan.cancel.store(true, Ordering::SeqCst);
    }
    *state
        .edit_session
        .lock()
        .expect("edit session lock poisoned") = None;

    let canonical = canonicalize_workspace(&path)?;
    let display = path.trim().to_string();
    let opened_at = now_millis();

    // 排除规则不再由前端传入:从当前工作区的数据容器解析项目级记录,
    // 无记录或损坏时退回内置预设(workspace-persistence 设计 D5)。只有
    // 新根校验通过后才写 state,扫描与监听共享这一份规则。
    let key = PersistenceStore::derive_key(&canonical);
    let exclude_patterns = persistence::resolve_scan_exclude(store, &key);
    *state
        .scan_exclude
        .lock()
        .expect("scan exclude lock poisoned") = exclude_patterns;

    *state.workspace.write().expect("workspace lock poisoned") = Some(WorkspaceRoot {
        root_path: canonical.clone(),
        display_path: display.clone(),
        opened_at,
        status: WorkspaceStatus::Idle,
    });

    // 打开成功即登记最近工作区(设计 D2);登记失败降级忽略,不阻塞打开。
    let _ = store.register(key, display.clone(), opened_at);

    Ok(WorkspaceResponse {
        root_path: display_path(&canonical),
        display_path: display,
        opened_at,
        status: WorkspaceStatus::Idle,
    })
}

/// Start a recursive scan of the current workspace and stream events.
pub fn scan_workspace_impl(
    app: &AppHandle,
    state: &AppState,
) -> Result<ScanStartedResponse, AppError> {
    let root = state
        .current_root()
        .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))?;

    let scan_id = uuid::Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));

    {
        let mut guard = state.scan.lock().expect("scan lock poisoned");
        if let Some(previous) = guard.take() {
            previous.cancel.store(true, Ordering::SeqCst);
        }
        *guard = Some(ActiveScan {
            scan_id: scan_id.clone(),
            root_path: root.clone(),
            cancel: cancel.clone(),
        });
    }
    state.set_workspace_status(WorkspaceStatus::Scanning);

    // Snapshot the per-workspace exclude rules before moving into the thread.
    let options = ScanOptions {
        exclude: state
            .scan_exclude
            .lock()
            .expect("scan exclude lock poisoned")
            .clone(),
    };

    let app_handle = app.clone();
    let thread_scan_id = scan_id.clone();
    std::thread::spawn(move || {
        let root_path = root;
        let root_display = display_path(&root_path);
        let started_at = now_millis();
        let _ = app_handle.emit(
            "scan://started",
            ScanStartedPayload {
                scan_id: thread_scan_id.clone(),
                root_path: root_display,
                started_at,
            },
        );

        let accessible = fs::metadata(&root_path)
            .map(|metadata| metadata.is_dir())
            .unwrap_or(false);
        if !accessible {
            finish_scan_state(&app_handle, &thread_scan_id, WorkspaceStatus::Error);
            let _ = app_handle.emit(
                "scan://failed",
                ScanFailedPayload {
                    scan_id: thread_scan_id,
                    error: AppError::new(ErrorCode::IoError, "工作区根目录不可访问"),
                },
            );
            return;
        }

        let mut observer = EventScanObserver {
            app: app_handle.clone(),
            scan_id: thread_scan_id.clone(),
        };
        let outcome = run_scan(&root_path, &cancel, &mut observer, &options);
        let elapsed_ms = now_millis().saturating_sub(started_at);

        let status = if outcome.cancelled {
            WorkspaceStatus::Idle
        } else {
            WorkspaceStatus::Ready
        };
        finish_scan_state(&app_handle, &thread_scan_id, status);

        if outcome.cancelled {
            let _ = app_handle.emit(
                "scan://cancelled",
                ScanCancelledPayload {
                    scan_id: thread_scan_id,
                    files_found: outcome.files_found,
                    elapsed_ms,
                },
            );
        } else {
            let _ = app_handle.emit(
                "scan://finished",
                ScanFinishedPayload {
                    scan_id: thread_scan_id,
                    directories_scanned: outcome.directories_scanned,
                    files_found: outcome.files_found,
                    warning_count: outcome.warnings.len(),
                    elapsed_ms,
                },
            );
        }
    });

    Ok(ScanStartedResponse { scan_id })
}

fn finish_scan_state(app: &AppHandle, scan_id: &str, status: WorkspaceStatus) {
    let state = app.state::<AppState>();
    let still_current = {
        let mut guard = state.scan.lock().expect("scan lock poisoned");
        if guard
            .as_ref()
            .map(|scan| scan.scan_id == scan_id)
            .unwrap_or(false)
        {
            *guard = None;
            true
        } else {
            false
        }
    };
    if still_current {
        state.set_workspace_status(status);
    }
}

/// Request cancellation of a scan. Unknown ids are an idempotent success.
pub fn cancel_scan_impl(state: &AppState, scan_id: String) -> Result<(), AppError> {
    let guard = state.scan.lock().expect("scan lock poisoned");
    if let Some(scan) = guard.as_ref()
        && scan.scan_id == scan_id
    {
        scan.cancel.store(true, Ordering::SeqCst);
    }
    Ok(())
}

#[tauri::command]
pub fn open_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<WorkspaceResponse, AppError> {
    let result = open_workspace_impl(state.inner(), store_for(&app), path);
    // 打开成功即重建监听会话。命令返回之前监听已注册,先于前端随后发起的
    // 扫描(设计 D6);打开失败时旧工作区与旧监听保持不变。
    if result.is_ok() {
        resync_watch_session(&app, state.inner());
    }
    result
}

/// 停旧监听、按当前工作区与排除规则启新监听(设计 D6/D9)。
fn resync_watch_session(app: &AppHandle, state: &AppState) {
    if let Some(previous) = state.watch.lock().expect("watch lock poisoned").take() {
        previous.stop();
    }
    let workspace = state
        .workspace
        .read()
        .expect("workspace lock poisoned")
        .clone();
    let Some(workspace) = workspace else {
        return;
    };
    let exclude = state
        .scan_exclude
        .lock()
        .expect("scan exclude lock poisoned")
        .clone();
    *state.watch.lock().expect("watch lock poisoned") = Some(watch::start_session(
        app.clone(),
        workspace.root_path,
        workspace.opened_at,
        exclude,
    ));
}

#[tauri::command]
pub fn scan_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ScanStartedResponse, AppError> {
    scan_workspace_impl(&app, state.inner())
}

#[tauri::command]
pub fn cancel_scan(state: State<'_, AppState>, scan_id: String) -> Result<(), AppError> {
    cancel_scan_impl(state.inner(), scan_id)
}
