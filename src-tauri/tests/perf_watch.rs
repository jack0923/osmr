//! 监听性能测试(任务 5.2,按 release 度量,SC-001/SC-002 之外的监听专项):
//!
//! 1. 空闲零轮询:工作区空闲 10 秒,监听管线不得产生任何动作输出
//!    (事件驱动,无周期性遍历/读取可观察为全空输出);
//! 2. 数百文件突发:海量创建事件在有限时间内收敛,输出量与输入同阶
//!    (合批有界,不逐条放大)。

use mdreader_lib::watch::{MetadataProbe, SETTLE_WINDOW, WatchAction, WatchEngine};
use notify_debouncer_full::{DebounceEventResult, new_debouncer};
use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

fn setup_workspace(
    file_count: usize,
) -> (PathBuf, tempfile::TempDir, Receiver<DebounceEventResult>) {
    let base = tempfile::tempdir().expect("tempdir");
    let root = base.path().join("ws");
    fs::create_dir_all(&root).unwrap();
    for i in 0..file_count {
        fs::write(root.join(format!("seed-{i}.md")), "# seed").unwrap();
    }
    let (tx, rx) = std::sync::mpsc::channel::<DebounceEventResult>();
    let mut debouncer = new_debouncer(SETTLE_WINDOW, None, tx).expect("debouncer");
    debouncer
        .watch(&root, notify::RecursiveMode::Recursive)
        .expect("watch");
    std::mem::forget(debouncer);

    // 种子文件事件先消化。
    let mut engine = WatchEngine::new(root.clone(), &[], Box::new(MetadataProbe));
    drain(&rx, &mut engine, Duration::from_millis(800));
    (root, base, rx)
}

fn drain(
    rx: &Receiver<DebounceEventResult>,
    engine: &mut WatchEngine,
    window: Duration,
) -> Vec<WatchAction> {
    let deadline = Instant::now() + window;
    let mut actions = Vec::new();
    while Instant::now() < deadline {
        match rx.recv_timeout(SETTLE_WINDOW.min(deadline.saturating_duration_since(Instant::now())))
        {
            Ok(Ok(events)) => {
                let now = Instant::now();
                actions.extend(engine.push_batch(events, now));
            }
            Ok(Err(_)) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                let now = Instant::now();
                actions.extend(engine.tick(now));
            }
            Err(_) => break,
        }
    }
    actions
}

#[test]
fn idle_ten_seconds_produces_zero_actions() {
    let (root, _tmp, rx) = setup_workspace(3);
    let mut engine = WatchEngine::new(root, &[], Box::new(MetadataProbe));

    let started = Instant::now();
    let actions = drain(&rx, &mut engine, Duration::from_secs(10));
    assert!(started.elapsed() >= Duration::from_secs(9));

    // 零动作 = 空闲期间没有任何目录遍历/文件读取产生可观察输出。
    assert!(
        actions.is_empty(),
        "空闲 10 秒必须零动作输出,got {} actions",
        actions.len()
    );
}

#[test]
fn burst_of_hundreds_of_files_converges_bounded() {
    let (root, _tmp, rx) = setup_workspace(0);
    let mut engine = WatchEngine::new(root.clone(), &[], Box::new(MetadataProbe));

    const BURST: usize = 400;
    let started = Instant::now();
    for i in 0..BURST {
        fs::write(root.join(format!("burst-{i}.md")), "# burst").unwrap();
    }
    let actions = drain(&rx, &mut engine, Duration::from_secs(8));

    let mut ids: BTreeSet<String> = BTreeSet::new();
    let mut changed: usize = 0;
    for action in &actions {
        match action {
            WatchAction::Entries(entries) => {
                for entry in entries {
                    ids.insert(entry.id.clone());
                }
            }
            WatchAction::FileChanged(_) => changed += 1,
            _ => {}
        }
    }
    let burst_count = ids.iter().filter(|id| id.starts_with("burst-")).count();

    assert_eq!(burst_count, BURST, "全部突发文件必须在 8 秒内收敛");
    // 管线输出与输入同阶(合批后每条 ≤1 次 FileChanged,不逐事件放大)。
    assert!(
        changed <= BURST,
        "FileChanged 不得超过突发文件数,got {changed}"
    );
    // 事件折叠与合批有界:条目动作量不得超过 600(含祖先/幂等重发余量)。
    assert!(ids.len() <= 600, "条目总量必须有限,got {}", ids.len());
    eprintln!(
        "burst {BURST} files: {} entries, {} changes in {:?}",
        ids.len(),
        changed,
        started.elapsed()
    );
}
