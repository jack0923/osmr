//! Aggregated application state: the single authorized workspace, the active
//! scan control handle, and the at-most-one edit session.

use crate::fonts::SystemFontFamily;
use crate::security::edit_session::EditSession;
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum WorkspaceStatus {
    Idle,
    Scanning,
    Ready,
    Error,
}

/// The user-authorized workspace root; the permission boundary for all IO.
#[derive(Debug, Clone)]
pub struct WorkspaceRoot {
    /// Canonicalized absolute root used for every containment check.
    pub root_path: PathBuf,
    /// Original path as chosen by the user (for display).
    pub display_path: String,
    pub opened_at: u64,
    pub status: WorkspaceStatus,
}

/// Handle to the currently running scan.
#[derive(Debug)]
pub struct ActiveScan {
    pub scan_id: String,
    pub root_path: PathBuf,
    pub cancel: Arc<AtomicBool>,
}

#[derive(Default)]
pub struct AppState {
    pub workspace: RwLock<Option<WorkspaceRoot>>,
    pub scan: Mutex<Option<ActiveScan>>,
    pub edit_session: Mutex<Option<EditSession>>,
    /// Session cache for the installed font list; no paths are stored.
    pub font_cache: Arc<Mutex<Option<Vec<SystemFontFamily>>>>,
    /// Exclude rules for the current workspace, supplied by the frontend on
    /// `open_workspace` and applied by the next scan (project-level policy).
    pub scan_exclude: Mutex<Vec<String>>,
}

impl AppState {
    pub fn current_root(&self) -> Option<PathBuf> {
        self.workspace
            .read()
            .expect("workspace lock poisoned")
            .as_ref()
            .map(|workspace| workspace.root_path.clone())
    }

    pub fn set_workspace_status(&self, status: WorkspaceStatus) {
        if let Some(workspace) = self
            .workspace
            .write()
            .expect("workspace lock poisoned")
            .as_mut()
        {
            workspace.status = status;
        }
    }
}

/// Milliseconds since the Unix epoch.
pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}
