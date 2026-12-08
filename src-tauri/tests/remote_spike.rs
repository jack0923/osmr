//! 任务 1.3:在 100ms RTT 下测量目录浅扫、定点对账、连接建立与重连的耗时,
//! 对照 design D7 的准入门槛。结果记录在 design.md 的 Spike 结论一节。

mod remote_common;

use std::time::{Duration, Instant};

use futures::StreamExt;

const RTT: Duration = Duration::from_millis(100);

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn polling_budget_at_100ms_rtt() {
    let fs = remote_common::synthetic_tree(500, 2000);
    let dirs = fs.dir_paths();
    assert_eq!(dirs.len(), 500, "synthetic tree dir count");

    let (measurements, server_result) = remote_common::with_server(fs, move |addr| async move {
        // 连接建立(SSH 握手 + 认证 + SFTP 初始化)
        let connect_start = Instant::now();
        let (session, sftp) = remote_common::connect(addr, Some(RTT)).await;
        let connect_elapsed = connect_start.elapsed();

        // 根目录 readdir
        let root_start = Instant::now();
        let root_entries = sftp.read_dir("/").await.expect("root readdir").count();
        let root_elapsed = root_start.elapsed();
        assert_eq!(root_entries, 499, "root entries");

        // 浅扫:并发 lstat 全部目录,测量不同并发档
        let mut sweeps = Vec::new();
        for cap in [64usize, 128, 256] {
            let start = Instant::now();
            let results: Vec<_> = futures::stream::iter(dirs.iter().cloned())
                .map(|path| {
                    let sftp = &sftp;
                    async move { sftp.symlink_metadata(path).await }
                })
                .buffer_unordered(cap)
                .collect()
                .await;
            assert!(results.iter().all(Result::is_ok), "lstat sweep ok");
            sweeps.push((cap, start.elapsed()));
        }

        // 定点对账(最坏情形:整树目录脏,全部 readdir)
        let deep_start = Instant::now();
        let listings: Vec<_> = futures::stream::iter(dirs.iter().cloned())
            .map(|path| {
                let sftp = &sftp;
                async move { sftp.read_dir(path).await.map(|entries| entries.count()) }
            })
            .buffer_unordered(256)
            .collect()
            .await;
        assert!(listings.iter().all(Result::is_ok), "deep reconcile ok");
        let deep_elapsed = deep_start.elapsed();

        // 重连:断开后重新连接并完成一次 lstat
        drop(sftp);
        drop(session);
        let reconnect_start = Instant::now();
        let (session, sftp) = remote_common::connect(addr, Some(RTT)).await;
        sftp.symlink_metadata("/")
            .await
            .expect("lstat after reconnect");
        let reconnect_elapsed = reconnect_start.elapsed();
        drop(sftp);
        drop(session);

        (
            connect_elapsed,
            root_elapsed,
            sweeps,
            deep_elapsed,
            reconnect_elapsed,
        )
    })
    .await;
    server_result.expect("server shutdown");

    let (connect_elapsed, root_elapsed, sweeps, deep_elapsed, reconnect_elapsed) = measurements;
    eprintln!("spike @100ms RTT:");
    eprintln!("  connect = {connect_elapsed:?}");
    eprintln!("  root readdir = {root_elapsed:?}");
    for (cap, elapsed) in &sweeps {
        eprintln!("  shallow sweep cap {cap} = {elapsed:?}");
    }
    eprintln!("  deep reconcile (500 dirs) = {deep_elapsed:?}");
    eprintln!("  reconnect = {reconnect_elapsed:?}");

    assert!(
        connect_elapsed + root_elapsed <= Duration::from_secs(5),
        "connect + root readdir budget (5s)"
    );
    let best_sweep = sweeps
        .iter()
        .map(|(_, elapsed)| *elapsed)
        .min()
        .expect("sweeps recorded");
    assert!(
        best_sweep <= Duration::from_millis(500),
        "shallow sweep budget (500ms)"
    );
    assert!(
        deep_elapsed <= Duration::from_secs(2),
        "deep reconcile budget (2s)"
    );
    assert!(
        reconnect_elapsed <= Duration::from_secs(10),
        "reconnect budget (10s)"
    );
}
