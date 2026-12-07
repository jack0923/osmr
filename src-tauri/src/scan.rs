//! Recursive workspace scan.
//!
//! Only `.md` / `.markdown` / `.yml` / `.yaml` regular files are collected.
//! Every directory is visited, including hidden ones (leading `.`, e.g.
//! `.claude`); symbolic links are skipped, unreadable directories are
//! reported as warnings and do not abort the scan, and results are streamed
//! to an observer in batches so the UI can render incrementally.

use crate::security::path_guard::{is_content_extension, path_to_slash};
use regex::{Regex, RegexBuilder};
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::{Component, Path};
use std::sync::atomic::{AtomicBool, Ordering};
use walkdir::{DirEntry, WalkDir};

/// Entries per incremental IPC batch.
pub const BATCH_SIZE: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TreeEntryKind {
    Directory,
    File,
}

/// Wire DTO for a tree node (`hasMarkdown` is computed by the frontend).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeEntry {
    pub id: String,
    pub parent_id: Option<String>,
    pub kind: TreeEntryKind,
    pub name: String,
    pub relative_path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanWarning {
    pub path: String,
    pub reason: String,
}

#[derive(Debug, Clone)]
pub struct ScanBatch {
    pub entries: Vec<TreeEntry>,
    pub directories_scanned: u64,
    pub files_found: u64,
}

/// Receives incremental scan output.
pub trait ScanObserver {
    fn on_batch(&mut self, batch: ScanBatch);
    fn on_warning(&mut self, warning: ScanWarning);
}

/// Hard limits for exclude patterns arriving from the frontend (untrusted input).
pub const MAX_EXCLUDE_PATTERNS: usize = 200;
pub const MAX_PATTERN_LENGTH: usize = 512;

/// Per-scan options. Exclude patterns are regex strings (see
/// `compile_exclude_patterns`); the scanner itself holds no policy.
#[derive(Debug, Default, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanOptions {
    pub exclude: Vec<String>,
}

/// Compile exclude patterns defensively: entries beyond the count cap or the
/// length cap are ignored, as are entries that fail to compile. Matching is
/// case-insensitive by design (workspace-scanning spec).
pub fn compile_exclude_patterns(patterns: &[String]) -> Vec<Regex> {
    patterns
        .iter()
        .take(MAX_EXCLUDE_PATTERNS)
        .filter(|pattern| pattern.len() <= MAX_PATTERN_LENGTH)
        .filter_map(|pattern| {
            RegexBuilder::new(pattern)
                .case_insensitive(true)
                .build()
                .ok()
        })
        .collect()
}

#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanOutcome {
    pub directories_scanned: u64,
    pub files_found: u64,
    pub warnings: Vec<ScanWarning>,
    pub cancelled: bool,
}

/// True for entries the scanner may descend into / report.
///
/// Hidden directories (e.g. `.claude`) are part of the workspace and must be
/// scanned unless an exclusion rule matches their relative path; symlinks are
/// always skipped. Returning false for a directory prunes its whole subtree.
fn should_visit(entry: &DirEntry, root: &Path, exclude: &[Regex]) -> bool {
    // Never filter out the workspace root itself.
    if entry.depth() == 0 {
        return true;
    }
    if entry.file_type().is_symlink() {
        return false;
    }
    let Ok(relative) = entry.path().strip_prefix(root) else {
        return false;
    };
    let slash_path = path_to_slash(relative);
    !exclude.iter().any(|pattern| pattern.is_match(&slash_path))
}

fn warning_reason(error: &walkdir::Error) -> String {
    match error.io_error().map(std::io::Error::kind) {
        Some(std::io::ErrorKind::PermissionDenied) => "permission_denied".to_string(),
        Some(std::io::ErrorKind::NotFound) => "not_found".to_string(),
        Some(_) => "io_error".to_string(),
        None => "walk_error".to_string(),
    }
}

/// Emit directory entries for every ancestor of `relative` that has not been
/// emitted yet. The file itself is pushed by the caller.
pub(crate) fn push_ancestor_directories(
    relative: &Path,
    emitted: &mut BTreeSet<String>,
    batch: &mut Vec<TreeEntry>,
) {
    let names: Vec<String> = relative
        .components()
        .filter_map(|component| match component {
            Component::Normal(name) => Some(name.to_string_lossy().into_owned()),
            _ => None,
        })
        .collect();
    if names.len() < 2 {
        return;
    }
    let mut ancestors: Vec<String> = Vec::with_capacity(names.len() - 1);
    let mut accumulated = String::new();
    for name in &names[..names.len() - 1] {
        if !accumulated.is_empty() {
            accumulated.push('/');
        }
        accumulated.push_str(name);
        ancestors.push(accumulated.clone());
    }
    for (index, id) in ancestors.iter().enumerate() {
        if emitted.insert(id.clone()) {
            let parent_id = if index == 0 {
                None
            } else {
                Some(ancestors[index - 1].clone())
            };
            batch.push(TreeEntry {
                id: id.clone(),
                parent_id,
                kind: TreeEntryKind::Directory,
                name: names[index].clone(),
                relative_path: id.clone(),
            });
        }
    }
}

pub(crate) fn parent_id_of(relative: &str) -> Option<String> {
    relative
        .rsplit_once('/')
        .map(|(parent, _)| parent.to_string())
}

fn flush_batch(observer: &mut dyn ScanObserver, batch: &mut Vec<TreeEntry>, outcome: &ScanOutcome) {
    if batch.is_empty() {
        return;
    }
    observer.on_batch(ScanBatch {
        entries: std::mem::take(batch),
        directories_scanned: outcome.directories_scanned,
        files_found: outcome.files_found,
    });
}

/// Walk `root` (which must be an existing directory) and stream Markdown
/// entries to `observer`. Checks `cancel` between entries. Exclude patterns
/// from `options` are compiled once and applied as subtree pruning.
pub fn run_scan(
    root: &Path,
    cancel: &AtomicBool,
    observer: &mut dyn ScanObserver,
    options: &ScanOptions,
) -> ScanOutcome {
    let mut outcome = ScanOutcome::default();
    let mut batch: Vec<TreeEntry> = Vec::new();
    let mut emitted_directories: BTreeSet<String> = BTreeSet::new();

    let exclude = compile_exclude_patterns(&options.exclude);
    let walker = WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|entry| should_visit(entry, root, &exclude));

    for entry in walker {
        if cancel.load(Ordering::Relaxed) {
            outcome.cancelled = true;
            break;
        }

        match entry {
            Ok(entry) => {
                if entry.depth() == 0 {
                    outcome.directories_scanned += 1;
                    continue;
                }
                let file_type = entry.file_type();
                if file_type.is_dir() {
                    outcome.directories_scanned += 1;
                    continue;
                }
                if !file_type.is_file() || !is_content_extension(entry.path()) {
                    continue;
                }

                outcome.files_found += 1;
                let Ok(relative) = entry.path().strip_prefix(root) else {
                    continue;
                };
                push_ancestor_directories(relative, &mut emitted_directories, &mut batch);

                let id = path_to_slash(relative);
                batch.push(TreeEntry {
                    parent_id: parent_id_of(&id),
                    kind: TreeEntryKind::File,
                    name: entry.file_name().to_string_lossy().to_string(),
                    relative_path: id.clone(),
                    id,
                });

                if batch.len() >= BATCH_SIZE {
                    flush_batch(observer, &mut batch, &outcome);
                }
            }
            Err(error) => {
                let warning = ScanWarning {
                    path: error.path().map(path_to_slash).unwrap_or_default(),
                    reason: warning_reason(&error),
                };
                outcome.warnings.push(warning.clone());
                observer.on_warning(warning);
            }
        }
    }

    flush_batch(observer, &mut batch, &outcome);
    outcome
}

#[cfg(test)]
mod tests {
    use super::{MAX_EXCLUDE_PATTERNS, MAX_PATTERN_LENGTH, compile_exclude_patterns};

    fn patterns(entries: Vec<&str>) -> Vec<String> {
        entries.into_iter().map(str::to_string).collect()
    }

    #[test]
    fn compiles_valid_patterns_case_insensitively() {
        let matchers = compile_exclude_patterns(&patterns(vec!["(^|/)node_modules(/|$)"]));
        assert_eq!(matchers.len(), 1);
        assert!(matchers[0].is_match("node_modules"));
        assert!(matchers[0].is_match("a/b/Node_Modules"));
        assert!(!matchers[0].is_match("docs/node_modules.md"));
        assert!(!matchers[0].is_match("my_node_modules"));
    }

    #[test]
    fn drops_invalid_patterns() {
        let matchers = compile_exclude_patterns(&patterns(vec!["("]));
        assert!(matchers.is_empty());
    }

    #[test]
    fn drops_over_length_and_over_count_patterns() {
        let long = "a".repeat(MAX_PATTERN_LENGTH + 1);
        let entries: Vec<String> = std::iter::repeat_with(|| "(^|/)target(/|$)".to_string())
            .take(MAX_EXCLUDE_PATTERNS + 5)
            .collect();
        let mut mixed = vec![long.clone()];
        mixed.extend(entries);

        let matchers = compile_exclude_patterns(&mixed);
        // Count cap applies to input entries: the first 200 include the
        // over-length entry (dropped), so 199 compile; the rest are ignored.
        assert_eq!(matchers.len(), MAX_EXCLUDE_PATTERNS - 1);
    }
}
