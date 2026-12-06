mod common;

use common::Fixture;
use mdreader_lib::scan::{
    ScanBatch, ScanObserver, ScanWarning, TreeEntry, TreeEntryKind, run_scan,
};
use std::collections::HashSet;
use std::sync::atomic::AtomicBool;

struct Collector {
    entries: Vec<TreeEntry>,
    warnings: Vec<ScanWarning>,
}

impl ScanObserver for Collector {
    fn on_batch(&mut self, batch: ScanBatch) {
        self.entries.extend(batch.entries);
    }

    fn on_warning(&mut self, warning: ScanWarning) {
        self.warnings.push(warning);
    }
}

fn collect(
    fixture: &Fixture,
) -> (
    Vec<TreeEntry>,
    Vec<ScanWarning>,
    mdreader_lib::scan::ScanOutcome,
) {
    let mut collector = Collector {
        entries: Vec::new(),
        warnings: Vec::new(),
    };
    let outcome = run_scan(&fixture.root(), &AtomicBool::new(false), &mut collector);
    (collector.entries, collector.warnings, outcome)
}

fn fixture_tree() -> Fixture {
    let fixture = Fixture::new();
    fixture.write_str("README.md", "# readme");
    fixture.write_str("guide/intro.md", "# intro");
    fixture.write_str("guide/advanced.markdown", "# advanced");
    fixture.write_str("guide/notes.txt", "not markdown");
    fixture.write_str("UPPER.MD", "# upper");
    fixture.write_str(".hidden/secret.md", "# hidden");
    fixture.write_str(".draft.md", "# draft");
    fixture.write_str("page.html", "<h1>page</h1>");
    fixture.write_str("openspec/config.yaml", "schema: spec-driven");
    fixture.write_str("notes/settings.YML", "key: value");
    fixture.mkdir("notes/empty-dir");
    fixture
}

#[test]
fn finds_only_content_files_case_insensitively() {
    let fixture = fixture_tree();
    let (entries, warnings, outcome) = collect(&fixture);

    assert!(warnings.is_empty());
    assert_eq!(outcome.files_found, 8);
    assert!(!outcome.cancelled);

    let ids: HashSet<&str> = entries.iter().map(|entry| entry.id.as_str()).collect();
    assert!(ids.contains("README.md"));
    assert!(ids.contains("guide"));
    assert!(ids.contains("guide/intro.md"));
    assert!(ids.contains("guide/advanced.markdown"));
    assert!(ids.contains("UPPER.MD"));
    assert!(ids.contains(".hidden"));
    assert!(ids.contains(".hidden/secret.md"));
    assert!(ids.contains(".draft.md"));
    assert!(ids.contains("openspec"));
    assert!(ids.contains("openspec/config.yaml"));
    assert!(ids.contains("notes"));
    assert!(ids.contains("notes/settings.YML"));
    assert!(!ids.contains("guide/notes.txt"));
    assert!(!ids.contains("page.html"));
    assert!(!ids.contains("notes/empty-dir"));
}

#[test]
fn scans_hidden_directories_such_as_claude() {
    let fixture = Fixture::new();
    fixture.write_str(".claude/skills/demo/SKILL.md", "# skill");
    fixture.write_str(".claude/settings.json", "{}");

    let (entries, warnings, outcome) = collect(&fixture);

    assert!(warnings.is_empty());
    assert_eq!(outcome.files_found, 1);
    let ids: HashSet<&str> = entries.iter().map(|entry| entry.id.as_str()).collect();
    for expected in [
        ".claude",
        ".claude/skills",
        ".claude/skills/demo",
        ".claude/skills/demo/SKILL.md",
    ] {
        assert!(ids.contains(expected), "missing {expected}");
    }
}

#[test]
fn emits_directories_once_with_correct_parents() {
    let fixture = fixture_tree();
    let (entries, _warnings, _outcome) = collect(&fixture);

    let guide_rows: Vec<&TreeEntry> = entries.iter().filter(|entry| entry.id == "guide").collect();
    assert_eq!(
        guide_rows.len(),
        1,
        "ancestor directories must be deduplicated"
    );
    let guide = guide_rows[0];
    assert_eq!(guide.kind, TreeEntryKind::Directory);
    assert_eq!(guide.parent_id, None);
    assert_eq!(guide.name, "guide");
    assert_eq!(guide.relative_path, "guide");

    let intro = entries
        .iter()
        .find(|entry| entry.id == "guide/intro.md")
        .unwrap();
    assert_eq!(intro.kind, TreeEntryKind::File);
    assert_eq!(intro.parent_id.as_deref(), Some("guide"));
    assert_eq!(intro.name, "intro.md");
}

#[test]
fn honours_a_pre_set_cancel_flag() {
    let fixture = fixture_tree();
    let mut collector = Collector {
        entries: Vec::new(),
        warnings: Vec::new(),
    };
    let outcome = run_scan(&fixture.root(), &AtomicBool::new(true), &mut collector);
    assert!(outcome.cancelled);
    assert_eq!(outcome.files_found, 0);
    assert!(collector.entries.is_empty());
}

#[cfg(windows)]
#[test]
fn skips_symlinked_markdown_files() {
    use std::os::windows::fs::symlink_file;

    let fixture = Fixture::new();
    let outside = Fixture::new();
    fixture.write_str("real.md", "# real");
    let target = outside.write_str("target.md", "# target");
    let link = fixture.path().join("linked.md");
    if symlink_file(&target, &link).is_err() {
        eprintln!("skipping: cannot create symlink in this environment");
        return;
    }

    let (entries, _warnings, outcome) = collect(&fixture);
    assert_eq!(outcome.files_found, 1);
    assert!(entries.iter().all(|entry| entry.id != "linked.md"));
}

#[test]
fn reports_warnings_for_an_unreadable_root_without_panicking() {
    let fixture = Fixture::new();
    let missing = fixture.path().join("does-not-exist");
    let mut collector = Collector {
        entries: Vec::new(),
        warnings: Vec::new(),
    };
    let outcome = run_scan(&missing, &AtomicBool::new(false), &mut collector);
    assert!(!outcome.cancelled);
    assert_eq!(outcome.files_found, 0);
    assert!(!collector.warnings.is_empty());
    assert_eq!(outcome.warnings.len(), collector.warnings.len());
}
