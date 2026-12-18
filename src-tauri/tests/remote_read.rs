//! 任务 5.3/5.4/5.5:远程文档读取(携带远端签名)、远程图片读取
//! 与远程只读编辑边界。

mod remote_common;

use osmr_lib::commands::document::{begin_edit_impl, read_document_remote_impl};
use osmr_lib::commands::image::read_image_remote_impl;
use osmr_lib::commands::workspace::open_remote_workspace_impl;
use osmr_lib::error::ErrorCode;
use osmr_lib::persistence::PersistenceStore;

async fn open_workspace_at_root(
    store: &PersistenceStore,
    state: &osmr_lib::state::AppState,
    port: u16,
) {
    let id = remote_common::seed_connection(store, state, port);
    open_remote_workspace_impl(state, store, id, "/".into(), None)
        .await
        .expect("open remote workspace");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn remote_document_read_carries_signature_and_rejects_bad_paths() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture_extended(), |addr| async move {
            let dir = tempfile::tempdir().expect("temp dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            let state = remote_common::test_state();
            open_workspace_at_root(&store, &state, addr.port()).await;

            let doc = read_document_remote_impl(&state, "/docs/guide.md".into())
                .await
                .expect("read remote document");
            assert_eq!(doc.content, "# guide\n");
            assert_eq!(doc.relative_path, "docs/guide.md");
            assert_eq!(doc.kind, "markdown");
            let signature = doc.remote_signature.expect("remote signature present");
            assert_eq!(signature.size, 8);
            assert_eq!(signature.mtime, 20);

            let error = read_document_remote_impl(&state, "/docs/../README.md".into())
                .await
                .expect_err("parent component rejected");
            assert_eq!(error.code, ErrorCode::InvalidPath);

            let error = read_document_remote_impl(&state, "/linkfile.md".into())
                .await
                .expect_err("symlink rejected");
            assert_eq!(error.code, ErrorCode::NotAFile);

            let error = read_document_remote_impl(&state, "/missing.md".into())
                .await
                .expect_err("missing file rejected");
            assert_eq!(error.code, ErrorCode::NotFound);

            // 以 /docs 为根重新打开:根之外的路径一律 OUTSIDE_WORKSPACE。
            let id = remote_common::seed_connection(&store, &state, addr.port());
            open_remote_workspace_impl(&state, &store, id, "/docs".into(), None)
                .await
                .expect("reopen at docs");
            let doc = read_document_remote_impl(&state, "/docs/guide.md".into())
                .await
                .expect("read inside docs root");
            assert_eq!(doc.relative_path, "guide.md");

            let error = read_document_remote_impl(&state, "/README.md".into())
                .await
                .expect_err("outside docs root rejected");
            assert_eq!(error.code, ErrorCode::OutsideWorkspace);
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn remote_image_read_uses_the_same_constraints() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture_extended(), |addr| async move {
            let dir = tempfile::tempdir().expect("temp dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            let state = remote_common::test_state();
            open_workspace_at_root(&store, &state, addr.port()).await;

            let image = read_image_remote_impl(&state, "logo.png".into())
                .await
                .expect("read remote image");
            assert_eq!(image.mime, "image/png");
            assert_eq!(image.size_bytes, 7);
            assert!(!image.data_base64.is_empty());

            let error = read_image_remote_impl(&state, "../escape.png".into())
                .await
                .expect_err("traversal rejected");
            assert_eq!(error.code, ErrorCode::InvalidPath);

            let error = read_image_remote_impl(&state, "link.png".into())
                .await
                .expect_err("symlinked image rejected");
            assert_eq!(error.code, ErrorCode::NotAFile);

            let error = read_image_remote_impl(&state, "README.md".into())
                .await
                .expect_err("non-image extension rejected");
            assert_eq!(error.code, ErrorCode::UnsupportedMediaType);
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn remote_workspace_rejects_edit_sessions() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture_extended(), |addr| async move {
            let dir = tempfile::tempdir().expect("temp dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            let state = remote_common::test_state();
            open_workspace_at_root(&store, &state, addr.port()).await;

            let error = begin_edit_impl(&state, "/docs/guide.md".into(), "any-hash".into())
                .expect_err("remote edit rejected");
            assert_eq!(error.code, ErrorCode::RemoteReadOnly);
        })
        .await;
    server_result.expect("server shutdown");
}

type WorkspaceSnapshot = (String, u64, Option<(String, String)>);

fn workspace_snapshot(state: &osmr_lib::state::AppState) -> Option<WorkspaceSnapshot> {
    state
        .workspace
        .read()
        .expect("workspace lock")
        .as_ref()
        .map(|workspace| {
            (
                workspace.display_path().to_string(),
                workspace.opened_at(),
                workspace
                    .remote_ref()
                    .map(|(connection, path)| (connection.to_string(), path.to_string())),
            )
        })
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn remote_reads_reconnect_on_demand_after_disconnect() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture_extended(), |addr| async move {
            let dir = tempfile::tempdir().expect("temp dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            let state = remote_common::test_state();
            open_workspace_at_root(&store, &state, addr.port()).await;

            // 模拟断线后按需重连:文档读取成功且会话恢复连接。
            state
                .remote_session
                .lock()
                .await
                .as_mut()
                .expect("session")
                .close();
            let doc = read_document_remote_impl(&state, "/docs/guide.md".into())
                .await
                .expect("document read after reconnect");
            assert_eq!(doc.content, "# guide\n");
            assert!(
                state
                    .remote_session
                    .lock()
                    .await
                    .as_ref()
                    .expect("session")
                    .is_connected()
            );

            // 图片读取同样按需重连。
            state
                .remote_session
                .lock()
                .await
                .as_mut()
                .expect("session")
                .close();
            let image = read_image_remote_impl(&state, "logo.png".into())
                .await
                .expect("image read after reconnect");
            assert_eq!(image.mime, "image/png");
            assert_eq!(image.size_bytes, 7);
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn remote_read_returns_connection_failed_when_reconnect_fails() {
    let ((), server_result) = remote_common::with_server_abort(
        remote_common::fixture_extended(),
        |addr, active, abort| async move {
            let dir = tempfile::tempdir().expect("temp dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            let state = remote_common::test_state();
            open_workspace_at_root(&store, &state, addr.port()).await;
            let before = workspace_snapshot(&state);

            let loaded = read_document_remote_impl(&state, "/docs/guide.md".into())
                .await
                .expect("initial read");
            assert_eq!(loaded.content, "# guide\n");

            // 服务端彻底下线:既有连接中断且监听端口释放,无法重连。
            abort.abort();
            let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(5);
            loop {
                if tokio::net::TcpStream::connect(addr).await.is_err() {
                    break;
                }
                assert!(
                    tokio::time::Instant::now() < deadline,
                    "server listener did not close after abort"
                );
                tokio::time::sleep(std::time::Duration::from_millis(20)).await;
            }
            let _ = active;

            // 既有连接上的读取失败后重连失败 → CONNECTION_FAILED。
            let error = read_document_remote_impl(&state, "/README.md".into())
                .await
                .expect_err("document read should fail during outage");
            assert_eq!(error.code, ErrorCode::ConnectionFailed);

            // 会话已断开时读取图片 → 重连失败同样返回 CONNECTION_FAILED。
            let error = read_image_remote_impl(&state, "logo.png".into())
                .await
                .expect_err("image read should fail during outage");
            assert_eq!(error.code, ErrorCode::ConnectionFailed);

            // 工作区状态保持不变。
            assert_eq!(workspace_snapshot(&state), before);
        },
    )
    .await;
    server_result.expect("server shutdown");
}
