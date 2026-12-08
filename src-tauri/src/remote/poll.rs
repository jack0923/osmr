//! 远程工作区轮询监听(设计 D6,任务 6.1–6.3)。
//!
//! 两级轮询:
//!
//! ```text
//! 层1 元数据浅扫:全部目录 mtime + 已知文档 mtime/size 并发 stat
//! 层2 定点对账:目录 mtime 变化 → 仅该目录 readdir 深入,级联新子树
//! ```
//!
//! 正确性依据(设计 D6):文件增删/改名改变所属目录 mtime;文件内容原地
//! 修改**不**改变目录 mtime,因此浅扫必须同时 stat 已知文档的 mtime/size。
//! 浅扫只读元数据、不读内容,也不重复列举未变化的目录。
//!
//! 产物与本地监听完全相同的 `watch://` 事件族(路径级 created/modified/
//! deleted、按批交付、世代令牌 `opened_at`)。轮询任务随远程工作区启停;
//! 扫描期间跳过,扫描后按同一基线对账;连接中断后重连并全量对账,中断期间
//! 的变更由同一基线差异自然收敛。

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use futures::future::BoxFuture;
use regex::Regex;
use russh_sftp::client::SftpSession;
use russh_sftp::client::error::Error as SftpError;
use russh_sftp::protocol::StatusCode;
use tauri::{AppHandle, Emitter, Manager};

use crate::error::{AppError, ErrorCode};
use crate::scan::{
    BATCH_SIZE, TreeEntry, TreeEntryKind, compile_exclude_patterns, parent_id_of,
    push_ancestor_directories,
};
use crate::security::path_guard::is_content_extension;
use crate::state::AppState;
use crate::watch::{
    ChangeSemantic, EVENT_CHANGED, EVENT_DELETED, EVENT_ENTRIES, EVENT_RESCAN, FileChange,
    WatchChangedPayload, WatchDeletedPayload, WatchEntriesPayload, WatchRescanPayload,
};

/// 浅扫与对账的并发上限(设计 D6/D7:spike 达标档位)。
pub const POLL_CONCURRENCY: usize = 256;
/// 前台聚焦轮询周期(规格上限 5s)。
pub const FOCUSED_INTERVAL: Duration = Duration::from_secs(3);
/// 失焦/空闲轮询周期(规格上限 30s)。
pub const UNFOCUSED_INTERVAL: Duration = Duration::from_secs(15);

/// 单个路径的元数据(目录只用 mtime,文档用 mtime + size)。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileMeta {
    pub mtime: u64,
    pub size: u64,
}

/// 远程目录列举/属性结果的统一形状(相对工作区根;根为 `""`)。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteNode {
    pub name: String,
    pub is_dir: bool,
    pub is_regular: bool,
    pub is_symlink: bool,
    pub mtime: u64,
    pub size: u64,
}

/// 轮询路径访问失败的三类语义。
#[derive(Debug)]
pub enum PollError {
    /// 路径已不存在(正常的删除信号)。
    NotFound,
    /// 权限拒绝等协议状态:本周期跳过,不影响连接。
    PermissionDenied,
    /// 其他协议状态:跳过并等待下一周期。
    Status(String),
    /// 传输层错误:连接已不可用,需要重连。
    Transport(AppError),
}

/// 轮询所需的远程文件系统访问面(便于以模拟文件系统做单元测试)。
pub trait RemoteFs: Send + Sync {
    fn read_dir<'a>(&'a self, dir: &'a str) -> BoxFuture<'a, Result<Vec<RemoteNode>, PollError>>;
    fn stat<'a>(&'a self, path: &'a str) -> BoxFuture<'a, Result<RemoteNode, PollError>>;
}

fn classify_sftp_error(error: SftpError) -> PollError {
    match &error {
        SftpError::Status(status) => match status.status_code {
            StatusCode::NoSuchFile => PollError::NotFound,
            StatusCode::PermissionDenied => PollError::PermissionDenied,
            other => PollError::Status(format!("{other:?}")),
        },
        _ => PollError::Transport(AppError::new(
            ErrorCode::ConnectionFailed,
            format!("远程轮询连接中断：{error}"),
        )),
    }
}

fn absolute_remote(root: &str, relative: &str) -> String {
    if relative.is_empty() {
        root.to_string()
    } else if root == "/" {
        format!("/{relative}")
    } else {
        format!("{root}/{relative}")
    }
}

fn node_from_attributes(
    name: String,
    attributes: &russh_sftp::protocol::FileAttributes,
) -> RemoteNode {
    RemoteNode {
        name,
        is_dir: attributes.is_dir(),
        is_regular: attributes.is_regular(),
        is_symlink: attributes.is_symlink(),
        mtime: attributes.mtime.unwrap_or(0) as u64,
        size: attributes.size.unwrap_or(0),
    }
}

/// 真实 SFTP 实现:相对路径经远程根拼接为 POSIX 绝对路径。
pub struct SftpFs<'a> {
    sftp: &'a SftpSession,
    root: &'a str,
}

impl<'a> SftpFs<'a> {
    pub fn new(sftp: &'a SftpSession, root: &'a str) -> Self {
        Self { sftp, root }
    }
}

impl RemoteFs for SftpFs<'_> {
    fn read_dir<'a>(&'a self, dir: &'a str) -> BoxFuture<'a, Result<Vec<RemoteNode>, PollError>> {
        Box::pin(async move {
            let path = absolute_remote(self.root, dir);
            let entries = self
                .sftp
                .read_dir(path)
                .await
                .map_err(classify_sftp_error)?;
            Ok(entries
                .map(|entry| {
                    let name = entry.file_name();
                    node_from_attributes(name, &entry.metadata())
                })
                .collect())
        })
    }

    fn stat<'a>(&'a self, path: &'a str) -> BoxFuture<'a, Result<RemoteNode, PollError>> {
        Box::pin(async move {
            let absolute = absolute_remote(self.root, path);
            let attributes = self
                .sftp
                .symlink_metadata(absolute)
                .await
                .map_err(classify_sftp_error)?;
            let name = path.rsplit('/').next().unwrap_or(path).to_string();
            Ok(node_from_attributes(name, &attributes))
        })
    }
}

fn child_relative(dir: &str, name: &str) -> String {
    if dir.is_empty() {
        name.to_string()
    } else {
        format!("{dir}/{name}")
    }
}

fn prefix_of(dir: &str) -> String {
    if dir.is_empty() {
        String::new()
    } else {
        format!("{dir}/")
    }
}

fn parent_of(relative: &str) -> &str {
    relative
        .rsplit_once('/')
        .map(|(parent, _)| parent)
        .unwrap_or("")
}

fn baseline_error(error: PollError) -> AppError {
    match error {
        PollError::NotFound => AppError::not_found("远程工作区根目录不存在"),
        PollError::PermissionDenied => AppError::new(ErrorCode::IoError, "远程工作区根目录不可读"),
        PollError::Status(detail) => AppError::new(
            ErrorCode::ConnectionFailed,
            format!("远程轮询失败：{detail}"),
        ),
        PollError::Transport(error) => error,
    }
}

/// 一个轮询周期的增量产物。
#[derive(Debug, Default)]
pub struct PollDelta {
    pub entries: Vec<TreeEntry>,
    pub deleted: Vec<String>,
    pub changed: Vec<FileChange>,
    /// 本周期已补发过的祖先目录(避免同批重复)。
    emitted_dirs: BTreeSet<String>,
}

impl PollDelta {
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty() && self.deleted.is_empty() && self.changed.is_empty()
    }
}

/// 一个轮询周期的结果;传输失败时保留已完成部分,由调用方恢复连接。
#[derive(Debug, Default)]
pub struct PollOutcome {
    pub delta: PollDelta,
    pub failure: Option<AppError>,
    /// 本周期是否刚建立基线(基线周期不发事件)。
    pub baseline_established: bool,
    /// 本周期发出的元数据 stat 次数(测试断言"仅元数据"与预算)。
    pub stats: usize,
    /// 本周期发出的目录列举次数(测试断言未变化目录不被重读)。
    pub readdirs: usize,
}

/// 两级轮询引擎:持有基线,按周期产出差异。
#[derive(Debug, Default)]
pub struct RemotePollEngine {
    /// 相对目录路径 → mtime;根为 `""`。
    dirs: BTreeMap<String, u64>,
    /// 相对文档路径 → 元数据。
    files: BTreeMap<String, FileMeta>,
    exclude: Vec<Regex>,
    baselined: bool,
}

impl RemotePollEngine {
    pub fn new(exclude_patterns: &[String]) -> Self {
        Self {
            dirs: BTreeMap::new(),
            files: BTreeMap::new(),
            exclude: compile_exclude_patterns(exclude_patterns),
            baselined: false,
        }
    }

    pub fn is_baselined(&self) -> bool {
        self.baselined
    }

    fn is_excluded(&self, relative: &str) -> bool {
        !relative.is_empty()
            && self
                .exclude
                .iter()
                .any(|pattern| pattern.is_match(relative))
    }

    fn parent_is_dirty(&self, relative: &str, dirty: &BTreeMap<String, u64>) -> bool {
        dirty.contains_key(parent_of(relative))
    }

    /// 建立基线:递归 readdir 一次,不发任何事件。
    pub async fn establish_baseline(&mut self, fs: &dyn RemoteFs) -> Result<(), AppError> {
        self.dirs.clear();
        self.files.clear();
        self.baselined = false;

        let root = fs.stat("").await.map_err(baseline_error)?;
        if root.is_symlink || !root.is_dir {
            return Err(AppError::new(
                ErrorCode::NotADirectory,
                "远程工作区根目录不是文件夹",
            ));
        }
        self.dirs.insert(String::new(), root.mtime);

        let mut queue: VecDeque<String> = VecDeque::from([String::new()]);
        while !queue.is_empty() {
            let take = queue.len().min(POLL_CONCURRENCY);
            let wave: Vec<String> = queue.drain(..take).collect();
            for (dir, result) in read_dir_wave(fs, &wave).await {
                match result {
                    Ok(nodes) => self.collect_baseline_children(&dir, nodes, &mut queue),
                    Err(PollError::Transport(error)) => return Err(error),
                    Err(PollError::NotFound) => {
                        self.dirs.remove(&dir);
                    }
                    Err(PollError::PermissionDenied) | Err(PollError::Status(_)) => {}
                }
            }
        }

        self.baselined = true;
        Ok(())
    }

    fn collect_baseline_children(
        &mut self,
        dir: &str,
        nodes: Vec<RemoteNode>,
        queue: &mut VecDeque<String>,
    ) {
        for node in nodes {
            if node.is_symlink {
                continue;
            }
            let relative = child_relative(dir, &node.name);
            if self.is_excluded(&relative) {
                continue;
            }
            if node.is_dir {
                self.dirs.insert(relative.clone(), node.mtime);
                queue.push_back(relative);
            } else if node.is_regular && is_content_extension(Path::new(&node.name)) {
                self.files.insert(
                    relative,
                    FileMeta {
                        mtime: node.mtime,
                        size: node.size,
                    },
                );
            }
        }
    }

    /// 执行一个轮询周期。未建立基线时先静默建基线(结果标记
    /// `baseline_established`),不产生任何事件。
    pub async fn poll(&mut self, fs: &dyn RemoteFs) -> PollOutcome {
        let mut outcome = PollOutcome::default();
        if !self.baselined {
            match self.establish_baseline(fs).await {
                Ok(()) => outcome.baseline_established = true,
                Err(error) => outcome.failure = Some(error),
            }
            return outcome;
        }

        // 层1a:目录元数据浅扫。
        let dirs: Vec<String> = self.dirs.keys().cloned().collect();
        let dir_results = stat_wave(fs, &dirs).await;
        outcome.stats += dir_results.len();

        let mut dirty: BTreeMap<String, u64> = BTreeMap::new();
        let mut removed_dirs: Vec<String> = Vec::new();
        for (relative, result) in dir_results {
            match result {
                Ok(node) => {
                    if node.is_symlink || !node.is_dir {
                        // 目录被替换为文件/链接:按整棵子树移除,后续由父级对账补新节点。
                        removed_dirs.push(relative);
                    } else if self.dirs.get(&relative).copied() != Some(node.mtime) {
                        dirty.insert(relative, node.mtime);
                    }
                }
                Err(PollError::NotFound) => removed_dirs.push(relative),
                Err(PollError::Transport(error)) => {
                    outcome.failure = Some(error);
                    return outcome;
                }
                Err(PollError::PermissionDenied) | Err(PollError::Status(_)) => {}
            }
        }
        for relative in removed_dirs {
            self.remove_dir_subtree(&relative, &mut outcome.delta);
        }

        // 层1b:已知文档元数据浅扫(内容修改不改变目录 mtime)。
        let files: Vec<String> = self.files.keys().cloned().collect();
        let file_results = stat_wave(fs, &files).await;
        outcome.stats += file_results.len();

        for (relative, result) in file_results {
            if !self.files.contains_key(&relative) {
                continue; // 已随目录子树移除
            }
            match result {
                Ok(node) => {
                    if node.is_symlink || !node.is_regular {
                        self.files.remove(&relative);
                        outcome.delta.deleted.push(relative);
                        continue;
                    }
                    let meta = FileMeta {
                        mtime: node.mtime,
                        size: node.size,
                    };
                    if self.files.get(&relative).copied() != Some(meta) {
                        self.files.insert(relative.clone(), meta);
                        outcome.delta.changed.push(FileChange {
                            relative_path: relative,
                            semantic: ChangeSemantic::Modified,
                        });
                    }
                }
                Err(PollError::NotFound) => {
                    // 父目录脏时由对账统一交付,同一变更只产生一次删除。
                    if !self.parent_is_dirty(&relative, &dirty) {
                        self.files.remove(&relative);
                        outcome.delta.deleted.push(relative);
                    }
                }
                Err(PollError::Transport(error)) => {
                    outcome.failure = Some(error);
                    return outcome;
                }
                Err(PollError::PermissionDenied) | Err(PollError::Status(_)) => {}
            }
        }

        // 层2:仅对脏目录 readdir 对账;新发现的目录级联深入。
        let mut queue: VecDeque<(String, u64)> = dirty.into_iter().collect();
        while !queue.is_empty() {
            let take = queue.len().min(POLL_CONCURRENCY);
            let wave: Vec<(String, u64)> = queue.drain(..take).collect();
            let wave_dirs: Vec<String> = wave.iter().map(|(dir, _)| dir.clone()).collect();
            let results = read_dir_wave(fs, &wave_dirs).await;
            outcome.readdirs += results.len();
            let mut by_dir: BTreeMap<String, Result<Vec<RemoteNode>, PollError>> =
                results.into_iter().collect();

            for (dir, mtime) in wave {
                let result = by_dir
                    .remove(&dir)
                    .unwrap_or_else(|| Err(PollError::Status("missing readdir result".into())));
                match result {
                    Ok(nodes) => {
                        self.reconcile_dir(&dir, mtime, nodes, &mut queue, &mut outcome.delta)
                    }
                    Err(PollError::Transport(error)) => {
                        outcome.failure = Some(error);
                        return outcome;
                    }
                    Err(PollError::NotFound) => self.remove_dir_subtree(&dir, &mut outcome.delta),
                    Err(PollError::PermissionDenied) | Err(PollError::Status(_)) => {
                        // 不可读目录:保留已知内容,并更新 mtime 避免每周期重试。
                        self.dirs.insert(dir, mtime);
                    }
                }
            }
        }

        outcome
    }

    fn reconcile_dir(
        &mut self,
        dir: &str,
        dir_mtime: u64,
        nodes: Vec<RemoteNode>,
        queue: &mut VecDeque<(String, u64)>,
        delta: &mut PollDelta,
    ) {
        let mut seen_dirs: BTreeSet<String> = BTreeSet::new();
        let mut seen_files: BTreeSet<String> = BTreeSet::new();

        for node in nodes {
            if node.is_symlink {
                continue;
            }
            let relative = child_relative(dir, &node.name);
            if self.is_excluded(&relative) {
                continue;
            }
            if node.is_dir {
                seen_dirs.insert(relative.clone());
                match self.dirs.get(&relative).copied() {
                    None => {
                        self.dirs.insert(relative.clone(), node.mtime);
                        queue.push_back((relative, node.mtime));
                    }
                    Some(known) if known != node.mtime => {
                        queue.push_back((relative, node.mtime));
                    }
                    Some(_) => {}
                }
            } else if node.is_regular && is_content_extension(Path::new(&node.name)) {
                seen_files.insert(relative.clone());
                let meta = FileMeta {
                    mtime: node.mtime,
                    size: node.size,
                };
                match self.files.get(&relative).copied() {
                    None => {
                        self.files.insert(relative.clone(), meta);
                        self.add_file_entry(&relative, delta);
                        delta.changed.push(FileChange {
                            relative_path: relative,
                            semantic: ChangeSemantic::Created,
                        });
                    }
                    Some(known) if known != meta => {
                        self.files.insert(relative.clone(), meta);
                        delta.changed.push(FileChange {
                            relative_path: relative,
                            semantic: ChangeSemantic::Modified,
                        });
                    }
                    Some(_) => {}
                }
            }
        }

        let missing_files: Vec<String> = self
            .children_files(dir)
            .into_iter()
            .filter(|relative| !seen_files.contains(relative))
            .collect();
        for relative in missing_files {
            self.files.remove(&relative);
            delta.deleted.push(relative);
        }

        let missing_dirs: Vec<String> = self
            .children_dirs(dir)
            .into_iter()
            .filter(|relative| !seen_dirs.contains(relative))
            .collect();
        for relative in missing_dirs {
            self.remove_dir_subtree(&relative, delta);
        }

        // 本目录已对账到该 mtime;列举期间再变时下一周期会重新标脏。
        self.dirs.insert(dir.to_string(), dir_mtime);
    }

    fn add_file_entry(&self, relative: &str, delta: &mut PollDelta) {
        push_ancestor_directories(
            Path::new(relative),
            &mut delta.emitted_dirs,
            &mut delta.entries,
        );
        delta.entries.push(TreeEntry {
            id: relative.to_string(),
            parent_id: parent_id_of(relative),
            kind: TreeEntryKind::File,
            name: relative.rsplit('/').next().unwrap_or(relative).to_string(),
            relative_path: relative.to_string(),
        });
    }

    fn children_files(&self, dir: &str) -> Vec<String> {
        let prefix = prefix_of(dir);
        self.files
            .range(prefix.clone()..)
            .take_while(|(relative, _)| relative.starts_with(&prefix))
            .map(|(relative, _)| relative)
            .filter(|relative| !relative[prefix.len()..].contains('/'))
            .cloned()
            .collect()
    }

    fn children_dirs(&self, dir: &str) -> Vec<String> {
        let prefix = prefix_of(dir);
        self.dirs
            .range(prefix.clone()..)
            .take_while(|(relative, _)| relative.starts_with(&prefix))
            .map(|(relative, _)| relative)
            .filter(|relative| !relative.is_empty() && !relative[prefix.len()..].contains('/'))
            .cloned()
            .collect()
    }

    /// 移除目录子树:前端按 id 精确匹配 + `path/` 前缀剪枝,一个目录节点
    /// 即可移除整棵子树;根消失时逐文件交付,便于前端清空整棵树。
    fn remove_dir_subtree(&mut self, dir: &str, delta: &mut PollDelta) {
        let prefix = prefix_of(dir);
        let files: Vec<String> = self
            .files
            .range(prefix.clone()..)
            .take_while(|(relative, _)| relative.starts_with(&prefix))
            .map(|(relative, _)| relative.clone())
            .collect();
        let dirs: Vec<String> = self
            .dirs
            .range(prefix.clone()..)
            .take_while(|(relative, _)| relative.starts_with(&prefix))
            .map(|(relative, _)| relative.clone())
            .collect();
        for relative in &files {
            self.files.remove(relative);
        }
        for relative in &dirs {
            self.dirs.remove(relative);
        }
        self.dirs.remove(dir);

        if dir.is_empty() {
            delta.deleted.extend(files);
            delta
                .deleted
                .extend(dirs.into_iter().filter(|relative| !relative.is_empty()));
        } else {
            delta.deleted.push(dir.to_string());
        }
    }
}

async fn stat_wave(
    fs: &dyn RemoteFs,
    paths: &[String],
) -> Vec<(String, Result<RemoteNode, PollError>)> {
    let mut results = Vec::with_capacity(paths.len());
    for wave in paths.chunks(POLL_CONCURRENCY) {
        // 波内并发、波间串行:单波宽度即并发上限,join_all 保持简单可测。
        let futures: Vec<_> = wave.iter().map(|path| fs.stat(path.as_str())).collect();
        let wave_results = futures::future::join_all(futures).await;
        results.extend(
            wave.iter()
                .zip(wave_results)
                .map(|(path, result)| (path.clone(), result)),
        );
    }
    results
}

async fn read_dir_wave(
    fs: &dyn RemoteFs,
    dirs: &[String],
) -> Vec<(String, Result<Vec<RemoteNode>, PollError>)> {
    let mut results = Vec::with_capacity(dirs.len());
    for wave in dirs.chunks(POLL_CONCURRENCY) {
        let futures: Vec<_> = wave.iter().map(|dir| fs.read_dir(dir.as_str())).collect();
        let wave_results = futures::future::join_all(futures).await;
        results.extend(
            wave.iter()
                .zip(wave_results)
                .map(|(dir, result)| (dir.clone(), result)),
        );
    }
    results
}

// ---------------------------------------------------------------------------
// 轮询会话:随远程工作区启停
// ---------------------------------------------------------------------------

/// 轮询会话控制句柄;切换工作区时先停旧再启新。
pub struct RemoteWatch {
    stop: Arc<AtomicBool>,
    handle: tauri::async_runtime::JoinHandle<()>,
}

impl RemoteWatch {
    /// 请求停止轮询,不等待任务收尾(在途请求随任务中止丢弃)。
    pub fn stop(self) {
        self.stop.store(true, Ordering::SeqCst);
        self.handle.abort();
    }
}

/// 打开远程工作区后启动轮询:先同步建立基线(保证与随后首次扫描同一起点),
/// 再进入周期循环。基线失败不阻塞打开,由首个成功周期补建并让前端刷新。
pub async fn start_session(
    app: AppHandle,
    root: String,
    opened_at: u64,
    exclude_patterns: Vec<String>,
) -> RemoteWatch {
    let mut engine = RemotePollEngine::new(&exclude_patterns);
    let baseline_ok = {
        let state = app.state::<AppState>();
        let sftp = {
            let guard = state.remote_session.lock().await;
            guard.as_ref().and_then(|session| session.sftp().ok())
        };
        match sftp {
            Some(sftp) => {
                let fs = SftpFs::new(&sftp, &root);
                engine.establish_baseline(&fs).await.is_ok()
            }
            None => false,
        }
    };

    let stop = Arc::new(AtomicBool::new(false));
    let stop_task = Arc::clone(&stop);
    let handle = tauri::async_runtime::spawn(run_loop(
        app,
        engine,
        root,
        opened_at,
        baseline_ok,
        stop_task,
    ));
    RemoteWatch { stop, handle }
}

async fn run_loop(
    app: AppHandle,
    mut engine: RemotePollEngine,
    root: String,
    opened_at: u64,
    initial_baseline: bool,
    stop: Arc<AtomicBool>,
) {
    let mut announce_late_baseline = !initial_baseline;
    loop {
        let interval = {
            let state = app.state::<AppState>();
            if state.window_blurred.load(Ordering::Relaxed) {
                UNFOCUSED_INTERVAL
            } else {
                FOCUSED_INTERVAL
            }
        };
        sleep_or_stop(interval, &stop).await;
        if stop.load(Ordering::SeqCst) {
            return;
        }

        let state = app.state::<AppState>();
        // 扫描期间跳过;扫描结束后本周期按同一基线对账,覆盖扫描所见之后的变化。
        if state.scan_in_progress() {
            continue;
        }
        let sftp = {
            let guard = state.remote_session.lock().await;
            guard.as_ref().and_then(|session| session.sftp().ok())
        };
        let Some(sftp) = sftp else {
            continue;
        };

        let fs = SftpFs::new(&sftp, &root);
        let outcome = engine.poll(&fs).await;
        drop(sftp);

        if outcome.baseline_established && announce_late_baseline {
            announce_late_baseline = false;
            let _ = app.emit(EVENT_RESCAN, WatchRescanPayload { opened_at });
        }
        emit_delta(&app, opened_at, outcome.delta);

        if outcome.failure.is_some() {
            // 连接中断:重建会话;引擎保留基线,下一周期全量对账。
            let mut guard = state.remote_session.lock().await;
            if let Some(session) = guard.as_mut() {
                let _ = session.reconnect().await;
            }
        }
    }
}

fn emit_delta(app: &AppHandle, opened_at: u64, delta: PollDelta) {
    let PollDelta {
        entries,
        deleted,
        changed,
        ..
    } = delta;
    for chunk in entries.chunks(BATCH_SIZE) {
        let _ = app.emit(
            EVENT_ENTRIES,
            WatchEntriesPayload {
                opened_at,
                entries: chunk.to_vec(),
            },
        );
    }
    if !deleted.is_empty() {
        let _ = app.emit(
            EVENT_DELETED,
            WatchDeletedPayload {
                opened_at,
                paths: deleted,
            },
        );
    }
    if !changed.is_empty() {
        let _ = app.emit(
            EVENT_CHANGED,
            WatchChangedPayload {
                opened_at,
                changes: changed,
            },
        );
    }
}

/// 可被停止标志打断的睡眠(短切片轮询,停止延迟 ≤ 250ms)。
async fn sleep_or_stop(duration: Duration, stop: &AtomicBool) {
    let deadline = tokio::time::Instant::now() + duration;
    loop {
        if stop.load(Ordering::SeqCst) {
            return;
        }
        let now = tokio::time::Instant::now();
        if now >= deadline {
            return;
        }
        tokio::time::sleep((deadline - now).min(Duration::from_millis(250))).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    use std::sync::atomic::AtomicUsize;

    #[derive(Debug, Clone)]
    struct MockEntry {
        is_dir: bool,
        mtime: u64,
        size: u64,
    }

    /// 模拟文件系统:以相对路径表驱动,记录 readdir/stat 次数。
    #[derive(Default)]
    struct MockFs {
        entries: Mutex<BTreeMap<String, MockEntry>>,
        readdirs: AtomicUsize,
        stats: AtomicUsize,
        transport_down: AtomicBool,
    }

    impl MockFs {
        fn new(items: &[(&str, bool, u64, u64)]) -> Self {
            let fs = Self::default();
            for (path, is_dir, mtime, size) in items {
                fs.insert(path, *is_dir, *mtime, *size);
            }
            fs
        }

        fn insert(&self, path: &str, is_dir: bool, mtime: u64, size: u64) {
            self.entries.lock().expect("mock fs").insert(
                path.to_string(),
                MockEntry {
                    is_dir,
                    mtime,
                    size,
                },
            );
        }

        fn set_meta(&self, path: &str, mtime: u64, size: u64) {
            if let Some(entry) = self.entries.lock().expect("mock fs").get_mut(path) {
                entry.mtime = mtime;
                entry.size = size;
            }
        }

        fn remove_subtree(&self, path: &str) {
            let prefix = if path.is_empty() {
                String::new()
            } else {
                format!("{path}/")
            };
            self.entries
                .lock()
                .expect("mock fs")
                .retain(|key, _| key != path && !key.starts_with(&prefix));
        }

        fn readdirs(&self) -> usize {
            self.readdirs.load(Ordering::SeqCst)
        }
    }

    impl RemoteFs for MockFs {
        fn read_dir<'a>(
            &'a self,
            dir: &'a str,
        ) -> BoxFuture<'a, Result<Vec<RemoteNode>, PollError>> {
            Box::pin(async move {
                self.readdirs.fetch_add(1, Ordering::SeqCst);
                if self.transport_down.load(Ordering::SeqCst) {
                    return Err(PollError::Transport(AppError::new(
                        ErrorCode::ConnectionFailed,
                        "mock transport down",
                    )));
                }
                let entries = self.entries.lock().expect("mock fs");
                if !entries.contains_key(dir) {
                    return Err(PollError::NotFound);
                }
                let mut nodes: Vec<RemoteNode> = entries
                    .iter()
                    .filter(|(path, _)| !path.is_empty() && parent_of(path) == dir)
                    .map(|(path, entry)| RemoteNode {
                        name: path.rsplit('/').next().unwrap().to_string(),
                        is_dir: entry.is_dir,
                        is_regular: !entry.is_dir,
                        is_symlink: false,
                        mtime: entry.mtime,
                        size: entry.size,
                    })
                    .collect();
                nodes.sort_by(|left, right| left.name.cmp(&right.name));
                Ok(nodes)
            })
        }

        fn stat<'a>(&'a self, path: &'a str) -> BoxFuture<'a, Result<RemoteNode, PollError>> {
            Box::pin(async move {
                self.stats.fetch_add(1, Ordering::SeqCst);
                if self.transport_down.load(Ordering::SeqCst) {
                    return Err(PollError::Transport(AppError::new(
                        ErrorCode::ConnectionFailed,
                        "mock transport down",
                    )));
                }
                let entries = self.entries.lock().expect("mock fs");
                let entry = entries.get(path).ok_or(PollError::NotFound)?;
                Ok(RemoteNode {
                    name: path.rsplit('/').next().unwrap_or(path).to_string(),
                    is_dir: entry.is_dir,
                    is_regular: !entry.is_dir,
                    is_symlink: false,
                    mtime: entry.mtime,
                    size: entry.size,
                })
            })
        }
    }

    fn sample_fs() -> MockFs {
        MockFs::new(&[
            ("", true, 1, 0),
            ("docs", true, 12, 0),
            ("README.md", false, 11, 9),
            ("docs/guide.md", false, 20, 8),
            ("docs/spec.yml", false, 21, 5),
        ])
    }

    fn changed(relative: &str, semantic: ChangeSemantic) -> FileChange {
        FileChange {
            relative_path: relative.to_string(),
            semantic,
        }
    }

    #[tokio::test]
    async fn baseline_is_silent_and_unchanged_poll_only_stats() {
        let fs = sample_fs();
        let mut engine = RemotePollEngine::new(&[]);
        engine.establish_baseline(&fs).await.expect("baseline");
        assert!(engine.is_baselined());

        let outcome = engine.poll(&fs).await;
        assert!(outcome.failure.is_none());
        assert!(outcome.delta.is_empty());
        assert_eq!(outcome.readdirs, 0, "无变更时不得重复 readdir");
        assert_eq!(outcome.stats, 5, "2 个目录 + 3 个文档的元数据 stat");
    }

    #[tokio::test]
    async fn content_change_is_detected_with_metadata_only() {
        let fs = sample_fs();
        let mut engine = RemotePollEngine::new(&[]);
        engine.establish_baseline(&fs).await.expect("baseline");

        fs.set_meta("docs/guide.md", 25, 9);
        let outcome = engine.poll(&fs).await;

        assert_eq!(outcome.readdirs, 0, "内容修改不触发目录重读");
        assert_eq!(
            outcome.delta.changed,
            vec![changed("docs/guide.md", ChangeSemantic::Modified)]
        );
        assert!(outcome.delta.entries.is_empty(), "树节点已存在,无需补发");
    }

    #[tokio::test]
    async fn dirty_directory_reconciles_only_that_directory() {
        let fs = sample_fs();
        let mut engine = RemotePollEngine::new(&[]);
        engine.establish_baseline(&fs).await.expect("baseline");

        fs.insert("docs/new.md", false, 30, 4);
        fs.set_meta("docs", 30, 0);

        let outcome = engine.poll(&fs).await;
        assert_eq!(outcome.readdirs, 1, "只有脏目录被重新列举");
        assert!(
            outcome
                .delta
                .entries
                .iter()
                .any(|entry| entry.id == "docs" && entry.kind == TreeEntryKind::Directory)
        );
        assert!(
            outcome
                .delta
                .entries
                .iter()
                .any(|entry| entry.id == "docs/new.md" && entry.kind == TreeEntryKind::File)
        );
        assert_eq!(
            outcome.delta.changed,
            vec![changed("docs/new.md", ChangeSemantic::Created)]
        );

        let quiet = engine.poll(&fs).await;
        assert!(quiet.delta.is_empty(), "对账后基线已收敛");
        assert_eq!(quiet.readdirs, 0);
    }

    #[tokio::test]
    async fn deleted_directory_prunes_known_descendants_without_readdir() {
        let fs = sample_fs();
        let mut engine = RemotePollEngine::new(&[]);
        engine.establish_baseline(&fs).await.expect("baseline");

        fs.remove_subtree("docs");
        let outcome = engine.poll(&fs).await;

        assert_eq!(outcome.readdirs, 0, "目录 stat 缺失即可整树剪枝");
        assert_eq!(outcome.delta.deleted, vec!["docs".to_string()]);
        assert!(!engine.files.keys().any(|rel| rel.starts_with("docs/")));
        assert!(!engine.dirs.contains_key("docs"));

        let quiet = engine.poll(&fs).await;
        assert!(quiet.delta.deleted.is_empty());
    }

    #[tokio::test]
    async fn deleted_file_in_dirty_directory_is_reported_once() {
        let fs = sample_fs();
        let mut engine = RemotePollEngine::new(&[]);
        engine.establish_baseline(&fs).await.expect("baseline");

        fs.remove_subtree("docs/spec.yml");
        fs.set_meta("docs", 25, 0);
        let outcome = engine.poll(&fs).await;

        assert_eq!(outcome.delta.deleted, vec!["docs/spec.yml".to_string()]);
        assert_eq!(outcome.readdirs, 1);
    }

    #[tokio::test]
    async fn missing_file_without_dirty_parent_is_reported_once() {
        let fs = sample_fs();
        let mut engine = RemotePollEngine::new(&[]);
        engine.establish_baseline(&fs).await.expect("baseline");

        // 极端竞态:文件消失但目录 mtime 未变化(秒级粒度)。
        fs.remove_subtree("README.md");
        let outcome = engine.poll(&fs).await;

        assert_eq!(outcome.delta.deleted, vec!["README.md".to_string()]);
        assert_eq!(outcome.readdirs, 0);
    }

    #[tokio::test]
    async fn excluded_trees_are_never_read() {
        let fs = MockFs::new(&[
            ("", true, 1, 0),
            ("node_modules", true, 40, 0),
            ("node_modules/x.md", false, 41, 4),
            ("a.md", false, 10, 2),
        ]);
        let mut engine = RemotePollEngine::new(&["(^|/)node_modules(/|$)".to_string()]);
        engine.establish_baseline(&fs).await.expect("baseline");

        assert!(!engine.dirs.contains_key("node_modules"));
        assert!(!engine.files.contains_key("node_modules/x.md"));
        assert_eq!(fs.readdirs(), 1, "基线不进入排除子树");

        fs.insert("node_modules/y.md", false, 42, 4);
        fs.set_meta("node_modules", 42, 0);
        fs.set_meta("", 2, 0); // 根目录因排除子树内部变化而“变脏”也不深入

        let outcome = engine.poll(&fs).await;
        assert!(outcome.delta.is_empty());
        assert_eq!(outcome.readdirs, 1, "仅根目录被对账,排除子树不进入");
    }

    #[tokio::test]
    async fn first_poll_builds_a_silent_baseline() {
        let fs = sample_fs();
        let mut engine = RemotePollEngine::new(&[]);

        let outcome = engine.poll(&fs).await;
        assert!(outcome.baseline_established);
        assert!(outcome.delta.is_empty(), "基线周期不发事件");
        assert!(engine.is_baselined());

        // 基线之后的变化才能被感知。
        fs.set_meta("README.md", 12, 10);
        let next = engine.poll(&fs).await;
        assert_eq!(
            next.delta.changed,
            vec![changed("README.md", ChangeSemantic::Modified)]
        );
    }

    #[tokio::test]
    async fn transport_failure_is_reported_not_swallowed() {
        let fs = sample_fs();
        let mut engine = RemotePollEngine::new(&[]);
        engine.establish_baseline(&fs).await.expect("baseline");

        fs.transport_down.store(true, Ordering::SeqCst);
        let outcome = engine.poll(&fs).await;
        let failure = outcome.failure.expect("transport failure surfaced");
        assert_eq!(failure.code, ErrorCode::ConnectionFailed);
    }

    #[test]
    fn poll_budget_stays_within_the_spec() {
        assert!(FOCUSED_INTERVAL <= Duration::from_secs(5));
        assert!(UNFOCUSED_INTERVAL <= Duration::from_secs(30));
        const { assert!(POLL_CONCURRENCY >= 64) };
    }
}
