//! Workspace lifecycle commands and scan event streaming.

use super::persistence::store_for;
use crate::error::{AppError, ErrorCode};
use crate::persistence::{self, PersistenceStore, RegistryEntry};
use crate::remote::connection::ConnectionOptions;
use crate::remote::poll as remote_poll;
use crate::remote::scan as remote_scan;
use crate::remote::session::RemoteSession;
use crate::scan::{ScanBatch, ScanObserver, ScanOptions, ScanWarning, TreeEntry, run_scan};
use crate::security::path_guard::{canonicalize_workspace, display_path};
use crate::state::{ActiveScan, AppState, WorkspaceRoot, WorkspaceStatus, now_millis};
use crate::watch;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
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
    /// "local" 或 "remote";远程工作区只读。
    pub kind: String,
    /// "folder" 或 "singleFile";单文件会话不扫描且只展示一个文件。
    pub mode: String,
    /// 单文件会话的文件相对路径;文件夹工作区为 None。
    pub single_file: Option<String>,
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
/// 切换会话前取消进行中的扫描并清除编辑会话(打开工作区与单文件共用)。
pub(crate) fn reset_active_sessions(state: &AppState) {
    if let Some(previous_scan) = state.scan.lock().expect("scan lock poisoned").take() {
        previous_scan.cancel.store(true, Ordering::SeqCst);
    }
    *state
        .edit_session
        .lock()
        .expect("edit session lock poisoned") = None;
}

pub fn open_workspace_impl(
    state: &AppState,
    store: &PersistenceStore,
    path: String,
) -> Result<WorkspaceResponse, AppError> {
    let canonical = canonicalize_workspace(&path)?;
    let display = path.trim().to_string();
    let opened_at = now_millis();

    // 排除规则不再由前端传入:从当前工作区的数据容器解析项目级记录,
    // 无记录或损坏时退回内置预设(workspace-persistence 设计 D5)。只有
    // 新根校验通过后才写 state,扫描与监听共享这一份规则。
    let key = PersistenceStore::derive_key(&canonical);
    let exclude_patterns = persistence::resolve_scan_exclude(store, &key);

    // 校验通过、真正切换时再清理旧扫描与编辑会话;失败路径保持旧状态。
    reset_active_sessions(state);
    *state
        .scan_exclude
        .lock()
        .expect("scan exclude lock poisoned") = exclude_patterns;

    // 切换到本地工作区:关闭遗留的远程会话(连接生命周期跟随工作区)。
    if let Ok(mut remote) = state.remote_session.try_lock() {
        *remote = None;
    }

    *state.workspace.write().expect("workspace lock poisoned") = Some(WorkspaceRoot::Local {
        root_path: canonical.clone(),
        display_path: display.clone(),
        opened_at,
        status: WorkspaceStatus::Idle,
        single_file: None,
    });

    // 打开成功即登记最近工作区(设计 D2);登记失败降级忽略,不阻塞打开。
    let _ = store.register(key, display.clone(), opened_at);

    Ok(WorkspaceResponse {
        root_path: display_path(&canonical),
        display_path: display,
        opened_at,
        status: WorkspaceStatus::Idle,
        kind: "local".into(),
        mode: "folder".into(),
        single_file: None,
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
pub async fn open_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<WorkspaceResponse, AppError> {
    let result = open_workspace_impl(state.inner(), store_for(&app), path);
    // 打开成功即重建监听会话。命令返回之前监听已注册,先于前端随后发起的
    // 扫描(设计 D6);打开失败时旧工作区与旧监听保持不变。
    if result.is_ok() {
        resync_watch_session(&app, state.inner());
        // 切换即断开旧远程会话:轮询已停,扫描/读取不再长期持有会话锁。
        *state.remote_session.lock().await = None;
    }
    result
}

/// 停旧监听、按当前工作区与排除规则启新监听(设计 D6/D9)。
pub(crate) fn resync_watch_session(app: &AppHandle, state: &AppState) {
    if let Some(previous) = state.watch.lock().expect("watch lock poisoned").take() {
        previous.stop();
    }
    if let Some(previous) = state
        .remote_watch
        .lock()
        .expect("remote watch lock poisoned")
        .take()
    {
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
    // 单文件会话没有目录树,不启动文件监听(旧监听已在上方停止)。
    if workspace.single_file_path().is_some() {
        return;
    }
    // 远程工作区使用轮询监听(任务 6),本地工作区沿用 notify 事件驱动。
    let Some(root_path) = workspace.local_root().map(Path::to_path_buf) else {
        return;
    };
    let exclude = state
        .scan_exclude
        .lock()
        .expect("scan exclude lock poisoned")
        .clone();
    *state.watch.lock().expect("watch lock poisoned") = Some(watch::start_session(
        app.clone(),
        root_path,
        workspace.opened_at(),
        exclude,
    ));
}

/// 启动远程轮询(任务 6):先建立基线(与随后首次扫描同一起点),再进入
/// 周期循环;基线失败不阻塞打开,由首个成功周期补建并让前端刷新。
async fn start_remote_watch(app: &AppHandle, state: &AppState) {
    let Some((root, opened_at)) = ({
        let workspace = state.workspace.read().expect("workspace lock poisoned");
        workspace.as_ref().and_then(|workspace| {
            workspace
                .remote_ref()
                .map(|(_, path)| (path.to_string(), workspace.opened_at()))
        })
    }) else {
        return;
    };
    let exclude = state
        .scan_exclude
        .lock()
        .expect("scan exclude lock poisoned")
        .clone();
    let watch = remote_poll::start_session(app.clone(), root, opened_at, exclude).await;
    *state
        .remote_watch
        .lock()
        .expect("remote watch lock poisoned") = Some(watch);
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RemoteOpenStagePayload<'a> {
    connection_id: &'a str,
    stage: &'a str,
}

fn emit_remote_stage(app: Option<&AppHandle>, connection_id: &str, stage: &str) {
    if let Some(app) = app {
        let _ = app.emit(
            "remote://open-stage",
            RemoteOpenStagePayload {
                connection_id,
                stage,
            },
        );
    }
}

fn remote_display(user: &str, host: &str, port: u16, remote_path: &str) -> String {
    if port == 22 {
        format!("{user}@{host}  {remote_path}")
    } else {
        format!("{user}@{host}:{port}  {remote_path}")
    }
}

/// 打开远程工作区:连接 → 验证远程目录 → 成功后清理旧状态并登记。
/// 任一验证失败都不得改变当前工作区或最近记录(远程工作区规格)。
pub async fn open_remote_workspace_impl(
    state: &AppState,
    store: &PersistenceStore,
    connection_id: String,
    remote_path: String,
    emit_app: Option<&AppHandle>,
) -> Result<WorkspaceResponse, AppError> {
    let entry = store
        .connection(&connection_id)
        .ok_or_else(|| AppError::not_found("连接不存在"))?;
    let remote_path = crate::remote::path::normalize_remote_path(&remote_path)?;

    emit_remote_stage(emit_app, &connection_id, "connecting");
    let options = ConnectionOptions {
        host: entry.host.clone(),
        port: entry.port,
        user: entry.user.clone(),
        auth: entry.auth,
        key_path: entry.key_path.clone(),
        secret: state.credentials.load(&connection_id),
        expected_fingerprint: entry.host_key_fingerprint.clone(),
    };
    let session = RemoteSession::open(options).await?;

    emit_remote_stage(emit_app, &connection_id, "verifying");
    let attributes = session
        .sftp()?
        .symlink_metadata(&remote_path)
        .await
        .map_err(|error| {
            AppError::new(
                ErrorCode::NotADirectory,
                format!("远程路径不存在或不是文件夹：{error}"),
            )
        })?;
    if attributes.is_symlink() {
        return Err(AppError::new(ErrorCode::NotAFile, "拒绝访问符号链接"));
    }
    if !attributes.is_dir() {
        return Err(AppError::new(
            ErrorCode::NotADirectory,
            "远程路径不是文件夹",
        ));
    }

    // 验证通过后才改变状态:旧扫描/编辑会话按打开语义清理。
    if let Some(previous_scan) = state.scan.lock().expect("scan lock poisoned").take() {
        previous_scan.cancel.store(true, Ordering::SeqCst);
    }
    // 新会话接管前停掉旧工作区的轮询,避免其以旧根路径继续对账。
    if let Some(previous_watch) = state
        .remote_watch
        .lock()
        .expect("remote watch lock poisoned")
        .take()
    {
        previous_watch.stop();
    }
    *state
        .edit_session
        .lock()
        .expect("edit session lock poisoned") = None;

    let key = PersistenceStore::derive_remote_key(&connection_id, &remote_path);
    let exclude = persistence::resolve_scan_exclude(store, &key);
    *state
        .scan_exclude
        .lock()
        .expect("scan exclude lock poisoned") = exclude;

    let display = remote_display(&entry.user, &entry.host, entry.port, &remote_path);
    let opened_at = now_millis();
    {
        let mut guard = state.remote_session.lock().await;
        *guard = Some(session);
    }
    *state.workspace.write().expect("workspace lock poisoned") = Some(WorkspaceRoot::Remote {
        connection_id: connection_id.clone(),
        remote_path: remote_path.clone(),
        display_path: display.clone(),
        opened_at,
        status: WorkspaceStatus::Idle,
    });

    // 打开成功即登记(去重置顶);登记失败降级忽略,不阻塞打开。
    let _ = store.register_entry(RegistryEntry {
        key,
        display_path: display.clone(),
        last_opened_at: opened_at,
        connection_id: Some(connection_id.clone()),
        remote_path: Some(remote_path.clone()),
        unavailable: false,
    });

    emit_remote_stage(emit_app, &connection_id, "opened");
    Ok(WorkspaceResponse {
        root_path: remote_path,
        display_path: display,
        opened_at,
        status: WorkspaceStatus::Idle,
        kind: "remote".into(),
        mode: "folder".into(),
        single_file: None,
    })
}

#[tauri::command]
pub async fn open_remote_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
    connection_id: String,
    remote_path: String,
) -> Result<WorkspaceResponse, AppError> {
    let result = open_remote_workspace_impl(
        state.inner(),
        store_for(&app),
        connection_id,
        remote_path,
        Some(&app),
    )
    .await;
    if result.is_ok() {
        resync_watch_session(&app, state.inner());
        start_remote_watch(&app, state.inner()).await;
    }
    result
}

/// 远程工作区扫描:在 tokio 任务中流式产出与本地相同的 scan:// 事件。
pub async fn scan_remote_workspace_impl(
    app: &AppHandle,
    state: &AppState,
) -> Result<ScanStartedResponse, AppError> {
    let remote_root = {
        let workspace = state.workspace.read().expect("workspace lock poisoned");
        let workspace = workspace
            .as_ref()
            .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))?;
        workspace
            .remote_ref()
            .map(|(_, root)| root.to_string())
            .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "当前不是远程工作区"))?
    };

    let scan_id = uuid::Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut guard = state.scan.lock().expect("scan lock poisoned");
        if let Some(previous) = guard.take() {
            previous.cancel.store(true, Ordering::SeqCst);
        }
        *guard = Some(ActiveScan {
            scan_id: scan_id.clone(),
            root_path: PathBuf::from(&remote_root),
            cancel: cancel.clone(),
        });
    }
    state.set_workspace_status(WorkspaceStatus::Scanning);

    let options = ScanOptions {
        exclude: state
            .scan_exclude
            .lock()
            .expect("scan exclude lock poisoned")
            .clone(),
    };

    let app_handle = app.clone();
    let task_scan_id = scan_id.clone();
    tokio::spawn(async move {
        let started_at = now_millis();
        let _ = app_handle.emit(
            "scan://started",
            ScanStartedPayload {
                scan_id: task_scan_id.clone(),
                root_path: remote_root.clone(),
                started_at,
            },
        );

        let state = app_handle.state::<AppState>();
        let mut observer = EventScanObserver {
            app: app_handle.clone(),
            scan_id: task_scan_id.clone(),
        };

        // 共享句柄:扫描期间不占用会话锁,轮询/读取不被阻塞。
        let sftp = {
            let guard = state.remote_session.lock().await;
            guard.as_ref().and_then(|session| session.sftp().ok())
        };
        let Some(sftp) = sftp else {
            finish_scan_state(&app_handle, &task_scan_id, WorkspaceStatus::Error);
            let _ = app_handle.emit(
                "scan://failed",
                ScanFailedPayload {
                    scan_id: task_scan_id,
                    error: AppError::new(ErrorCode::ConnectionFailed, "远程连接已断开"),
                },
            );
            return;
        };
        let outcome =
            remote_scan::run_remote_scan(&sftp, &remote_root, &cancel, &mut observer, &options)
                .await;

        let elapsed_ms = now_millis().saturating_sub(started_at);
        if let Some(error) = outcome.failure {
            finish_scan_state(&app_handle, &task_scan_id, WorkspaceStatus::Error);
            let _ = app_handle.emit(
                "scan://failed",
                ScanFailedPayload {
                    scan_id: task_scan_id,
                    error,
                },
            );
            return;
        }

        let status = if outcome.cancelled {
            WorkspaceStatus::Idle
        } else {
            WorkspaceStatus::Ready
        };
        finish_scan_state(&app_handle, &task_scan_id, status);
        if outcome.cancelled {
            let _ = app_handle.emit(
                "scan://cancelled",
                ScanCancelledPayload {
                    scan_id: task_scan_id,
                    files_found: outcome.files_found,
                    elapsed_ms,
                },
            );
        } else {
            let _ = app_handle.emit(
                "scan://finished",
                ScanFinishedPayload {
                    scan_id: task_scan_id,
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

#[tauri::command]
pub async fn scan_workspace(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<ScanStartedResponse, AppError> {
    let is_remote = state
        .workspace
        .read()
        .expect("workspace lock poisoned")
        .as_ref()
        .is_some_and(|workspace| workspace.remote_ref().is_some());
    if is_remote {
        scan_remote_workspace_impl(&app, state.inner()).await
    } else {
        scan_workspace_impl(&app, state.inner())
    }
}

#[tauri::command]
pub fn cancel_scan(state: State<'_, AppState>, scan_id: String) -> Result<(), AppError> {
    cancel_scan_impl(state.inner(), scan_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::encoding::Eol;
    use crate::security::edit_session::EditSession;

    fn workspace_snapshot(state: &AppState) -> Option<(String, u64, PathBuf)> {
        state
            .workspace
            .read()
            .expect("workspace lock poisoned")
            .as_ref()
            .map(|workspace| {
                (
                    workspace.display_path().to_string(),
                    workspace.opened_at(),
                    workspace
                        .local_root()
                        .map(Path::to_path_buf)
                        .unwrap_or_default(),
                )
            })
    }

    #[test]
    fn rejected_workspace_open_preserves_scan_and_edit_session() {
        let store_dir = tempfile::tempdir().expect("store dir");
        let store = PersistenceStore::at(store_dir.path().to_path_buf());
        let workspace_dir = tempfile::tempdir().expect("workspace dir");
        let file = workspace_dir.path().join("a.md");
        fs::write(&file, "# a").expect("write document");
        let state = AppState::default();
        open_workspace_impl(
            &state,
            &store,
            workspace_dir.path().to_string_lossy().to_string(),
        )
        .expect("open workspace");
        let before = workspace_snapshot(&state);
        let cancel = Arc::new(AtomicBool::new(false));
        *state.scan.lock().expect("scan lock") = Some(ActiveScan {
            scan_id: "scan-1".into(),
            root_path: workspace_dir.path().to_path_buf(),
            cancel: cancel.clone(),
        });
        *state.edit_session.lock().expect("edit session lock") = Some(EditSession {
            session_id: "s1".into(),
            document_path: file.clone(),
            base_hash: "hash".into(),
            eol: Eol::Lf,
            had_bom: false,
            created_at: 1,
        });

        let missing = workspace_dir.path().join("missing-subdir");
        let error = open_workspace_impl(&state, &store, missing.to_string_lossy().to_string())
            .expect_err("missing path rejected");
        assert_eq!(error.code, ErrorCode::NotADirectory);
        assert!(!cancel.load(Ordering::SeqCst));
        assert_eq!(
            state
                .scan
                .lock()
                .expect("scan lock")
                .as_ref()
                .map(|scan| scan.scan_id.as_str()),
            Some("scan-1")
        );
        assert_eq!(
            state
                .edit_session
                .lock()
                .expect("edit session lock")
                .as_ref()
                .map(|session| session.session_id.as_str()),
            Some("s1")
        );
        assert_eq!(workspace_snapshot(&state), before);

        let error = open_workspace_impl(&state, &store, file.to_string_lossy().to_string())
            .expect_err("file rejected as workspace");
        assert_eq!(error.code, ErrorCode::NotADirectory);
        assert!(!cancel.load(Ordering::SeqCst));
        assert!(
            state
                .edit_session
                .lock()
                .expect("edit session lock")
                .is_some()
        );
        assert_eq!(workspace_snapshot(&state), before);
    }
}
