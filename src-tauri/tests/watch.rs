//! 监听端到端集成测试(任务 5.1):真实文件系统操作 →
//! notify(RDCW) → debouncer → WatchEngine,断言动作流与磁盘最终一致。
//!
//! 运行时无 tauri AppHandle:直接驱动 debouncer 接收端与引擎,事件发射与
//! 前端消费分别在 watch.rs 单测与 vitest 侧覆盖。

use mdreader_lib::watch::{
    ChangeSemantic, MetadataProbe, SETTLE_WINDOW, WatchAction, WatchEngine, rescan_dir_entries,
};
use notify_debouncer_full::{DebounceEventResult, DebouncedEvent, new_debouncer};
use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

const NODE_MODULES_RULE: &str = "(^|/)node_modules(/|$)";

fn collect_all(rx: &Receiver<DebounceEventResult>, window: Duration) -> Vec<Vec<DebouncedEvent>> {
    let deadline = Instant::now() + window;
    let mut out = Vec::new();
    while Instant::now() < deadline {
        match rx.recv_timeout(SETTLE_WINDOW.min(deadline.saturating_duration_since(Instant::now())))
        {
            Ok(Ok(events)) => out.push(events),
            Ok(Err(_)) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            Err(_) => break,
        }
    }
    out
}

fn drive(
    rx: &Receiver<DebounceEventResult>,
    engine: &mut WatchEngine,
    window: Duration,
) -> Vec<WatchAction> {
    let deadline = Instant::now() + window;
    let mut actions = Vec::new();
    while Instant::now() < deadline {
        match rx.recv_timeout(SETTLE_WINDOW) {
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

fn entries_ids(actions: &[WatchAction]) -> BTreeSet<String> {
    actions
        .iter()
        .flat_map(|a| match a {
            WatchAction::Entries(entries) => entries.iter().map(|e| e.id.clone()).collect(),
            _ => Vec::new(),
        })
        .collect()
}

fn deletions(actions: &[WatchAction]) -> BTreeSet<String> {
    actions
        .iter()
        .flat_map(|a| match a {
            WatchAction::Deletes(paths) => paths.to_vec(),
            _ => Vec::new(),
        })
        .collect()
}

fn renames(actions: &[WatchAction]) -> BTreeSet<(String, String)> {
    actions
        .iter()
        .flat_map(|a| match a {
            WatchAction::Renames(pairs) => pairs.to_vec(),
            _ => Vec::new(),
        })
        .collect()
}

fn changes(actions: &[WatchAction]) -> BTreeSet<(String, ChangeSemantic)> {
    actions
        .iter()
        .flat_map(|a| match a {
            WatchAction::FileChanged(c) => {
                vec![(c.relative_path.clone(), c.semantic)]
            }
            _ => Vec::new(),
        })
        .collect()
}

struct Fixture {
    root: PathBuf,
    outside: PathBuf,
    /// TempDir 句柄须活到测试结束,目录才不会被提前删除。
    _tmp: tempfile::TempDir,
}

fn setup() -> (Fixture, Receiver<DebounceEventResult>) {
    let base = tempfile::tempdir().expect("tempdir");
    let root = base.path().join("ws");
    let outside = base.path().join("outside");
    fs::create_dir_all(outside.join("incoming")).unwrap();
    fs::create_dir_all(root.join("docs")).unwrap();
    fs::write(root.join("docs/keep.md"), "# keep").unwrap();

    let (tx, rx) = std::sync::mpsc::channel::<DebounceEventResult>();
    let mut debouncer = new_debouncer(Duration::from_millis(200), None, tx).expect("debouncer");
    debouncer
        .watch(&root, notify::RecursiveMode::Recursive)
        .expect("watch");
    // debouncer 在测试进程存活期间保持监听(泄漏是刻意的,避免 Drop 停表)。
    std::mem::forget(debouncer);

    // 初始文件事件先消化,避免污染断言。
    let mut engine = WatchEngine::new(
        root.clone(),
        &[NODE_MODULES_RULE.to_string()],
        Box::new(MetadataProbe),
    );
    let _ = drive(&rx, &mut engine, Duration::from_millis(600));

    (
        Fixture {
            root,
            outside,
            _tmp: base,
        },
        rx,
    )
}

#[test]
fn real_fs_operations_converge_with_disk() {
    let (fix, rx) = setup();
    let mut engine = WatchEngine::new(
        fix.root.clone(),
        &[NODE_MODULES_RULE.to_string()],
        Box::new(MetadataProbe),
    );

    // 1) 新建文档 → 树增补 + 分析管线(Created)
    fs::write(fix.root.join("new.md"), "# new").unwrap();
    let actions = drive(&rx, &mut engine, Duration::from_millis(900));
    assert!(
        entries_ids(&actions).contains("new.md"),
        "新建文档必须产生树增补,got: {:?}",
        entries_ids(&actions)
    );
    assert!(changes(&actions).contains(&("new.md".to_string(), ChangeSemantic::Created)));

    // 2) 内容修改 → 管线 Modified(树幂等)
    fs::write(fix.root.join("new.md"), "# new v2").unwrap();
    let actions = drive(&rx, &mut engine, Duration::from_millis(900));
    assert!(changes(&actions).contains(&("new.md".to_string(), ChangeSemantic::Modified)));

    // 3) 改名 → Renames 路径对
    fs::rename(fix.root.join("new.md"), fix.root.join("renamed.md")).unwrap();
    let actions = drive(&rx, &mut engine, Duration::from_millis(900));
    assert!(
        renames(&actions).contains(&("new.md".to_string(), "renamed.md".to_string())),
        "改名必须产生路径对,got: {:?}",
        renames(&actions)
    );

    // 4) 删除 → Deletes(沉降后交付)
    fs::remove_file(fix.root.join("renamed.md")).unwrap();
    let actions = drive(&rx, &mut engine, Duration::from_millis(1200));
    assert!(
        deletions(&actions).contains("renamed.md"),
        "删除必须最终交付,got: {:?}",
        deletions(&actions)
    );

    // 5) 目录改名 → Renames(前缀重映射交给前端)
    fs::rename(fix.root.join("docs"), fix.root.join("notes")).unwrap();
    let actions = drive(&rx, &mut engine, Duration::from_millis(900));
    assert!(
        renames(&actions).contains(&("docs".to_string(), "notes".to_string())),
        "目录改名必须产生路径对,got: {:?}",
        renames(&actions)
    );

    // 6) 非文档扩展名与排除目录不产生任何与其有关的动作
    fs::write(fix.root.join("a.txt"), "x").unwrap();
    fs::create_dir_all(fix.root.join("node_modules")).unwrap();
    fs::write(fix.root.join("node_modules/x.md"), "# x").unwrap();
    let actions = drive(&rx, &mut engine, Duration::from_millis(900));
    let leaked = || {
        actions.iter().any(|a| match a {
            WatchAction::Entries(entries) => entries
                .iter()
                .any(|e| e.id.starts_with("node_modules") || e.id.ends_with("a.txt")),
            WatchAction::Deletes(paths) => paths
                .iter()
                .any(|p| p.starts_with("node_modules") || p == "a.txt"),
            WatchAction::Renames(pairs) => pairs
                .iter()
                .any(|(f, t)| f.starts_with("node_modules") || t.starts_with("node_modules")),
            WatchAction::FileChanged(c) => c.relative_path.starts_with("node_modules"),
            _ => false,
        })
    };
    assert!(
        !leaked(),
        "非文档与排除路径必须零相关动作,got: {:?}",
        actions
    );

    // 7) 整体移入目录(同卷,子项不逐条上报)→ 定向重扫发现全部文档
    fs::write(fix.outside.join("incoming/inner.md"), "# in").unwrap();
    fs::rename(fix.outside.join("incoming"), fix.root.join("incoming")).unwrap();
    let actions = drive(&rx, &mut engine, Duration::from_millis(1200));
    let rescanned = actions
        .iter()
        .filter_map(|a| match a {
            WatchAction::RescanDir(dir) => Some(dir),
            _ => None,
        })
        .collect::<Vec<_>>();
    if rescanned.contains(&&fix.root.join("incoming")) {
        let prefixed = rescan_dir_entries(&fix.root.join("incoming"), "incoming");
        let ids: BTreeSet<String> = prefixed.iter().map(|e| e.id.clone()).collect();
        assert!(
            ids.contains("incoming/inner.md"),
            "定点重扫必须发现移入文档,got: {:?}",
            ids
        );
    } else {
        // RDCW 若逐条报事件,树增补直接出现同样可接受。
        assert!(
            entries_ids(&actions).contains("incoming/inner.md"),
            "移入目录的文档必须以重扫或显式条目被发现,got actions: {:?}",
            actions
        );
    }
}

#[test]
fn changes_during_scan_are_replayed_after_finish() {
    // D6 契约:扫描进行期间的事件整体缓冲,扫描结束后按序入引擎对账。
    let (fix, rx) = setup();
    fs::write(fix.root.join("during.md"), "# during").unwrap();

    // 模拟"扫描进行中":先收走全部事件不喂引擎。
    let buffered = collect_all(&rx, Duration::from_millis(800));
    assert!(!buffered.is_empty(), "扫描期间应有事件进缓冲");

    // 扫描结束:缓冲入引擎 → 树必须收敛出 during.md。
    let mut engine = WatchEngine::new(
        fix.root.clone(),
        &[NODE_MODULES_RULE.to_string()],
        Box::new(MetadataProbe),
    );
    let now = Instant::now();
    let mut actions = Vec::new();
    for batch in buffered {
        actions.extend(engine.push_batch(batch, now));
    }
    assert!(
        entries_ids(&actions).contains("during.md"),
        "扫描期间变更不得丢失,got: {:?}",
        entries_ids(&actions)
    );

    // 之后正常事件流继续工作。
    fs::write(fix.root.join("after.md"), "# after").unwrap();
    let actions = drive(&rx, &mut engine, Duration::from_millis(900));
    assert!(entries_ids(&actions).contains("after.md"));
}

#[test]
fn rescan_dir_entries_produces_prefixed_workspace_coordinates() {
    // 任务 2.4 的真实路径复核:run_scan 子树 + 前缀映射 = 工作区坐标系。
    let base = tempfile::tempdir().unwrap();
    let root = base.path().join("ws");
    fs::create_dir_all(root.join("a/incoming")).unwrap();
    fs::write(root.join("a/incoming/x.md"), "# x").unwrap();
    let prefixed = rescan_dir_entries(&root.join("a/incoming"), "a/incoming");
    let ids: BTreeSet<String> = prefixed.iter().map(|e| e.id.clone()).collect();
    assert!(ids.contains("a"), "必须补发祖先目录节点");
    assert!(ids.contains("a/incoming"), "必须补发新目录节点");
    assert!(ids.contains("a/incoming/x.md"), "子树条目必须带完整前缀");
    let file = prefixed.iter().find(|e| e.id == "a/incoming/x.md").unwrap();
    assert_eq!(file.parent_id.as_deref(), Some("a/incoming"));
}
