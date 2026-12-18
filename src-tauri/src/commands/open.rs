//! 打开请求命令:待处理路径队列、路径归属判定与单文件会话。

use super::persistence::store_for;
use super::workspace::{WorkspaceResponse, reset_active_sessions, resync_watch_session};
use crate::error::AppError;
use crate::persistence::PersistenceStore;
use crate::scan::{TreeEntry, TreeEntryKind};
use crate::security::path_guard::{
    canonicalize_content_file, display_path, is_within, relative_slash, validate_absolute_path,
};
use crate::state::{AppState, WorkspaceRoot, WorkspaceStatus, now_millis};
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};

/// 取走启动参数与第二实例转交的待处理打开路径(前端挂载与收到事件时调用)。
#[tauri::command]
pub fn take_open_requests(state: State<'_, AppState>) -> Vec<String> {
    state.take_open_paths()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenFileResponse {
    pub workspace: WorkspaceResponse,
    /// 单文件会话唯一目录树条目(id/parent 与其他扫描条目同一形状)。
    pub file: TreeEntry,
}

/// 打开单文件会话:以文件所在目录为授权根,不扫描、不登记最近工作区。
pub fn open_file_impl(state: &AppState, path: String) -> Result<OpenFileResponse, AppError> {
    let canonical = canonicalize_content_file(&path)?;
    let parent = canonical
        .parent()
        .ok_or_else(|| AppError::invalid_path("文件没有父目录"))?
        .to_path_buf();
    let name = canonical
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| AppError::invalid_path("文件名不是有效的 Unicode"))?
        .to_string();

    // 校验通过、真正切换时再清理旧扫描与编辑会话;失败路径保持旧状态。
    reset_active_sessions(state);
    let display = display_path(&parent);
    let opened_at = now_millis();

    // 切换到本地单文件会话:关闭遗留的远程会话(连接生命周期跟随工作区)。
    if let Ok(mut remote) = state.remote_session.try_lock() {
        *remote = None;
    }

    *state.workspace.write().expect("workspace lock poisoned") = Some(WorkspaceRoot::Local {
        root_path: parent.clone(),
        display_path: display.clone(),
        opened_at,
        status: WorkspaceStatus::Ready,
        single_file: Some(name.clone()),
    });

    Ok(OpenFileResponse {
        workspace: WorkspaceResponse {
            root_path: display_path(&parent),
            display_path: display,
            opened_at,
            status: WorkspaceStatus::Ready,
            kind: "local".into(),
            mode: "singleFile".into(),
            single_file: Some(name.clone()),
        },
        file: TreeEntry {
            id: name.clone(),
            parent_id: None,
            kind: TreeEntryKind::File,
            name: name.clone(),
            relative_path: name,
        },
    })
}

#[tauri::command]
pub async fn open_file(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<OpenFileResponse, AppError> {
    let result = open_file_impl(state.inner(), path);
    if result.is_ok() {
        // 停旧监听;单文件会话不启新监听(重同步内部按模式短路)。
        resync_watch_session(&app, state.inner());
        // 切换即断开旧远程会话,与打开本地工作区一致。
        *state.remote_session.lock().await = None;
    }
    result
}

/// 打开请求的归属判定结果。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum OpenPathResolution {
    /// 请求的是一个文件夹:按普通工作区打开。
    #[serde(rename_all = "camelCase")]
    Directory { path: String },
    /// 文件位于当前或已知工作区内。
    #[serde(rename_all = "camelCase")]
    WorkspaceFile {
        root_path: String,
        display_path: String,
        relative_path: String,
        /// 该根是否为当前工作区(前端据此原地打开而不重扫)。
        current: bool,
    },
    /// 文件不属于任何已知工作区:进入单文件会话。
    #[serde(rename_all = "camelCase")]
    StandaloneFile { path: String },
}

struct Candidate {
    root: PathBuf,
    display: String,
    current: bool,
}

/// 已知工作区候选:当前文件夹工作区优先,其次为最近记录中仍存在的本地根。
/// 单文件会话的父目录不是已知工作区;失效条目从不参与判定。
fn workspace_candidates(state: &AppState, store: &PersistenceStore) -> Vec<Candidate> {
    let mut candidates: Vec<Candidate> = Vec::new();

    let current = state
        .workspace
        .read()
        .expect("workspace lock poisoned")
        .clone();
    if let Some(workspace) = current.as_ref()
        && workspace.single_file_path().is_none()
        && let Some(root) = workspace.local_root()
    {
        candidates.push(Candidate {
            root: root.to_path_buf(),
            display: workspace.display_path().to_string(),
            current: true,
        });
    }

    for entry in store.read_registry() {
        if entry.connection_id.is_some() {
            continue;
        }
        let Ok(root) = fs::canonicalize(&entry.display_path) else {
            continue;
        };
        if !fs::metadata(&root)
            .map(|meta| meta.is_dir())
            .unwrap_or(false)
        {
            continue;
        }
        if candidates.iter().any(|existing| existing.root == root) {
            continue;
        }
        candidates.push(Candidate {
            root,
            display: entry.display_path,
            current: false,
        });
    }

    candidates
}

fn path_depth(path: &Path) -> usize {
    path.components().count()
}

/// 判定一个绝对路径应如何打开:文件夹、工作区内文件或独立文件。
pub fn resolve_open_path_impl(
    state: &AppState,
    store: &PersistenceStore,
    path: String,
) -> Result<OpenPathResolution, AppError> {
    let trimmed = path.trim().to_string();
    let candidate = validate_absolute_path(&trimmed)?;
    let metadata = fs::metadata(&candidate).map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => AppError::not_found("路径不存在"),
        _ => AppError::io(&error),
    })?;
    if metadata.is_dir() {
        return Ok(OpenPathResolution::Directory { path: trimmed });
    }

    let canonical = canonicalize_content_file(&trimmed)?;
    let mut best: Option<Candidate> = None;
    for candidate in workspace_candidates(state, store) {
        if !is_within(&candidate.root, &canonical) {
            continue;
        }
        let replace = match best.as_ref() {
            None => true,
            // 当前工作区一旦命中即原地打开,不再被更深的记录取代。
            Some(best) if best.current => false,
            Some(_) if candidate.current => true,
            Some(best) => path_depth(&candidate.root) > path_depth(&best.root),
        };
        if replace {
            best = Some(candidate);
        }
    }

    if let Some(best) = best {
        let relative_path = relative_slash(&best.root, &canonical)
            .ok_or_else(|| AppError::invalid_path("无法计算工作区相对路径"))?;
        return Ok(OpenPathResolution::WorkspaceFile {
            root_path: display_path(&best.root),
            display_path: best.display,
            relative_path,
            current: best.current,
        });
    }

    Ok(OpenPathResolution::StandaloneFile {
        path: display_path(&canonical),
    })
}

#[tauri::command]
pub fn resolve_open_path(
    app: AppHandle,
    state: State<'_, AppState>,
    path: String,
) -> Result<OpenPathResolution, AppError> {
    resolve_open_path_impl(state.inner(), store_for(&app), path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use crate::persistence::PersistenceStore;

    fn state_with_root(root: Option<&Path>, single_file: Option<&str>) -> AppState {
        let state = AppState::default();
        if let Some(root) = root {
            *state.workspace.write().expect("workspace lock") = Some(WorkspaceRoot::Local {
                root_path: root.to_path_buf(),
                display_path: root.to_string_lossy().to_string(),
                opened_at: 1,
                status: WorkspaceStatus::Ready,
                single_file: single_file.map(str::to_string),
            });
        }
        state
    }

    fn write_markdown(dir: &Path, name: &str) -> PathBuf {
        let file = dir.join(name);
        fs::write(&file, "# doc").expect("write markdown");
        file
    }

    fn register(store: &PersistenceStore, root: &Path) {
        let canonical = fs::canonicalize(root).expect("canonical root");
        store
            .register(
                PersistenceStore::derive_key(&canonical),
                root.to_string_lossy().to_string(),
                1,
            )
            .expect("register");
    }

    #[test]
    fn resolutions_serialize_for_the_frontend() {
        let directory = serde_json::to_value(OpenPathResolution::Directory {
            path: r"C:\docs".into(),
        })
        .expect("directory json");
        assert_eq!(directory["kind"], "directory");
        assert_eq!(directory["path"], r"C:\docs");

        let file = serde_json::to_value(OpenPathResolution::WorkspaceFile {
            root_path: r"C:\docs".into(),
            display_path: r"C:\docs".into(),
            relative_path: "a.md".into(),
            current: true,
        })
        .expect("workspace file json");
        assert_eq!(file["kind"], "workspaceFile");
        assert_eq!(file["rootPath"], r"C:\docs");
        assert_eq!(file["displayPath"], r"C:\docs");
        assert_eq!(file["relativePath"], "a.md");
        assert_eq!(file["current"], true);

        let standalone = serde_json::to_value(OpenPathResolution::StandaloneFile {
            path: r"C:\docs\a.md".into(),
        })
        .expect("standalone json");
        assert_eq!(standalone["kind"], "standaloneFile");
        assert_eq!(standalone["path"], r"C:\docs\a.md");
    }

    #[test]
    fn open_file_uses_parent_directory_and_single_file_mode() {
        let dir = tempfile::tempdir().expect("temp dir");
        let file = write_markdown(dir.path(), "a.md");
        let state = AppState::default();

        let response = open_file_impl(&state, file.to_string_lossy().to_string()).expect("opened");

        let workspace = state
            .workspace
            .read()
            .expect("workspace lock")
            .clone()
            .expect("workspace");
        let canonical_dir = fs::canonicalize(dir.path()).expect("canonical dir");
        assert_eq!(workspace.local_root(), Some(canonical_dir.as_path()));
        assert_eq!(workspace.single_file_path(), Some("a.md"));
        assert_eq!(response.workspace.mode, "singleFile");
        assert_eq!(response.workspace.single_file.as_deref(), Some("a.md"));
        assert_eq!(response.workspace.status, WorkspaceStatus::Ready);
        assert_eq!(response.file.relative_path, "a.md");
        assert_eq!(response.file.parent_id, None);
    }

    #[test]
    fn open_file_rejects_invalid_paths() {
        let dir = tempfile::tempdir().expect("temp dir");
        let txt = dir.path().join("a.txt");
        fs::write(&txt, "x").expect("write");

        let state = AppState::default();
        let error =
            open_file_impl(&state, txt.to_string_lossy().to_string()).expect_err("txt rejected");
        assert_eq!(error.code, ErrorCode::UnsupportedMediaType);

        let missing = dir.path().join("missing.md");
        let error = open_file_impl(&state, missing.to_string_lossy().to_string())
            .expect_err("missing rejected");
        assert_eq!(error.code, ErrorCode::NotFound);

        let error = open_file_impl(&state, dir.path().to_string_lossy().to_string())
            .expect_err("directory rejected");
        assert_eq!(error.code, ErrorCode::NotAFile);
    }

    #[test]
    fn open_file_failure_preserves_active_scan_and_edit_session() {
        use crate::encoding::Eol;
        use crate::security::edit_session::EditSession;
        use crate::state::ActiveScan;
        use std::sync::Arc;
        use std::sync::atomic::{AtomicBool, Ordering};

        let dir = tempfile::tempdir().expect("temp dir");
        let canonical_dir = fs::canonicalize(dir.path()).expect("canonical dir");
        let state = state_with_root(Some(&canonical_dir), None);
        let before = state
            .workspace
            .read()
            .expect("workspace lock")
            .as_ref()
            .map(|workspace| (workspace.display_path().to_string(), workspace.opened_at()));
        let cancel = Arc::new(AtomicBool::new(false));
        *state.scan.lock().expect("scan lock") = Some(ActiveScan {
            scan_id: "scan-1".into(),
            root_path: canonical_dir.clone(),
            cancel: cancel.clone(),
        });
        *state.edit_session.lock().expect("edit session lock") = Some(EditSession {
            session_id: "s1".into(),
            document_path: canonical_dir.join("a.md"),
            base_hash: "hash".into(),
            eol: Eol::Lf,
            had_bom: false,
            created_at: 1,
        });

        let txt = dir.path().join("a.txt");
        fs::write(&txt, "x").expect("write");
        let error =
            open_file_impl(&state, txt.to_string_lossy().to_string()).expect_err("txt rejected");
        assert_eq!(error.code, ErrorCode::UnsupportedMediaType);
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
        assert_eq!(
            state
                .workspace
                .read()
                .expect("workspace lock")
                .as_ref()
                .map(|workspace| (workspace.display_path().to_string(), workspace.opened_at())),
            before
        );

        let missing = dir.path().join("missing.md");
        let error = open_file_impl(&state, missing.to_string_lossy().to_string())
            .expect_err("missing rejected");
        assert_eq!(error.code, ErrorCode::NotFound);
        assert!(!cancel.load(Ordering::SeqCst));
        assert!(
            state
                .edit_session
                .lock()
                .expect("edit session lock")
                .is_some()
        );
        assert_eq!(
            state
                .workspace
                .read()
                .expect("workspace lock")
                .as_ref()
                .map(|workspace| (workspace.display_path().to_string(), workspace.opened_at())),
            before
        );
    }

    #[test]
    fn resolve_directory_returns_directory() {
        let (store_dir, store) = {
            let dir = tempfile::tempdir().expect("store dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            (dir, store)
        };
        let target = tempfile::tempdir().expect("target dir");
        let state = AppState::default();

        let resolution =
            resolve_open_path_impl(&state, &store, target.path().to_string_lossy().to_string())
                .expect("resolved");
        assert_eq!(
            resolution,
            OpenPathResolution::Directory {
                path: target.path().to_string_lossy().to_string()
            }
        );
        drop(store_dir);
    }

    #[test]
    fn resolve_prefers_the_current_workspace() {
        let (store_dir, store) = {
            let dir = tempfile::tempdir().expect("store dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            (dir, store)
        };
        let current = tempfile::tempdir().expect("current");
        let canonical_current = fs::canonicalize(current.path()).expect("canonical current");
        let nested = canonical_current.join("nested");
        fs::create_dir(&nested).expect("nested dir");
        register(&store, &nested);
        let file = write_markdown(&nested, "a.md");
        let state = state_with_root(Some(&canonical_current), None);

        let resolution = resolve_open_path_impl(&state, &store, file.to_string_lossy().to_string())
            .expect("resolved");
        assert_eq!(
            resolution,
            OpenPathResolution::WorkspaceFile {
                root_path: display_path(&canonical_current),
                display_path: canonical_current.to_string_lossy().to_string(),
                relative_path: "nested/a.md".into(),
                current: true,
            }
        );
        drop(store_dir);
    }

    #[test]
    fn resolve_uses_the_deepest_registered_root() {
        let (store_dir, store) = {
            let dir = tempfile::tempdir().expect("store dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            (dir, store)
        };
        let parent = tempfile::tempdir().expect("parent");
        let child = parent.path().join("child");
        fs::create_dir(&child).expect("child dir");
        register(&store, parent.path());
        register(&store, &child);
        let file = write_markdown(&child, "a.md");
        let state = AppState::default();

        let resolution = resolve_open_path_impl(&state, &store, file.to_string_lossy().to_string())
            .expect("resolved");
        match resolution {
            OpenPathResolution::WorkspaceFile {
                root_path,
                relative_path,
                current,
                ..
            } => {
                assert_eq!(
                    root_path,
                    display_path(&fs::canonicalize(&child).expect("canonical"))
                );
                assert_eq!(relative_path, "a.md");
                assert!(!current);
            }
            other => panic!("unexpected resolution: {other:?}"),
        }
        drop(store_dir);
    }

    #[test]
    fn resolve_falls_back_to_standalone_outside_known_roots() {
        let (store_dir, store) = {
            let dir = tempfile::tempdir().expect("store dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            (dir, store)
        };
        let known = tempfile::tempdir().expect("known");
        register(&store, known.path());
        let outside = tempfile::tempdir().expect("outside");
        let file = write_markdown(outside.path(), "a.md");
        let state = AppState::default();

        let resolution = resolve_open_path_impl(&state, &store, file.to_string_lossy().to_string())
            .expect("resolved");
        assert_eq!(
            resolution,
            OpenPathResolution::StandaloneFile {
                path: display_path(&fs::canonicalize(&file).expect("canonical"))
            }
        );
        drop(store_dir);
    }

    #[test]
    fn resolve_ignores_stale_registry_entries() {
        let (store_dir, store) = {
            let dir = tempfile::tempdir().expect("store dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            (dir, store)
        };
        let stale = tempfile::tempdir().expect("stale root");
        let stale_path = stale.path().to_path_buf();
        register(&store, &stale_path);
        drop(stale);

        let outside = tempfile::tempdir().expect("outside");
        let file = write_markdown(outside.path(), "a.md");
        let state = AppState::default();
        let resolution = resolve_open_path_impl(&state, &store, file.to_string_lossy().to_string())
            .expect("resolved despite stale entry");
        assert!(matches!(
            resolution,
            OpenPathResolution::StandaloneFile { .. }
        ));
        drop(store_dir);
    }

    #[test]
    fn resolve_treats_single_file_parent_as_unknown() {
        let (store_dir, store) = {
            let dir = tempfile::tempdir().expect("store dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            (dir, store)
        };
        let parent = tempfile::tempdir().expect("parent");
        let canonical_parent = fs::canonicalize(parent.path()).expect("canonical");
        let opened = write_markdown(parent.path(), "a.md");
        let sibling = write_markdown(parent.path(), "b.md");
        let state = state_with_root(Some(&canonical_parent), Some("a.md"));

        let resolution =
            resolve_open_path_impl(&state, &store, opened.to_string_lossy().to_string())
                .expect("resolved");
        assert!(matches!(
            resolution,
            OpenPathResolution::StandaloneFile { .. }
        ));
        let resolution =
            resolve_open_path_impl(&state, &store, sibling.to_string_lossy().to_string())
                .expect("resolved");
        assert!(matches!(
            resolution,
            OpenPathResolution::StandaloneFile { .. }
        ));
        drop(store_dir);
    }
}
