// Scan throughput is asserted against the release build; the gate runs this
// file with `cargo test --release` (see scripts/verify.ps1).
#![cfg(not(debug_assertions))]

mod common;

use common::Fixture;
use mdreader_lib::scan::{ScanBatch, ScanObserver, ScanOptions, ScanWarning, run_scan};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

struct Collector {
    count: usize,
}

impl ScanObserver for Collector {
    fn on_batch(&mut self, batch: ScanBatch) {
        self.count += batch.entries.len();
    }

    fn on_warning(&mut self, _warning: ScanWarning) {}
}

#[test]
fn excluded_large_subtrees_are_never_walked() {
    let fixture = Fixture::new();
    for directory in 0..10 {
        for file in 0..100 {
            fixture.write_str(
                &format!("dir-{directory}/note-{file}.md"),
                "# note\n\ncontent\n",
            );
        }
    }
    for package in 0..200 {
        fixture.write_str(&format!("node_modules/pkg-{package}/readme.md"), "# pkg\n");
    }

    let root = fixture.root();

    let mut collector = Collector { count: 0 };
    let all = run_scan(
        &root,
        &AtomicBool::new(false),
        &mut collector,
        &ScanOptions::default(),
    );
    // root + 10 dir-* + node_modules + 200 pkg-* directories walked.
    assert_eq!(all.directories_scanned, 212);
    assert_eq!(all.files_found, 1200);

    let mut collector = Collector { count: 0 };
    let options = ScanOptions {
        exclude: vec!["(^|/)node_modules(/|$)".to_string()],
    };
    let pruned = run_scan(&root, &AtomicBool::new(false), &mut collector, &options);
    // The excluded subtree is never entered: root + 10 dir-* only.
    assert_eq!(pruned.directories_scanned, 11);
    assert_eq!(pruned.files_found, 1000);
    assert!(collector.count >= 1000);
}

#[test]
fn scans_one_thousand_markdown_files_within_three_seconds() {
    let fixture = Fixture::new();
    for directory in 0..10 {
        for file in 0..100 {
            fixture.write_str(
                &format!("dir-{directory}/note-{file}.md"),
                "# note\n\ncontent\n",
            );
        }
    }

    let root = fixture.root();
    let mut collector = Collector { count: 0 };
    let started = Instant::now();
    let outcome = run_scan(
        &root,
        &AtomicBool::new(false),
        &mut collector,
        &ScanOptions::default(),
    );
    let elapsed = started.elapsed();
    println!("scan 1000 files: {elapsed:?}");

    assert_eq!(outcome.files_found, 1000);
    assert!(collector.count >= 1000);
    assert!(
        elapsed.as_millis() < 3000,
        "scan took {elapsed:?}, expected under 3s (SC-001)"
    );
}
