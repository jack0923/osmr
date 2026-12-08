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
