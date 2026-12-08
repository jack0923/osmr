//! 任务 6.2/6.3:远程轮询的事件流收敛 —— 与扫描并发后的对账,
//! 以及断线重连后对中断期间变更的全量对账。

mod remote_common;

use std::sync::atomic::AtomicBool;
use std::time::Duration;

use osmr_lib::persistence::ConnectionAuth;
use osmr_lib::remote::connection::ConnectionOptions;
use osmr_lib::remote::poll::{RemotePollEngine, SftpFs};
use osmr_lib::remote::scan::run_remote_scan;
use osmr_lib::remote::session::RemoteSession;
use osmr_lib::scan::{ScanBatch, ScanObserver, ScanOptions, ScanWarning};
use osmr_lib::watch::ChangeSemantic;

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

#[derive(Default)]
struct Sink;

impl ScanObserver for Sink {
    fn on_batch(&mut self, _batch: ScanBatch) {}

    fn on_warning(&mut self, _warning: ScanWarning) {}
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn polling_after_scan_race_converges_on_latest_state() {
    let fs = remote_common::fixture();
    let remote = fs.clone();
    let ((), server_result) = remote_common::with_server(fs, move |addr| async move {
        let (_session, sftp) = remote_common::connect(addr, None).await;
        let mut engine = RemotePollEngine::new(&[]);
        let fs_view = SftpFs::new(&sftp, "/");
        engine.establish_baseline(&fs_view).await.expect("baseline");

        // 扫描进行中,服务器上的文件被外部增删改:扫描结果可能已经过时,
        // 扫描结束后的下一轮对账必须把树收敛到最新状态。
        let scan_sftp = &sftp;
        let scan = async {
            let cancel = AtomicBool::new(false);
            let mut observer = Sink;
            run_remote_scan(
                scan_sftp,
                "/",
                &cancel,
                &mut observer,
                &ScanOptions::default(),
            )
            .await
        };
        let mutation = async {
            tokio::time::sleep(Duration::from_millis(2)).await;
            remote.create_file("/docs/new.md", b"# new\n", 90);
            remote.remove("/.hidden/secret.md", 91);
            remote.write_file("/README.md", b"# readme v2\n", 92);
        };
        let (outcome, ()) = tokio::join!(scan, mutation);
        assert!(outcome.failure.is_none(), "scan has no transport failure");

        let polled = engine.poll(&fs_view).await;
        assert!(polled.failure.is_none());

        let created: Vec<&str> = polled
            .delta
            .changed
            .iter()
            .filter(|change| change.semantic == ChangeSemantic::Created)
            .map(|change| change.relative_path.as_str())
            .collect();
        assert!(
            created.contains(&"docs/new.md"),
            "new document reported as created: {created:?}"
        );
        assert!(
            polled
                .delta
                .entries
                .iter()
                .any(|entry| entry.id == "docs/new.md"),
            "tree entry delivered for the new document"
        );
        assert!(
            polled
                .delta
                .changed
                .iter()
                .any(|change| change.relative_path == "README.md"
                    && change.semantic == ChangeSemantic::Modified),
            "content edit delivered through the metadata sweep"
        );
        assert!(
            polled
                .delta
                .deleted
                .contains(&".hidden/secret.md".to_string()),
            "deleted document reported: {:?}",
            polled.delta.deleted
        );

        // 对账后基线收敛:下一周期无事件、无目录重读。
        let quiet = engine.poll(&fs_view).await;
        assert!(quiet.delta.is_empty(), "converged after reconcile");
        assert_eq!(quiet.readdirs, 0, "quiet cycle only stats metadata");
    })
    .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn reconnect_after_outage_reconciles_without_losing_changes() {
    let fs = remote_common::fixture();
    let remote = fs.clone();
    let ((), server_result) = remote_common::with_server(fs, move |addr| async move {
        let mut session = RemoteSession::open(options(addr.port()))
            .await
            .expect("open session");
        {
            let sftp = session.sftp().expect("sftp");
            let mut engine = RemotePollEngine::new(&[]);
            engine
                .establish_baseline(&SftpFs::new(&sftp, "/"))
                .await
                .expect("baseline");

            // 断线期间:新增目录与文档、删除文档、修改文档。
            remote.create_dir("/newdir", 93);
            remote.create_file("/newdir/a.md", b"# a\n", 94);
            remote.remove("/docs/spec.yml", 95);
            remote.write_file("/.hidden/secret.md", b"hidden v2", 96);

            session.close();
            assert!(!session.is_connected());
            session.reconnect().await.expect("reconnect");

            let sftp = session.sftp().expect("sftp after reconnect");
            let polled = engine.poll(&SftpFs::new(&sftp, "/")).await;
            assert!(polled.failure.is_none());

            assert!(
                polled
                    .delta
                    .entries
                    .iter()
                    .any(|entry| entry.id == "newdir/a.md"),
                "changes during the outage are discovered after reconnect"
            );
            assert!(polled.delta.changed.iter().any(|change| {
                change.relative_path == "newdir/a.md" && change.semantic == ChangeSemantic::Created
            }));
            assert!(polled.delta.deleted.contains(&"docs/spec.yml".to_string()));
            assert!(polled.delta.changed.iter().any(|change| {
                change.relative_path == ".hidden/secret.md"
                    && change.semantic == ChangeSemantic::Modified
            }));

            let quiet = engine.poll(&SftpFs::new(&sftp, "/")).await;
            assert!(quiet.delta.is_empty(), "converged after reconnect");
        }
        drop(session);
    })
    .await;
    server_result.expect("server shutdown");
}
