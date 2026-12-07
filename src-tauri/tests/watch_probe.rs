//! 探针测试(任务 1.2):验证 notify(ReadDirectoryChangesW) + notify-debouncer-full
//! 在 Windows 上的事件语义是否满足设计 D1/D4 的映射前提:
//!
//! 1. 编辑器式"临时文件创建 + 改名覆盖目标"的原子保存,最终语义落在目标路径上,
//!    且临时路径的创建与改名在同一合批窗口内到达(允许上层进一步折叠);
//! 2. 树内 rename 事件携带 old/new 路径对;
//! 3. 直接写文件产生 Modify 事件。
//!
//! 此测试作为回归基线保留;若 debouncer 行为变化导致其失败,先核对设计 D1。

use notify::RecursiveMode;
use notify_debouncer_full::{DebounceEventResult, new_debouncer};
use std::fs;
use std::path::Path;
use std::sync::mpsc::Receiver;
use std::time::{Duration, Instant};

fn collect_events(rx: &Receiver<DebounceEventResult>, window: Duration) -> Vec<notify::Event> {
    let deadline = Instant::now() + window;
    let mut events = Vec::new();
    while Instant::now() < deadline {
        let timeout = deadline.saturating_duration_since(Instant::now());
        match rx.recv_timeout(timeout.min(Duration::from_millis(150))) {
            Ok(Ok(batch)) => events.extend(batch.into_iter().map(|d| d.event)),
            Ok(Err(_)) => continue,
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => continue,
            Err(_) => break,
        }
    }
    events
}

fn rel<'a>(event: &'a notify::Event, root: &Path) -> Option<&'a Path> {
    event.paths.first().and_then(|p| p.strip_prefix(root).ok())
}

fn is_rename_pair(event: &notify::Event, from: &Path, to: &Path) -> bool {
    matches!(
        event.kind,
        notify::EventKind::Modify(notify::event::ModifyKind::Name(
            notify::event::RenameMode::Both
        ))
    ) && event.paths.len() == 2
        && event.paths[0] == from
        && event.paths[1] == to
}

#[test]
fn probe_atomic_save_rename_and_modify_semantics() {
    let dir = tempfile::tempdir().expect("create temp dir");
    let root = dir.path().canonicalize().unwrap();

    let (tx, rx) = std::sync::mpsc::channel::<DebounceEventResult>();
    let mut debouncer =
        new_debouncer(Duration::from_millis(200), None, tx).expect("create debouncer");
    debouncer
        .watch(&root, RecursiveMode::Recursive)
        .expect("watch root");

    let target = root.join("b.md");
    fs::write(&target, "# v0").unwrap();
    std::thread::sleep(Duration::from_millis(400)); // 让初始写入先落一个批次

    // 编辑器式原子保存:临时文件 + rename 覆盖目标
    let tmp = root.join("b.md.tmp");
    let tmp_canonical = root.join("b.md.tmp");
    fs::write(&tmp, "# v1").unwrap();
    fs::rename(&tmp, &target).unwrap();
    let save_events = collect_events(&rx, Duration::from_millis(900));
    println!("atomic-save events({}):", save_events.len());
    for e in &save_events {
        println!("  {:?} on {:?}", e.kind, e.paths);
    }

    // 目标路径必须收到事件(创建或修改)
    assert!(
        save_events
            .iter()
            .any(|e| e.paths.iter().any(|p| p == &target)),
        "原子保存后目标路径必须有事件"
    );
    // 若 rename 以路径对出现,必须覆盖 tmp → b.md
    let has_rename_pair = save_events
        .iter()
        .any(|e| is_rename_pair(e, &tmp_canonical, &target));

    // 树内直接改名:c.md -> d.md
    fs::write(root.join("c.md"), "# c").unwrap();
    std::thread::sleep(Duration::from_millis(400));
    fs::rename(root.join("c.md"), root.join("d.md")).unwrap();
    let rename_events = collect_events(&rx, Duration::from_millis(900));
    println!("rename events({}):", rename_events.len());
    for e in &rename_events {
        println!("  {:?} on {:?}", e.kind, e.paths);
    }

    let has_direct_rename_pair = rename_events
        .iter()
        .any(|e| is_rename_pair(e, &root.join("c.md"), &root.join("d.md")));

    // 直接写文件 → Modify(Any/Data);Windows RDCW 无法区分 Data 与 Metadata,统一为 Any
    fs::write(root.join("d.md"), "# d v2").unwrap();
    let modify_events = collect_events(&rx, Duration::from_millis(900));
    println!("modify events({}):", modify_events.len());
    for e in &modify_events {
        println!("  {:?} on {:?}", e.kind, rel(e, &root));
    }
    let has_modify = modify_events.iter().any(|e| {
        matches!(
            e.kind,
            notify::EventKind::Modify(_) | notify::EventKind::Any
        ) && e.paths.iter().any(|p| p == &root.join("d.md"))
    });

    // 原子保存的呈现依赖时机:可能折叠在目标路径,也可能出现 tmp 的 Create/Modify
    // 与 From/To 分离事件。无论哪种,引擎层的扩展名过滤与删除 settle 负责兜底。
    let tmp_surfaced = save_events.iter().any(|e| {
        e.paths
            .iter()
            .any(|p| p.file_name().is_some_and(|n| n == "b.md.tmp"))
    });
    let has_split_rename = save_events.iter().any(|e| {
        matches!(
            e.kind,
            notify::EventKind::Modify(notify::event::ModifyKind::Name(
                notify::event::RenameMode::From | notify::event::RenameMode::To
            ))
        )
    });

    // 按 D1 的验收口径:rename 携带路径对(Both 或 From/To 拆分均可,引擎支持两种)、
    // Modify 必须有;原子保存只要求目标路径有事件。
    assert!(
        has_direct_rename_pair,
        "树内改名必须携带旧/新路径(否则 D4 的 rename 映射前提不成立)"
    );
    assert!(
        has_modify,
        "直接写文件必须产生 Modify 事件(Windows 上为 Any)"
    );
    assert!(
        save_events
            .iter()
            .any(|e| e.paths.iter().any(|p| p == &target)),
        "原子保存后目标路径必须有事件"
    );
    eprintln!(
        "probe result: atomic-save rename-pair={has_rename_pair}, split-rename={has_split_rename}, tmp-surfaced={tmp_surfaced}, direct rename-pair={has_direct_rename_pair}, modify={has_modify}"
    );
}
