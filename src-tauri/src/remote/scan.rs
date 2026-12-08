//! 远程递归扫描:与本地扫描相同的收集规则与事件语义
//! (workspace-scanning:隐藏目录纳入、排除规则剪枝、符号链接跳过、
//! 不可读目录产生警告继续、按 200 条分批流式交付)。
//!
//! 目录列举按并发上限流水线化(设计 D5),单个目录的失败按警告处理;
//! 传输层错误(连接中断/超时)视为致命,由命令层发 failed 事件。

use std::collections::{BTreeSet, VecDeque};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use futures::StreamExt;
use russh_sftp::client::SftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::StatusCode;

use crate::error::{AppError, ErrorCode};
use crate::scan::{
    BATCH_SIZE, ScanBatch, ScanObserver, ScanOptions, ScanWarning, TreeEntry, TreeEntryKind,
    compile_exclude_patterns, parent_id_of,
};
use crate::security::path_guard::is_content_extension;

/// 单个扫描的目录并发上限(design D5/D7:高 RTT 下由并发换吞吐)。
pub const REMOTE_SCAN_CONCURRENCY: usize = 64;

#[derive(Debug, Default)]
pub struct RemoteScanOutcome {
    pub directories_scanned: u64,
    pub files_found: u64,
    pub warnings: Vec<ScanWarning>,
    pub cancelled: bool,
    /// 传输层失败:扫描立即终止,由命令层上报 failed。
    pub failure: Option<AppError>,
}

fn remote_child(dir: &str, name: &str) -> String {
    if dir == "/" {
        format!("/{name}")
    } else {
        format!("{dir}/{name}")
    }
}

fn relative_of(root: &str, path: &str) -> Option<String> {
    if path == root {
        return Some(String::new());
    }
    if root == "/" {
        return path.strip_prefix('/').map(str::to_string);
    }
    path.strip_prefix(&format!("{root}/")).map(str::to_string)
}

fn push_remote_ancestor_directories(
    relative: &str,
    emitted: &mut BTreeSet<String>,
    batch: &mut Vec<TreeEntry>,
) {
    let names: Vec<&str> = relative.split('/').collect();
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
            batch.push(TreeEntry {
                id: id.clone(),
                parent_id: if index == 0 {
                    None
                } else {
                    Some(ancestors[index - 1].clone())
                },
                kind: TreeEntryKind::Directory,
                name: names[index].to_string(),
                relative_path: id.clone(),
            });
        }
    }
}

fn flush_batch(
    observer: &mut dyn ScanObserver,
    batch: &mut Vec<TreeEntry>,
    outcome: &RemoteScanOutcome,
) {
    if batch.is_empty() {
        return;
    }
    observer.on_batch(ScanBatch {
        entries: std::mem::take(batch),
        directories_scanned: outcome.directories_scanned,
        files_found: outcome.files_found,
    });
}

enum DirectoryError {
    Warning(ScanWarning),
    Fatal(AppError),
}

fn classify_directory_error(dir: &str, root: &str, error: SftpError) -> DirectoryError {
    match &error {
        SftpError::Status(status) => {
            let reason = match status.status_code {
                StatusCode::PermissionDenied => "permission_denied",
                StatusCode::NoSuchFile => "not_found",
                _ => "io_error",
            };
            DirectoryError::Warning(ScanWarning {
                path: relative_of(root, dir).unwrap_or_else(|| dir.to_string()),
                reason: reason.to_string(),
            })
        }
        // 传输层错误意味着连接已不可用:整次扫描失败,由上层发 failed。
        _ => DirectoryError::Fatal(AppError::new(
            ErrorCode::ConnectionFailed,
            format!("远程扫描连接中断：{error}"),
        )),
    }
}

async fn wait_for_cancel(cancel: &AtomicBool) {
    while !cancel.load(Ordering::Relaxed) {
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
}

/// 扫描 `root`(规范化远程绝对路径);`sftp` 会话须在扫描期间保持存活。
pub async fn run_remote_scan(
    sftp: &SftpSession,
    root: &str,
    cancel: &AtomicBool,
    observer: &mut (dyn ScanObserver + Send),
    options: &ScanOptions,
) -> RemoteScanOutcome {
    let mut outcome = RemoteScanOutcome::default();
    let mut batch: Vec<TreeEntry> = Vec::new();
    let mut emitted_directories: BTreeSet<String> = BTreeSet::new();
    let exclude = compile_exclude_patterns(&options.exclude);
    let mut queue: VecDeque<String> = VecDeque::from([root.to_string()]);

    while !queue.is_empty() {
        if cancel.load(Ordering::Relaxed) {
            outcome.cancelled = true;
            break;
        }

        let take = queue.len().min(REMOTE_SCAN_CONCURRENCY);
        let wave: Vec<String> = queue.drain(..take).collect();
        let listings = futures::stream::iter(wave.into_iter().map(|dir| async move {
            let listing = sftp.read_dir(dir.as_str()).await.map(|entries| {
                entries
                    .map(|entry| (entry.file_name(), entry.metadata()))
                    .collect::<Vec<_>>()
            });
            (dir, listing)
        }))
        .buffer_unordered(REMOTE_SCAN_CONCURRENCY);

        let results = tokio::select! {
            collected = listings.collect::<Vec<_>>() => collected,
            _ = wait_for_cancel(cancel) => {
                outcome.cancelled = true;
                break;
            }
        };

        for (dir, listing) in results {
            outcome.directories_scanned += 1;
            match listing {
                Ok(entries) => {
                    for (name, attributes) in entries {
                        // 与本地一致:符号链接一律跳过(不追踪、不报告)。
                        if attributes.is_symlink() {
                            continue;
                        }
                        let child = remote_child(&dir, &name);
                        let Some(relative) = relative_of(root, &child) else {
                            continue;
                        };
                        if attributes.is_dir() {
                            // 排除规则按相对路径做子树剪枝(大小写不敏感)。
                            if !relative.is_empty()
                                && exclude.iter().any(|pattern| pattern.is_match(&relative))
                            {
                                continue;
                            }
                            queue.push_back(child);
                            continue;
                        }
                        if !attributes.is_regular() {
                            continue;
                        }
                        if !is_content_extension(Path::new(&name)) {
                            continue;
                        }

                        outcome.files_found += 1;
                        push_remote_ancestor_directories(
                            &relative,
                            &mut emitted_directories,
                            &mut batch,
                        );
                        batch.push(TreeEntry {
                            parent_id: parent_id_of(&relative),
                            kind: TreeEntryKind::File,
                            name,
                            relative_path: relative.clone(),
                            id: relative,
                        });
                        if batch.len() >= BATCH_SIZE {
                            flush_batch(observer, &mut batch, &outcome);
                        }
                    }
                }
                Err(error) => match classify_directory_error(&dir, root, error) {
                    DirectoryError::Warning(warning) => {
                        outcome.warnings.push(warning.clone());
                        observer.on_warning(warning);
                    }
                    DirectoryError::Fatal(error) => {
                        outcome.failure = Some(error);
                        flush_batch(observer, &mut batch, &outcome);
                        return outcome;
                    }
                },
            }

            if cancel.load(Ordering::Relaxed) {
                outcome.cancelled = true;
                flush_batch(observer, &mut batch, &outcome);
                return outcome;
            }
        }
    }

    flush_batch(observer, &mut batch, &outcome);
    outcome
}
