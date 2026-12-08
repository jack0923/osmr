//! 任务 3.1:连接管理 —— 首连指纹回报、TOFU 锁定与变更拒绝、
//! 密码与密钥文件认证、认证失败映射。

mod remote_common;

use osmr_lib::error::ErrorCode;
use osmr_lib::persistence::ConnectionAuth;
use osmr_lib::remote::connection::{ConnectionOptions, connect};

fn password_options(port: u16, secret: &str) -> ConnectionOptions {
    ConnectionOptions {
        host: "127.0.0.1".into(),
        port,
        user: "tester".into(),
        auth: ConnectionAuth::Password,
        key_path: None,
        secret: Some(secret.into()),
        expected_fingerprint: None,
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn first_connect_reports_fingerprint_and_tofu_pinning_is_enforced() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture(), |addr| async move {
            let port = addr.port();

            // 首连:未锁定,接受服务器密钥并回报指纹。
            let first = connect(password_options(port, "secret"))
                .await
                .expect("first connect");
            assert!(
                first.fingerprint.starts_with("SHA256:"),
                "OpenSSH-style fingerprint: {}",
                first.fingerprint
            );
            let pinned = first.fingerprint.clone();
            drop(first);

            // 锁定后同指纹可再次连接。
            let mut pinned_options = password_options(port, "secret");
            pinned_options.expected_fingerprint = Some(pinned.clone());
            let second = connect(pinned_options).await.expect("pinned connect");
            assert_eq!(second.fingerprint, pinned);
            drop(second);

            // 指纹不一致必须拒绝,并给出 HOST_KEY_CHANGED 与双方指纹。
            let mut mismatched = password_options(port, "secret");
            mismatched.expected_fingerprint = Some("SHA256:definitely-not-the-server".into());
            let error = connect(mismatched).await.expect_err("mismatch rejected");
            assert_eq!(error.code, ErrorCode::HostKeyChanged);
            let details = error.details.expect("fingerprint details");
            assert_eq!(
                details["observed"].as_str(),
                Some(pinned.as_str()),
                "observed fingerprint reported"
            );
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn wrong_password_maps_to_auth_failed() {
    let (error, server_result) =
        remote_common::with_server(remote_common::fixture(), |addr| async move {
            connect(password_options(addr.port(), "wrong-password"))
                .await
                .expect_err("auth must fail")
        })
        .await;
    server_result.expect("server shutdown");
    assert_eq!(error.code, ErrorCode::AuthFailed);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn missing_password_maps_to_auth_failed() {
    let (error, server_result) =
        remote_common::with_server(remote_common::fixture(), |addr| async move {
            let mut options = password_options(addr.port(), "unused");
            options.secret = None;
            connect(options).await.expect_err("missing secret rejected")
        })
        .await;
    server_result.expect("server shutdown");
    assert_eq!(error.code, ErrorCode::AuthFailed);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn key_file_authentication_succeeds() {
    let key_dir = tempfile::tempdir().expect("key temp dir");
    let key_path = key_dir.path().join("id_ed25519");
    std::fs::write(&key_path, remote_common::TEST_HOST_KEY).expect("write test key");

    let ((), server_result) =
        remote_common::with_server(remote_common::fixture(), |addr| async move {
            let options = ConnectionOptions {
                host: "127.0.0.1".into(),
                port: addr.port(),
                user: "tester".into(),
                auth: ConnectionAuth::KeyFile,
                key_path: Some(key_path.to_string_lossy().into_owned()),
                secret: None,
                expected_fingerprint: None,
            };
            let connected = connect(options).await.expect("key file auth");
            assert!(connected.fingerprint.starts_with("SHA256:"));
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn probe_input_works_before_saving_a_connection() {
    use osmr_lib::commands::remote::{ConnectionInput, probe_input_impl};
    use osmr_lib::persistence::PersistenceStore;

    let ((), server_result) =
        remote_common::with_server(remote_common::fixture(), |addr| async move {
            let dir = tempfile::tempdir().expect("temp dir");
            let store = PersistenceStore::at(dir.path().to_path_buf());
            let state = remote_common::test_state();

            let input = ConnectionInput {
                id: None,
                name: Some("draft".into()),
                host: "127.0.0.1".into(),
                port: Some(addr.port()),
                user: "tester".into(),
                auth: Some(ConnectionAuth::Password),
                key_path: None,
                secret: Some("secret".into()),
            };
            let probe = probe_input_impl(&state, &store, input)
                .await
                .expect("draft probe");
            assert!(probe.fingerprint.starts_with("SHA256:"));
            assert!(probe.matches_pinned, "no pin to mismatch");
            assert!(
                store.read_connections().is_empty(),
                "probing must not persist the connection"
            );

            let bad = ConnectionInput {
                id: None,
                name: None,
                host: "127.0.0.1".into(),
                port: Some(addr.port()),
                user: "tester".into(),
                auth: Some(ConnectionAuth::Password),
                key_path: None,
                secret: Some("wrong-password".into()),
            };
            let error = probe_input_impl(&state, &store, bad)
                .await
                .expect_err("auth failure surfaced");
            assert_eq!(error.code, ErrorCode::AuthFailed);
        })
        .await;
    server_result.expect("server shutdown");
}
