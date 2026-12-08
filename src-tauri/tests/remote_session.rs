//! 任务 3.3:远程会话生命周期 —— 关闭即断开、断线按需重连、
//! 重连尝试有界(服务端活动会话计数与重读断言)。

mod remote_common;

use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

use osmr_lib::error::ErrorCode;
use osmr_lib::persistence::ConnectionAuth;
use osmr_lib::remote::connection::ConnectionOptions;
use osmr_lib::remote::session::RemoteSession;

fn options(port: u16) -> ConnectionOptions {
    ConnectionOptions {
        host: "127.0.0.1".into(),
        port,
        user: "tester".into(),
        auth: ConnectionAuth::Password,
        key_path: None,
        secret: Some("secret".into()),
        expected_fingerprint: None,
    }
}

async fn wait_for_count(active: &AtomicUsize, expected: usize) {
    let deadline = Instant::now() + Duration::from_secs(5);
    while Instant::now() < deadline {
        if active.load(Ordering::SeqCst) == expected {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!(
        "active connections did not reach {expected} (now {})",
        active.load(Ordering::SeqCst)
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn closing_a_session_disconnects_and_reconnect_restores_reads() {
    let ((), server_result) =
        remote_common::with_server_counted(remote_common::fixture(), |addr, active| async move {
            let mut session = RemoteSession::open(options(addr.port()))
                .await
                .expect("open session");
            assert!(session.is_connected());
            assert_eq!(active.load(Ordering::SeqCst), 1);
            assert_eq!(
                session
                    .sftp()
                    .expect("connected sftp")
                    .read_dir("/")
                    .await
                    .expect("list root")
                    .count(),
                3
            );

            // 关闭即断开:句柄丢弃后服务端应看到会话结束。
            session.close();
            assert!(!session.is_connected());
            let error = session.sftp().err().expect("closed session reports error");
            assert_eq!(error.code, ErrorCode::ConnectionFailed);
            wait_for_count(&active, 0).await;

            // 断线后按需重连:重建 SSH + SFTP 后单文件读取(目录列举)成功。
            session.reconnect().await.expect("reconnect");
            assert!(session.is_connected());
            assert_eq!(active.load(Ordering::SeqCst), 1);
            assert_eq!(
                session
                    .sftp()
                    .expect("reconnected sftp")
                    .read_dir("/docs")
                    .await
                    .expect("list docs after reconnect")
                    .count(),
                2
            );

            drop(session);
            wait_for_count(&active, 0).await;
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn reconnect_failures_are_bounded() {
    // 绑定后立刻释放:得到一个本机无人监听的端口。
    let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0))
        .await
        .expect("bind");
    let port = listener.local_addr().expect("addr").port();
    drop(listener);

    let started = Instant::now();
    let error = RemoteSession::open(options(port))
        .await
        .err()
        .expect("connect must fail");
    let elapsed = started.elapsed();

    assert_eq!(error.code, ErrorCode::ConnectionFailed);
    assert!(
        elapsed >= Duration::from_millis(500),
        "bounded retries performed: {elapsed:?}"
    );
    assert!(
        elapsed < Duration::from_secs(10),
        "stays within the connect timeout budget: {elapsed:?}"
    );
}
