//! 任务 5.1/5.2:远程扫描 —— 收集规则、排除剪枝、拒链、分批、
//! 警告继续、取消与连接失败的语义。

mod remote_common;

use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use osmr_lib::remote::scan::run_remote_scan;
use osmr_lib::scan::{ScanBatch, ScanObserver, ScanOptions, ScanWarning, TreeEntryKind};

#[derive(Default)]
struct Collect {
    batches: Vec<ScanBatch>,
    warnings: Vec<ScanWarning>,
}

impl ScanObserver for Collect {
    fn on_batch(&mut self, batch: ScanBatch) {
        self.batches.push(batch);
    }

    fn on_warning(&mut self, warning: ScanWarning) {
        self.warnings.push(warning);
    }
}

impl Collect {
    fn files(&self) -> Vec<String> {
        let mut files: Vec<String> = self
            .batches
            .iter()
            .flat_map(|batch| batch.entries.iter())
            .filter(|entry| matches!(entry.kind, TreeEntryKind::File))
            .map(|entry| entry.relative_path.clone())
            .collect();
        files.sort();
        files
    }

    fn directories(&self) -> Vec<String> {
        self.batches
            .iter()
            .flat_map(|batch| batch.entries.iter())
            .filter(|entry| matches!(entry.kind, TreeEntryKind::Directory))
            .map(|entry| entry.relative_path.clone())
            .collect()
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn scan_applies_rules_and_skips_links_and_excluded_trees() {
    let ((), server_result) =
        remote_common::with_server(remote_common::fixture_extended(), |addr| async move {
            let (_session, sftp) = remote_common::connect(addr, None).await;
            let options = ScanOptions {
                exclude: osmr_lib::persistence::preset_exclude_patterns(),
            };
            let cancel = AtomicBool::new(false);
            let mut observer = Collect::default();
            let outcome = run_remote_scan(&sftp, "/", &cancel, &mut observer, &options).await;

            assert!(outcome.failure.is_none(), "no transport failure");
            assert!(!outcome.cancelled);
            assert!(!outcome.warnings.is_empty() || outcome.failure.is_none());
            assert_eq!(
                observer.files(),
                vec![
                    ".hidden/secret.md".to_string(),
                    "README.md".to_string(),
                    "docs/guide.md".to_string(),
                    "docs/spec.yml".to_string(),
                ],
                "hidden dirs included, symlinks/excluded trees skipped"
            );
            assert_eq!(outcome.files_found, 4);

            let directories = observer.directories();
            assert!(directories.contains(&"docs".to_string()));
            assert!(directories.contains(&".hidden".to_string()));
            assert!(
                !directories.contains(&"node_modules".to_string()),
                "excluded subtree pruned"
            );
            assert!(
                !directories.contains(&"linkdir".to_string()),
                "symlinked directory skipped"
            );

            assert_eq!(observer.warnings.len(), 1, "one denied directory warning");
            assert_eq!(observer.warnings[0].path, "restricted");
            assert_eq!(observer.warnings[0].reason, "permission_denied");
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn scan_batches_are_bounded_and_counts_add_up() {
    let ((), server_result) =
        remote_common::with_server(remote_common::synthetic_tree(101, 450), |addr| async move {
            let (_session, sftp) = remote_common::connect(addr, None).await;
            let options = ScanOptions::default();
            let cancel = AtomicBool::new(false);
            let mut observer = Collect::default();
            let outcome = run_remote_scan(&sftp, "/", &cancel, &mut observer, &options).await;

            assert!(outcome.failure.is_none());
            assert_eq!(outcome.files_found, 450);
            assert_eq!(outcome.directories_scanned, 101);
            assert!(observer.batches.len() >= 3, "450 files split into batches");
            assert!(
                observer
                    .batches
                    .iter()
                    .all(|batch| batch.entries.len() <= 200),
                "batch size bounded by 200"
            );
        })
        .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn cancellation_aborts_in_flight_and_reports_cancelled() {
    let ((), server_result) = remote_common::with_server(
        remote_common::synthetic_tree(300, 1200),
        |addr| async move {
            let (_session, sftp) =
                remote_common::connect(addr, Some(Duration::from_millis(50))).await;
            let cancel = Arc::new(AtomicBool::new(false));
            let scan_cancel = Arc::clone(&cancel);
            let started = Instant::now();
            let task = tokio::spawn(async move {
                let mut observer = Collect::default();
                let outcome = run_remote_scan(
                    &sftp,
                    "/",
                    &scan_cancel,
                    &mut observer,
                    &ScanOptions::default(),
                )
                .await;
                (outcome, observer)
            });

            tokio::time::sleep(Duration::from_millis(250)).await;
            cancel.store(true, Ordering::SeqCst);

            let (outcome, _observer) = task.await.expect("scan task");
            assert!(outcome.cancelled, "in-flight scan observes cancellation");
            assert!(
                started.elapsed() < Duration::from_secs(5),
                "cancel takes effect promptly: {:?}",
                started.elapsed()
            );
        },
    )
    .await;
    server_result.expect("server shutdown");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn connection_loss_during_scan_is_fatal() {
    let ((), server_result) = remote_common::with_server_control(
        remote_common::synthetic_tree(200, 800),
        |addr, _active, shutdown| async move {
            let (_session, sftp) =
                remote_common::connect(addr, Some(Duration::from_millis(60))).await;

            let task = tokio::spawn(async move {
                let cancel = AtomicBool::new(false);
                let mut observer = Collect::default();
                run_remote_scan(&sftp, "/", &cancel, &mut observer, &ScanOptions::default()).await
            });

            // 扫描进行中由服务端主动断开,模拟连接丢失。
            tokio::time::sleep(Duration::from_millis(120)).await;
            shutdown.shutdown("simulated connection loss".to_string());

            let outcome = task.await.expect("scan task");
            let failure = outcome.failure.expect("transport failure reported");
            assert_eq!(failure.code, osmr_lib::error::ErrorCode::ConnectionFailed);
        },
    )
    .await;
    server_result.expect("server shutdown");
}
