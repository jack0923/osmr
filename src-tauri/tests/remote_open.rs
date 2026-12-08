//! 任务 4.2:远程打开 —— 连接验证、成功登记、失败不留痕、
//! 会话持有与私有数据身份。

mod remote_common;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use osmr_lib::commands::workspace::open_remote_workspace_impl;
use osmr_lib::error::ErrorCode;
use osmr_lib::persistence::{ConnectionAuth, ConnectionEntry, PersistenceStore};
use osmr_lib::remote::credentials::{Credentials, SecretBackend};
use osmr_lib::state::{AppState, WorkspaceStatus};

#[derive(Clone, Default)]
struct MemoryBackend {
    entries: Arc<Mutex<HashMap<String, String>>>,
}

impl SecretBackend for MemoryBackend {
    fn set(&self, key: &str, secret: &str) -> Result<(), String> {
        self.entries
            .lock()
            .expect("memory backend")
            .insert(key.to_string(), secret.to_string());
        Ok(())
    }

    fn get(&self, key: &str) -> Result<Option<String>, String> {
        Ok(self
            .entries
            .lock()
            .expect("memory backend")
            .get(key)
            .cloned())
    }

    fn delete(&self, key: &str) -> Result<(), String> {
        self.entries.lock().expect("memory backend").remove(key);
        Ok(())
    }
}

fn setup(port: u16) -> (tempfile::TempDir, PersistenceStore, AppState, String) {
    let dir = tempfile::tempdir().expect("temp dir");
    let store = PersistenceStore::at(dir.path().to_path_buf());
    let state = AppState {
        credentials: Credentials::with_backend(Box::new(MemoryBackend::default())),
        ..AppState::default()
    };
    let id = "conn-1".to_string();
    store
        .insert_connection(ConnectionEntry {
            id: id.clone(),
            host: "127.0.0.1".into(),
            port,
            user: "tester".into(),
            name: None,
            auth: ConnectionAuth::Password,
            key_path: None,
            host_key_fingerprint: None,
        })
        .expect("insert connection");
    state.credentials.store(&id, "secret");
    (dir, store, state, id)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn remote_open_validates_registers_and_keeps_session() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture(), |addr| async move {
            let (_dir, store, state, id) = setup(addr.port());

            let response =
                open_remote_workspace_impl(&state, &store, id.clone(), "/docs".into(), None)
                    .await
                    .expect("open remote workspace");
            assert_eq!(response.kind, "remote");
            assert_eq!(response.root_path, "/docs");

            {
                let workspace = state.workspace.read().expect("workspace lock");
                let workspace = workspace.as_ref().expect("workspace set");
                assert_eq!(workspace.remote_ref(), Some((id.as_str(), "/docs")));
                assert_eq!(workspace.status(), WorkspaceStatus::Idle);
            }

            let key = PersistenceStore::derive_remote_key(&id, "/docs");
            let entries = store.read_registry();
            assert_eq!(entries.len(), 1);
            assert_eq!(entries[0].key, key);
            assert_eq!(entries[0].connection_id.as_deref(), Some(id.as_str()));
            assert_eq!(entries[0].remote_path.as_deref(), Some("/docs"));

            store
                .workspace_data_set(&key, "note", serde_json::json!({"v": 1}))
                .expect("private data write");
            assert!(
                store
                    .workspace_data_get(&key, "note")
                    .expect("read")
                    .is_some(),
                "remote identity key addresses the same store"
            );

            assert_eq!(
                state
                    .remote_session
                    .lock()
                    .await
                    .as_ref()
                    .map(|session| session.is_connected()),
                Some(true),
                "active session held in state"
            );
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn failed_remote_open_leaves_no_trace() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture(), |addr| async move {
            // 路径不存在。
            let (_dir, store, state, id) = setup(addr.port());
            let error =
                open_remote_workspace_impl(&state, &store, id.clone(), "/missing".into(), None)
                    .await
                    .expect_err("missing dir rejected");
            assert_eq!(error.code, ErrorCode::NotADirectory);

            // 路径是文件而非目录。
            let error =
                open_remote_workspace_impl(&state, &store, id.clone(), "/README.md".into(), None)
                    .await
                    .expect_err("file rejected");
            assert_eq!(error.code, ErrorCode::NotADirectory);

            assert!(
                state.workspace.read().expect("workspace lock").is_none(),
                "workspace unchanged"
            );
            assert!(
                store.read_registry().is_empty(),
                "no registration on failure"
            );
            assert!(
                state.remote_session.lock().await.is_none(),
                "no session retained on failure"
            );
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn auth_failure_and_fingerprint_mismatch_leave_no_trace() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture(), |addr| async move {
            // 认证失败。
            let (_dir, store, state, id) = setup(addr.port());
            state.credentials.store(&id, "wrong-password");
            let error =
                open_remote_workspace_impl(&state, &store, id.clone(), "/docs".into(), None)
                    .await
                    .expect_err("auth failure rejected");
            assert_eq!(error.code, ErrorCode::AuthFailed);
            assert!(state.workspace.read().expect("workspace lock").is_none());
            assert!(store.read_registry().is_empty());

            // 指纹变更。
            let (_dir2, store2, state2, id2) = setup(addr.port());
            let mut entry = store2.connection(&id2).expect("connection");
            entry.host_key_fingerprint = Some("SHA256:not-the-server".into());
            store2
                .update_connection(entry)
                .expect("pin bogus fingerprint");
            let error =
                open_remote_workspace_impl(&state2, &store2, id2.clone(), "/docs".into(), None)
                    .await
                    .expect_err("fingerprint mismatch rejected");
            assert_eq!(error.code, ErrorCode::HostKeyChanged);
            assert!(state2.workspace.read().expect("workspace lock").is_none());
            assert!(store2.read_registry().is_empty());
        })
        .await;
    server_result.expect("server shutdown");
}
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn unreachable_remote_entry_marks_unavailable_and_keeps_empty_state() {
    use std::time::{Duration, Instant};

    use osmr_lib::commands::persistence::{
        workspace_registry_impl, workspace_registry_mark_unavailable_impl,
    };
    use osmr_lib::persistence::RegistryEntry;

    // 绑定后释放:一个本机无人监听的端口。
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .expect("bind");
    let port = listener.local_addr().expect("addr").port();
    drop(listener);

    let (_dir, store, state, id) = setup(port);

    // 上次会话留下的远程最近记录(自动恢复目标)。
    let key = PersistenceStore::derive_remote_key(&id, "/srv/project");
    store
        .register_entry(RegistryEntry {
            key: key.clone(),
            display_path: "tester@127.0.0.1  /srv/project".into(),
            last_opened_at: 1,
            connection_id: Some(id.clone()),
            remote_path: Some("/srv/project".into()),
            unavailable: false,
        })
        .expect("register remote entry");
    assert!(workspace_registry_impl(&store).entries[0].available);

    // 自动恢复尝试:连接在超时预算内失败,工作区安静保持空状态。
    let started = Instant::now();
    let error = open_remote_workspace_impl(&state, &store, id.clone(), "/srv/project".into(), None)
        .await
        .expect_err("unreachable server");
    assert_eq!(error.code, ErrorCode::ConnectionFailed);
    assert!(
        started.elapsed() < Duration::from_secs(12),
        "bounded by the connect timeout budget"
    );
    assert!(state.workspace.read().expect("workspace lock").is_none());

    // 恢复失败后标记条目不可用;列表读取不做网络探测。
    workspace_registry_mark_unavailable_impl(&store, key).expect("mark unavailable");
    let registry = workspace_registry_impl(&store);
    assert!(!registry.entries[0].available);
}
