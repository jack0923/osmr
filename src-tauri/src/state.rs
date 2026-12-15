//! Aggregated application state: the single authorized workspace, the active
//! scan control handle, and the at-most-one edit session.

use crate::fonts::SystemFontFamily;
use crate::security::edit_session::EditSession;
use crate::security::secrets::Credentials;
use crate::watch::ActiveWatch;
use serde::Serialize;
use std::path::{Path, PathBuf};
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
/// 二态:本地(规范化路径)或远程(连接标识 + 规范化远程路径)。
#[derive(Debug, Clone)]
pub enum WorkspaceRoot {
    Local {
        /// Canonicalized absolute root used for every containment check.
        root_path: PathBuf,
        /// Original path as chosen by the user (for display).
        display_path: String,
        opened_at: u64,
        status: WorkspaceStatus,
        /// 单文件会话时文件相对根(文件名)的斜杠路径;文件夹工作区为 None。
        /// 授权根仍为文件所在目录,安全围栏与数据身份不变。
        single_file: Option<String>,
    },
    Remote {
        /// 连接注册表中的连接标识。
        connection_id: String,
        /// 规范化 POSIX 远程根路径。
        remote_path: String,
        /// 展示用 `user@host  /path`。
        display_path: String,
        opened_at: u64,
        status: WorkspaceStatus,
    },
}

impl WorkspaceRoot {
    pub fn display_path(&self) -> &str {
        match self {
            WorkspaceRoot::Local { display_path, .. }
            | WorkspaceRoot::Remote { display_path, .. } => display_path,
        }
    }

    pub fn opened_at(&self) -> u64 {
        match self {
            WorkspaceRoot::Local { opened_at, .. } | WorkspaceRoot::Remote { opened_at, .. } => {
                *opened_at
            }
        }
    }

    pub fn status(&self) -> WorkspaceStatus {
        match self {
            WorkspaceRoot::Local { status, .. } | WorkspaceRoot::Remote { status, .. } => *status,
        }
    }

    pub fn set_status(&mut self, next: WorkspaceStatus) {
        match self {
            WorkspaceRoot::Local { status, .. } | WorkspaceRoot::Remote { status, .. } => {
                *status = next;
            }
        }
    }

    /// 本地工作区根(远程工作区返回 None)。
    pub fn local_root(&self) -> Option<&Path> {
        match self {
            WorkspaceRoot::Local { root_path, .. } => Some(root_path),
            WorkspaceRoot::Remote { .. } => None,
        }
    }

    /// 单文件会话的文件相对路径;文件夹工作区与远程工作区返回 None。
    pub fn single_file_path(&self) -> Option<&str> {
        match self {
            WorkspaceRoot::Local { single_file, .. } => single_file.as_deref(),
            WorkspaceRoot::Remote { .. } => None,
        }
    }

    /// 远程工作区身份(连接标识, 规范化远程路径);本地返回 None。
    pub fn remote_ref(&self) -> Option<(&str, &str)> {
        match self {
            WorkspaceRoot::Remote {
                connection_id,
                remote_path,
                ..
            } => Some((connection_id, remote_path)),
            WorkspaceRoot::Local { .. } => None,
        }
    }

    /// 工作区身份键:本地由规范化路径派生,远程由连接 + 远程路径派生,
    /// 共用 `PersistenceStore` 的同一 SHA-256 管线。
    pub fn identity_key(&self) -> String {
        match self {
            WorkspaceRoot::Local { root_path, .. } => {
                crate::persistence::PersistenceStore::derive_key(root_path)
            }
            WorkspaceRoot::Remote {
                connection_id,
                remote_path,
                ..
            } => {
                crate::persistence::PersistenceStore::derive_remote_key(connection_id, remote_path)
            }
        }
    }
}

/// Handle to the currently running scan.
#[derive(Debug)]
pub struct ActiveScan {
    pub scan_id: String,
    pub root_path: PathBuf,
    pub cancel: Arc<AtomicBool>,
}

/// 待处理打开请求的上限:第二实例可连续转交参数,超出时丢弃最旧项。
pub const MAX_PENDING_OPEN_PATHS: usize = 32;

pub struct AppState {
    pub workspace: RwLock<Option<WorkspaceRoot>>,
    pub scan: Mutex<Option<ActiveScan>>,
    /// 当前工作区的监听会话(设计 D9):打开新工作区时先停旧再启新。
    pub watch: Mutex<Option<ActiveWatch>>,
    pub edit_session: Mutex<Option<EditSession>>,
    /// 启动参数与第二实例转交的待处理打开路径;前端 drain 后统一路由。
    /// 队列只承载路径,不改变任何会话状态(open_file_routing 设计 D3)。
    pub pending_open_paths: Mutex<Vec<String>>,
    /// Session cache for the installed font list; no paths are stored.
    pub font_cache: Arc<Mutex<Option<Vec<SystemFontFamily>>>>,
    /// Exclude rules for the current workspace, resolved by the backend from
    /// the workspace's persisted scan-exclude record (presets when absent)
    /// and applied by the next scan (project-level policy).
    pub scan_exclude: Mutex<Vec<String>>,
    /// 远程连接凭据(系统凭据管理器 + 会话缓存回退;命名空间 `osmr.remote`)。
    pub credentials: Credentials,
    /// AI 服务商密钥(命名空间 `osmr.ai`,账户名即 provider id)。
    pub ai_credentials: Credentials,
    /// 串行化模型目录刷新，避免并发重复联网。
    pub catalog_refresh: tokio::sync::Mutex<()>,
    /// 当前远程工作区的会话(本地工作区时为 None);关闭/切换即丢弃断开。
    pub remote_session: tokio::sync::Mutex<Option<crate::remote::session::RemoteSession>>,
    /// 当前远程工作区的轮询监听;本地工作区或未打开时为 None。
    pub remote_watch: Mutex<Option<crate::remote::poll::RemoteWatch>>,
    /// 主窗口是否失焦:失焦时远程轮询降频(workspace-watching 规格)。
    /// 取反存储使 `Default` 即"聚焦"。
    pub window_blurred: AtomicBool,
}

/// 手写 Default:两个凭据实例分属不同 keyring 命名空间,互不读取。
impl Default for AppState {
    fn default() -> Self {
        Self {
            workspace: RwLock::new(None),
            scan: Mutex::new(None),
            watch: Mutex::new(None),
            edit_session: Mutex::new(None),
            pending_open_paths: Mutex::new(Vec::new()),
            font_cache: Arc::new(Mutex::new(None)),
            scan_exclude: Mutex::new(Vec::new()),
            credentials: Credentials::system("osmr.remote"),
            ai_credentials: Credentials::system("osmr.ai"),
            catalog_refresh: tokio::sync::Mutex::new(()),
            remote_session: tokio::sync::Mutex::new(None),
            remote_watch: Mutex::new(None),
            window_blurred: AtomicBool::new(false),
        }
    }
}

impl AppState {
    /// 是否有进行中的扫描(监听线程据此缓冲事件,设计 D6)。
    pub fn scan_in_progress(&self) -> bool {
        self.scan.lock().expect("scan lock poisoned").is_some()
    }

    /// 当前本地工作区根;远程工作区或未打开时返回 None。
    pub fn current_root(&self) -> Option<PathBuf> {
        self.workspace
            .read()
            .expect("workspace lock poisoned")
            .as_ref()
            .and_then(|workspace| workspace.local_root().map(Path::to_path_buf))
    }

    /// 当前工作区的身份键(本地/远程二态,共用派生管线)。
    pub fn current_workspace_key(&self) -> Option<String> {
        self.workspace
            .read()
            .expect("workspace lock poisoned")
            .as_ref()
            .map(WorkspaceRoot::identity_key)
    }

    pub fn set_workspace_status(&self, status: WorkspaceStatus) {
        if let Some(workspace) = self
            .workspace
            .write()
            .expect("workspace lock poisoned")
            .as_mut()
        {
            workspace.set_status(status);
        }
    }

    /// 记入待处理打开路径:超出上限时淘汰最旧项,避免异常调用无限增长。
    pub fn push_open_paths(&self, paths: Vec<String>) {
        if paths.is_empty() {
            return;
        }
        let mut guard = self
            .pending_open_paths
            .lock()
            .expect("open path lock poisoned");
        guard.extend(paths);
        let overflow = guard.len().saturating_sub(MAX_PENDING_OPEN_PATHS);
        if overflow > 0 {
            guard.drain(0..overflow);
        }
    }

    /// 取走全部待处理打开路径(原子清空)。
    pub fn take_open_paths(&self) -> Vec<String> {
        std::mem::take(
            &mut *self
                .pending_open_paths
                .lock()
                .expect("open path lock poisoned"),
        )
    }
}

/// Milliseconds since the Unix epoch.
pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::persistence::PersistenceStore;

    #[test]
    fn workspace_identity_keys_are_two_state() {
        let local = WorkspaceRoot::Local {
            root_path: PathBuf::from(r"D:\projects\osmr"),
            display_path: r"D:\projects\osmr".into(),
            opened_at: 1,
            status: WorkspaceStatus::Ready,
            single_file: None,
        };
        assert_eq!(
            local.identity_key(),
            PersistenceStore::derive_key(&PathBuf::from(r"D:\projects\osmr")),
            "local identity keeps the existing derivation"
        );
        assert!(local.local_root().is_some());
        assert_eq!(local.single_file_path(), None);
        assert_eq!(local.remote_ref(), None);

        let remote = WorkspaceRoot::Remote {
            connection_id: "conn-1".into(),
            remote_path: "/srv/project".into(),
            display_path: "dev@build-01  /srv/project".into(),
            opened_at: 2,
            status: WorkspaceStatus::Idle,
        };
        assert_eq!(
            remote.identity_key(),
            PersistenceStore::derive_remote_key("conn-1", "/srv/project")
        );
        assert_ne!(remote.identity_key(), local.identity_key());
        assert_eq!(remote.remote_ref(), Some(("conn-1", "/srv/project")));
        assert!(remote.local_root().is_none());
    }

    #[test]
    fn status_and_opened_at_follow_the_workspace() {
        let mut remote = WorkspaceRoot::Remote {
            connection_id: "conn-1".into(),
            remote_path: "/srv/project".into(),
            display_path: "dev@build-01  /srv/project".into(),
            opened_at: 7,
            status: WorkspaceStatus::Idle,
        };
        assert_eq!(remote.status(), WorkspaceStatus::Idle);
        remote.set_status(WorkspaceStatus::Ready);
        assert_eq!(remote.status(), WorkspaceStatus::Ready);
        assert_eq!(remote.opened_at(), 7);
        assert_eq!(remote.display_path(), "dev@build-01  /srv/project");
    }

    #[test]
    fn single_file_sessions_share_local_identity() {
        let state = AppState::default();
        *state.workspace.write().expect("workspace lock") = Some(WorkspaceRoot::Local {
            root_path: PathBuf::from("/tmp/docs"),
            display_path: "/tmp/docs".into(),
            opened_at: 3,
            status: WorkspaceStatus::Ready,
            single_file: Some("a.md".into()),
        });
        let workspace = state.workspace.read().expect("workspace lock");
        let workspace = workspace.as_ref().expect("workspace");
        assert_eq!(workspace.single_file_path(), Some("a.md"));
        assert_eq!(
            workspace.identity_key(),
            PersistenceStore::derive_key(&PathBuf::from("/tmp/docs")),
            "单文件会话按父目录共享数据容器"
        );
    }

    #[test]
    fn open_path_queue_is_bounded_and_drain_is_atomic() {
        let state = AppState::default();
        state.push_open_paths(vec!["a".into(), "b".into()]);
        assert_eq!(state.take_open_paths(), vec!["a", "b"]);
        assert!(state.take_open_paths().is_empty());

        let many: Vec<String> = (0..(MAX_PENDING_OPEN_PATHS + 5))
            .map(|index| format!("p{index}"))
            .collect();
        state.push_open_paths(many);
        let paths = state.take_open_paths();
        assert_eq!(paths.len(), MAX_PENDING_OPEN_PATHS);
        assert_eq!(paths.first().map(String::as_str), Some("p5"));
    }
}
