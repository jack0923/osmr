//! 工作区文件监听(设计 D1–D9)。
//!
//! 管线形状:
//!
//! ```text
//! notify(ReadDirectoryChangesW, 单一根级递归句柄)
//!   → notify-debouncer-full(合批 200ms, rename 保真)
//!   → std mpsc
//!   → WatchEngine(路径级末次语义 + 删除 settle + From/To 配对 + 过滤)
//!        ├─ 树增量 patch   ──> watch://entries / deleted / renamed 事件(带世代令牌)
//!        ├─ 目录新建       ──> 定点重扫(复用 run_scan, 结果加目录前缀)
//!        ├─ 溢出/背压      ──> watch://rescan(前端全量刷新兜底)
//!        └─ 内容变更       ──> 有界预留通道 → AnalyzerSink(本轮 NoopAnalyzer)
//! ```
//!
//! Windows 平台语义(探针测试 watch_probe.rs 证实)与引擎对策(设计 D5):
//! - 内容写入报 `Modify(Any)`,不区分 Data/Metadata → 一切 Modify 按内容变更处理;
//! - 树内改名通常报 `Name(Both)`,原子保存可能拆分为 From/To 或噪声序列 →
//!   From/To 由 LIFO 待配对队列拼回;
//! - 原子保存会让目标路径短暂 Remove → 删除进入 `pending_deletes` 沉降一个
//!   窗口,复活即取消,避免被编辑文件在每次保存时闪烁消失。
//!
//! 世代隔离与扫描对账(D6):所有 watch 事件携带 `opened_at`;扫描进行期间
//! 原始事件进缓冲,扫描结束后按序入引擎对账。事件形如幂等 patch,前端按 id
//! 合并,对账天然收敛。
//!
//! 预留分析管线(D8):`AnalyzerSink` 是本模块面向未来内容分析/系统通知的
//! 订阅接口。**未来消费者必须在处理前跳过处于活跃 EditSession 的文件**,与
//! 编辑会话的 expectedHash 冲突检测衔接。

use crate::scan::{
    BATCH_SIZE, ScanBatch, ScanObserver, ScanOptions, ScanWarning, TreeEntry, TreeEntryKind,
    compile_exclude_patterns, parent_id_of, push_ancestor_directories, run_scan,
};
use crate::security::path_guard::{is_content_extension, relative_slash};
use crate::state::AppState;
use file_id::{FileId, get_file_id};
use notify::event::{ModifyKind, RenameMode};
use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode};
use notify_debouncer_full::{DebounceEventResult, DebouncedEvent, FileIdCache, new_debouncer_opt};
use regex::Regex;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{SyncSender, TrySendError, sync_channel};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use walkdir::WalkDir;

/// 防抖/沉降窗口(设计 D5):deleted 事件最迟两个窗口内交付。
pub const SETTLE_WINDOW: Duration = Duration::from_millis(200);
/// 预留分析管线的有界容量(设计 D8):塞满即触发一次重扫兜底,不无界堆积。
pub const ANALYZER_CHANNEL_CAPACITY: usize = 4096;
/// 溢出兜底重扫的最小间隔。
pub const RESCAN_COOLDOWN: Duration = Duration::from_millis(1000);
/// 同一目录定点重扫的最小间隔(防重复触发)。
pub const DIR_RESCAN_COOLDOWN: Duration = Duration::from_millis(1000);

pub const EVENT_ENTRIES: &str = "watch://entries";
pub const EVENT_DELETED: &str = "watch://deleted";
pub const EVENT_RENAMED: &str = "watch://renamed";
pub const EVENT_CHANGED: &str = "watch://changed";
pub const EVENT_RESCAN: &str = "watch://rescan";

// ---------------------------------------------------------------------------
// 线缆 DTO(与 src/types/ipc.ts 对应, camelCase)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenamePair {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchEntriesPayload {
    pub opened_at: u64,
    pub entries: Vec<TreeEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchDeletedPayload {
    pub opened_at: u64,
    pub paths: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchRenamedPayload {
    pub opened_at: u64,
    pub renames: Vec<RenamePair>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchChangedPayload {
    pub opened_at: u64,
    pub changes: Vec<FileChange>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchRescanPayload {
    pub opened_at: u64,
}

// ---------------------------------------------------------------------------
// 预留分析管线(D8)
// ---------------------------------------------------------------------------

/// 变更语义(本轮仅两级;未来分析器可细分)。
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum ChangeSemantic {
    /// 工作区内新出现的文档。
    Created,
    /// 内容被改写(含改名覆盖)。
    Modified,
}

/// 预留管线交付的单元:工作区相对斜杠路径。
/// 同样经 `watch://changed` 事件线暴露给前端(本轮前端不做任何展示,
/// 供 change-annotations 等后续能力消费)。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    pub relative_path: String,
    pub semantic: ChangeSemantic,
}

/// 预留分析管线的订阅接口。本轮实现为 [`NoopAnalyzer`];
/// 未来消费者在 `on_file_change` 中读取/解析/哈希文件内容并决定通知方式。
/// **处理前必须跳过处于活跃 EditSession 的文件**,避免与编辑会话的
/// expectedHash 冲突检测互相干扰。
pub trait AnalyzerSink: Send + 'static {
    fn on_file_change(&mut self, change: FileChange);
}

/// 本轮无任何输出的消费者占位实现。
pub struct NoopAnalyzer;

impl AnalyzerSink for NoopAnalyzer {
    fn on_file_change(&mut self, _change: FileChange) {}
}

// ---------------------------------------------------------------------------
// 引擎:路径级末次语义 + settle(设计 D5)
// ---------------------------------------------------------------------------

/// 供引擎判定路径当前形态的探针(引擎不自行做 IO,便于单测注入)。
pub trait PathProbe: Send {
    fn kind(&self, abs: &Path) -> PathKind;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PathKind {
    Directory,
    File,
    Missing,
}

/// 真实探针:以 `fs::metadata` 判定。
pub struct MetadataProbe;

impl PathProbe for MetadataProbe {
    fn kind(&self, abs: &Path) -> PathKind {
        match std::fs::metadata(abs) {
            Ok(meta) if meta.is_dir() => PathKind::Directory,
            Ok(meta) if meta.is_file() => PathKind::File,
            _ => PathKind::Missing,
        }
    }
}

/// 引擎对外动作,由监听线程分发到事件/管线/重扫。
#[derive(Debug, PartialEq)]
pub enum WatchAction {
    /// 树增补(新增或幂等刷新),相对路径条目。
    Entries(Vec<TreeEntry>),
    /// 待删除的相对路径(前端按 id 精确匹配与 `path/` 前缀剪枝)。
    Deletes(Vec<String>),
    /// 改名对(相对路径),前端做 id/parentId 前缀重映射。
    Renames(Vec<(String, String)>),
    /// 新目录的定点重扫(绝对路径)。
    RescanDir(PathBuf),
    /// 溢出/背压兜底:前端执行既有全量刷新。
    FullRescan,
    /// 投递给预留分析管线。
    FileChanged(FileChange),
}

/// 一个路径在一个批次内被折叠后的末次语义。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LastState {
    Created,
    Modified,
    Removed,
}

pub struct WatchEngine {
    root: PathBuf,
    exclude: Vec<Regex>,
    probe: Box<dyn PathProbe>,
    /// 已随事件流补发过的祖先目录(跨批重复由前端幂等合并兜底)。
    emitted_dirs: BTreeSet<String>,
    /// 待沉降的删除:rel → 进入时间;窗口内有复活事件即取消。
    pending_deletes: HashMap<String, Instant>,
    /// 拆分 rename 的待配对 from 端(LIFO:最近的 From 对应随后的 To)。
    pending_rename_from: VecDeque<(String, Instant)>,
    /// 最近定点重扫的目录(冷却)。
    recent_dir_rescans: HashMap<PathBuf, Instant>,
    /// 溢出兜底重扫的冷却时间点。
    rescan_ready_at: Option<Instant>,
}

impl WatchEngine {
    pub fn new(root: PathBuf, exclude_patterns: &[String], probe: Box<dyn PathProbe>) -> Self {
        Self {
            root,
            exclude: compile_exclude_patterns(exclude_patterns),
            probe,
            emitted_dirs: BTreeSet::new(),
            pending_deletes: HashMap::new(),
            pending_rename_from: VecDeque::new(),
            recent_dir_rescans: HashMap::new(),
            rescan_ready_at: None,
        }
    }

    /// 空 tick 的沉降:过期删除、过期 rename-from(转删除)、重扫请求到期。
    pub fn tick(&mut self, now: Instant) -> Vec<WatchAction> {
        let mut actions = Vec::new();

        // 结算前用探针确认路径确实消失:与原子保存的"复活"批次竞争时,
        // 存在即视为取消并移除,不产生删除闪烁(设计 D5)。
        let mut expired: Vec<String> = Vec::new();
        let mut revived: Vec<String> = Vec::new();
        for (rel, at) in &self.pending_deletes {
            if now.duration_since(*at) < SETTLE_WINDOW {
                continue;
            }
            match self.probe.kind(&self.abs_of(rel)) {
                PathKind::Missing => expired.push(rel.clone()),
                _ => revived.push(rel.clone()),
            }
        }
        for rel in revived {
            self.pending_deletes.remove(&rel);
        }
        if !expired.is_empty() {
            for rel in &expired {
                self.pending_deletes.remove(rel);
            }
            actions.push(WatchAction::Deletes(expired));
        }

        // 窗口内未等到 To 的 From:该路径已移出/删除,转入删除沉降。
        let mut expired_from: Vec<String> = Vec::new();
        while let Some((from, at)) = self.pending_rename_from.front() {
            if now.duration_since(*at) >= SETTLE_WINDOW {
                expired_from.push(from.clone());
                self.pending_rename_from.pop_front();
            } else {
                break;
            }
        }
        for from in expired_from {
            self.pending_deletes.insert(from.clone(), now);
        }

        if let Some(ready) = self.rescan_ready_at
            && now >= ready
        {
            self.rescan_ready_at = None;
            actions.push(WatchAction::FullRescan);
        }

        actions
    }

    /// 请求兜底全量重扫(溢出/分析管线背压),受冷却约束。
    pub fn request_rescan(&mut self, now: Instant) -> Option<WatchAction> {
        if self.rescan_ready_at.is_some() {
            return None;
        }
        self.rescan_ready_at = Some(now + RESCAN_COOLDOWN);
        Some(WatchAction::FullRescan)
    }

    /// 处理一个防抖批次的原始事件,输出动作。
    pub fn push_batch(&mut self, events: Vec<DebouncedEvent>, now: Instant) -> Vec<WatchAction> {
        // 第一步:折叠末次语义,并单独收集 rename 关系。
        let mut last: HashMap<String, LastState> = HashMap::new();
        let mut created_here: Vec<String> = Vec::new();
        let mut renames: Vec<(String, String)> = Vec::new();

        for event in &events {
            let kind = &event.event.kind;
            match kind {
                EventKind::Modify(ModifyKind::Name(RenameMode::Both))
                    if event.event.paths.len() == 2 =>
                {
                    let (Some(from), Some(to)) = (
                        self.rel_of(&event.event.paths[0]),
                        self.rel_of(&event.event.paths[1]),
                    ) else {
                        continue;
                    };
                    renames.push((from, to));
                }
                EventKind::Modify(ModifyKind::Name(RenameMode::From)) => {
                    let Some(from) = self.event_rel(&event.event) else {
                        continue;
                    };
                    self.pending_rename_from.push_back((from, now));
                }
                EventKind::Modify(ModifyKind::Name(RenameMode::To)) => {
                    let Some(to) = self.event_rel(&event.event) else {
                        continue;
                    };
                    // 与最近的 From 配对(LIFO);配对失败按新建处理。
                    let mut paired = false;
                    while let Some((from, at)) = self.pending_rename_from.back() {
                        let (from, at) = (from.clone(), *at);
                        self.pending_rename_from.pop_back();
                        if now.duration_since(at) < SETTLE_WINDOW
                            && self.probe.kind(&self.abs_of(&from)) == PathKind::Missing
                        {
                            renames.push((from, to.clone()));
                            paired = true;
                            break;
                        }
                        // 过期或来源仍在:该 from 按删除沉降。
                        self.pending_deletes.insert(from, now);
                    }
                    if !paired {
                        last.insert(to, LastState::Created);
                    }
                }
                EventKind::Create(_) | EventKind::Any => {
                    if let Some(rel) = self.event_rel(&event.event) {
                        last.insert(rel.clone(), LastState::Created);
                        created_here.push(rel);
                    }
                }
                EventKind::Modify(_) => {
                    if let Some(rel) = self.event_rel(&event.event) {
                        last.insert(rel, LastState::Modified);
                    }
                }
                EventKind::Remove(_) => {
                    if let Some(rel) = self.event_rel(&event.event) {
                        last.insert(rel, LastState::Removed);
                    }
                }
                EventKind::Access(_) | EventKind::Other => {}
            }
        }

        // 第二步:应用 rename 关系,再应用末次语义。
        let mut actions = Vec::new();
        for (from, to) in renames {
            self.pending_deletes.remove(&from);
            self.pending_deletes.remove(&to);
            last.remove(&from);
            last.remove(&to);
            actions.push(WatchAction::Renames(vec![(from, to.clone())]));
            // To 端兜底:前端前缀重映射只对既有条目生效,改名进入(新建目录、
            // txt→md 等)时树必须显式出现目标;幂等 add 与重映射交错不冲突。
            let to_abs = self.abs_of(&to);
            match self.probe.kind(&to_abs) {
                PathKind::Directory if self.can_rescan_dir(&to_abs, now) => {
                    actions.push(WatchAction::RescanDir(to_abs));
                }
                PathKind::File if is_content_extension(&to_abs) => {
                    actions.extend(self.add_entry_actions(&to));
                }
                _ => {}
            }
        }

        for (rel, state) in &last {
            let abs = self.abs_of(rel);
            match state {
                LastState::Created => {
                    self.pending_deletes.remove(rel);
                    match self.probe.kind(&abs) {
                        PathKind::Directory if self.can_rescan_dir(&abs, now) => {
                            actions.push(WatchAction::RescanDir(abs));
                        }
                        PathKind::File if is_content_extension(&abs) => {
                            actions.extend(self.add_entry_actions(rel));
                            actions.push(WatchAction::FileChanged(FileChange {
                                relative_path: rel.clone(),
                                semantic: ChangeSemantic::Created,
                            }));
                        }
                        _ => {}
                    }
                }
                LastState::Modified => {
                    self.pending_deletes.remove(rel);
                    match self.probe.kind(&abs) {
                        PathKind::File if is_content_extension(&abs) => {
                            // 幂等 add patch:新文件以 Modify 收尾时保证节点存在。
                            actions.extend(self.add_entry_actions(rel));
                            // 批内出现过 Create 的路径保持"新建"语义
                            // (Windows 上创建带内容必然伴随 Modify(Any) 噪声)。
                            let semantic = if created_here.iter().any(|p| p == rel) {
                                ChangeSemantic::Created
                            } else {
                                ChangeSemantic::Modified
                            };
                            actions.push(WatchAction::FileChanged(FileChange {
                                relative_path: rel.clone(),
                                semantic,
                            }));
                        }
                        _ => {}
                    }
                }
                LastState::Removed => {
                    // 移入沉降而非立即删除(原子保存会让目标短暂消失)。
                    self.pending_deletes
                        .entry(rel.clone())
                        .or_insert_with(|| now);
                }
            }
        }

        actions
    }

    /// 事件的第一个路径 → 工作区相对斜杠路径;越界/命中排除规则返回 None。
    fn event_rel(&self, event: &Event) -> Option<String> {
        let abs = event.paths.first()?;
        self.rel_of(abs)
    }

    fn rel_of(&self, abs: &Path) -> Option<String> {
        let rel = relative_slash(&self.root, abs)?;
        if rel.is_empty() {
            return None;
        }
        if self.exclude.iter().any(|pattern| pattern.is_match(&rel)) {
            return None;
        }
        Some(rel)
    }

    fn abs_of(&self, rel: &str) -> PathBuf {
        self.root.join(rel)
    }

    /// 为相对路径文档补发祖先目录与自身节点。
    fn add_entry_actions(&mut self, rel: &str) -> Vec<WatchAction> {
        let mut batch: Vec<TreeEntry> = Vec::new();
        push_ancestor_directories(Path::new(rel), &mut self.emitted_dirs, &mut batch);
        batch.push(TreeEntry {
            id: rel.to_string(),
            parent_id: parent_id_of(rel),
            kind: TreeEntryKind::File,
            name: Path::new(rel)
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| rel.to_string()),
            relative_path: rel.to_string(),
        });
        vec![WatchAction::Entries(batch)]
    }

    fn can_rescan_dir(&mut self, abs: &PathBuf, now: Instant) -> bool {
        match self.recent_dir_rescans.get(abs) {
            Some(at) if now.duration_since(*at) < DIR_RESCAN_COOLDOWN => false,
            _ => {
                self.recent_dir_rescans.insert(abs.clone(), now);
                true
            }
        }
    }
}

// ---------------------------------------------------------------------------
// 排除规则感知的文件 ID 缓存
// ---------------------------------------------------------------------------

/// debouncer 的默认缓存(`FileIdMap`)在 `watch()` 时对整棵子树做一次
/// WalkDir 并逐文件读取 file id;对含 `node_modules` / `.git` 等工作区,
/// 这一步实测可达数十秒且不可取消——切换工作区时 `stop()` 的 join 会被
/// 它拖住,导致窗口长时间无响应。这里用与扫描/监听同一份排除规则剪枝:
/// 被排除的子树本就不会产生任何被采纳的事件,无需为其付出遍历代价;
/// 非排除部分保持与 `FileIdMap` 一致的语义,供 debouncer 做改名缝合。
struct WorkspaceIdCache {
    root: PathBuf,
    exclude: Vec<Regex>,
    ids: HashMap<PathBuf, FileId>,
}

impl WorkspaceIdCache {
    fn new(root: PathBuf, exclude: Vec<Regex>) -> Self {
        Self {
            root,
            exclude,
            ids: HashMap::new(),
        }
    }

    /// 路径是否落在工作区的非排除区域(根目录本身恒允许)。
    fn allows(&self, path: &Path) -> bool {
        match relative_slash(&self.root, path) {
            Some(rel) if !rel.is_empty() => {
                !self.exclude.iter().any(|pattern| pattern.is_match(&rel))
            }
            _ => true,
        }
    }

    fn insert(&mut self, path: &Path) {
        if !self.allows(path) {
            return;
        }
        if let Ok(id) = get_file_id(path) {
            self.ids.insert(path.to_path_buf(), id);
        }
    }
}

impl FileIdCache for WorkspaceIdCache {
    fn cached_file_id(&self, path: &Path) -> Option<&FileId> {
        self.ids.get(path)
    }

    fn add_path(&mut self, path: &Path, recursive_mode: RecursiveMode) {
        // 直接落在排除子树里的新建路径(如 node_modules/new-pkg)不遍历。
        if !self.allows(path) {
            return;
        }
        if recursive_mode == RecursiveMode::NonRecursive {
            self.insert(path);
            return;
        }

        let mut found: Vec<(PathBuf, FileId)> = Vec::new();
        let walker = WalkDir::new(path)
            .follow_links(false)
            .into_iter()
            .filter_entry(|entry| self.allows(entry.path()));
        for entry in walker {
            let Ok(entry) = entry else { continue };
            if let Ok(id) = get_file_id(entry.path()) {
                found.push((entry.into_path(), id));
            }
        }
        for (path, id) in found {
            self.ids.insert(path, id);
        }
    }

    fn remove_path(&mut self, path: &Path) {
        self.ids.retain(|p, _| !p.starts_with(path));
    }
}

#[cfg(test)]
mod cache_tests {
    use super::{WorkspaceIdCache, compile_exclude_patterns};
    use crate::persistence::preset_exclude_patterns;
    use notify::RecursiveMode;
    use notify_debouncer_full::FileIdCache;
    use std::fs;

    fn seeded_cache() -> (tempfile::TempDir, std::path::PathBuf, WorkspaceIdCache) {
        let temp = tempfile::tempdir().expect("tempdir");
        let root = temp.path().join("ws");
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        fs::create_dir_all(root.join(".git/objects")).unwrap();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("guide.md"), "# g").unwrap();
        fs::write(root.join("node_modules/pkg/readme.md"), "# r").unwrap();
        fs::write(root.join(".git/objects/ab"), "x").unwrap();
        fs::write(root.join("src/more.md"), "# m").unwrap();

        let mut cache = WorkspaceIdCache::new(
            root.clone(),
            compile_exclude_patterns(&preset_exclude_patterns()),
        );
        cache.add_path(&root, RecursiveMode::Recursive);
        (temp, root, cache)
    }

    #[test]
    fn cache_prunes_excluded_subtrees() {
        let (_temp, root, cache) = seeded_cache();

        assert!(cache.cached_file_id(&root.join("guide.md")).is_some());
        assert!(cache.cached_file_id(&root.join("src/more.md")).is_some());
        assert!(cache.cached_file_id(&root.join("node_modules")).is_none());
        assert!(
            cache
                .cached_file_id(&root.join("node_modules/pkg/readme.md"))
                .is_none()
        );
        assert!(
            cache
                .cached_file_id(&root.join(".git/objects/ab"))
                .is_none()
        );
    }

    #[test]
    fn cache_ignores_new_paths_under_excluded_dirs() {
        let (_temp, root, mut cache) = seeded_cache();
        let excluded_dir = root.join("node_modules/new-pkg");
        fs::create_dir_all(&excluded_dir).unwrap();
        fs::write(excluded_dir.join("x.md"), "# x").unwrap();

        cache.add_path(&excluded_dir, RecursiveMode::Recursive);

        assert!(cache.cached_file_id(&excluded_dir).is_none());
        assert!(cache.cached_file_id(&excluded_dir.join("x.md")).is_none());
        // 非排除区域的新路径正常入缓存。
        let inside = root.join("src/new.md");
        fs::write(&inside, "# n").unwrap();
        cache.add_path(&inside, RecursiveMode::NonRecursive);
        assert!(cache.cached_file_id(&inside).is_some());
    }
}

// ---------------------------------------------------------------------------
// 监听会话:专用线程 + 事件发射 + 扫描期缓冲(设计 D6/D9)
// ---------------------------------------------------------------------------

/// 监听会话控制句柄(设计 D9):切换工作区时先停旧监听再开新监听。
pub struct ActiveWatch {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl ActiveWatch {
    /// 请求停止监听,**不等待线程结束**(不 join)。
    ///
    /// 监听线程可能正阻塞在 debouncer 初始化遍历等不可取消的工作里
    /// (历史事故:大工作区首次 `watch()` 全树收集 file id,耗时数十秒),
    /// join 会把工作区切换拖入长时间停顿乃至窗口假死。所有 watch 事件
    /// 携带 `opened_at` 世代令牌,旧线程的残余事件会被前端拒绝;线程在
    /// 当前工作结束后检查 stop 标志自行退出。
    pub fn stop(mut self) {
        self.stop.store(true, Ordering::SeqCst);
        let _ = self.handle.take();
    }
}

/// 启动监听会话(设计 D6:调用方保证在扫描启动之前调用)。
///
/// - `root` 必须是规范化后的工作区根目录;
/// - `opened_at` 是本次工作区打开时间,所有事件以它为世代令牌;
/// - `exclude_patterns` 与扫描共用同一份规则(设计 D3)。
pub fn start_session(
    app: AppHandle,
    root: PathBuf,
    opened_at: u64,
    exclude_patterns: Vec<String>,
) -> ActiveWatch {
    let stop = Arc::new(AtomicBool::new(false));
    let stop_flag = Arc::clone(&stop);
    let handle = std::thread::spawn(move || {
        run_listener(app, root, opened_at, exclude_patterns, stop_flag);
    });
    ActiveWatch {
        stop,
        handle: Some(handle),
    }
}

fn run_listener(
    app: AppHandle,
    root: PathBuf,
    opened_at: u64,
    exclude_patterns: Vec<String>,
    stop: Arc<AtomicBool>,
) {
    // 预留管线(设计 D8):有界通道 + 本轮 no-op 消费者。
    let (analyzer_tx, analyzer_rx) = sync_channel::<FileChange>(ANALYZER_CHANNEL_CAPACITY);
    std::thread::spawn(move || {
        let mut sink = NoopAnalyzer;
        while let Ok(change) = analyzer_rx.recv() {
            sink.on_file_change(change);
        }
    });

    let (debounce_tx, debounce_rx) = std::sync::mpsc::channel::<DebounceEventResult>();
    let cache = WorkspaceIdCache::new(root.clone(), compile_exclude_patterns(&exclude_patterns));
    let Ok(mut debouncer) = new_debouncer_opt::<_, RecommendedWatcher, _>(
        SETTLE_WINDOW,
        None,
        debounce_tx,
        cache,
        Config::default(),
    ) else {
        eprintln!("[watch] failed to start listener for {}", root.display());
        return;
    };
    if let Err(error) = debouncer.watch(&root, RecursiveMode::Recursive) {
        eprintln!("[watch] cannot watch {}: {error}", root.display());
        return;
    }

    let mut scan_buffer: Vec<DebouncedEvent> = Vec::new();
    let mut engine = WatchEngine::new(root.clone(), &exclude_patterns, Box::new(MetadataProbe));
    let mut emitter = WatchEmitter {
        app: app.clone(),
        opened_at,
        entries_buf: Vec::new(),
        deleted_buf: Vec::new(),
        renames_buf: Vec::new(),
        changed_buf: Vec::new(),
        analyzer_tx,
    };

    loop {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        let scan_busy = app.state::<AppState>().scan_in_progress();

        match debounce_rx.recv_timeout(SETTLE_WINDOW) {
            Ok(Ok(events)) => {
                let now = Instant::now();
                let mut all = Vec::new();
                if scan_busy {
                    scan_buffer.extend(events);
                } else {
                    // 扫描刚结束:先对账缓冲,再处理当前批(设计 D6)。
                    if !scan_buffer.is_empty() {
                        all.append(&mut engine.push_batch(std::mem::take(&mut scan_buffer), now));
                    }
                    all.append(&mut engine.push_batch(events, now));
                    for action in all {
                        emitter.dispatch(action, &mut engine, now);
                    }
                    emitter.flush_all();
                }
            }
            Ok(Err(errors)) => {
                // 溢出/rescan 类错误 → 防抖全量重扫兜底(设计 D7)。
                eprintln!("[watch] listener errors: {errors:?}; fall back to full rescan");
                let now = Instant::now();
                if !scan_busy && let Some(action) = engine.request_rescan(now) {
                    emitter.dispatch(action, &mut engine, now);
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
                // 空 tick:执行沉降(过期删除/rename-from/重扫请求)。
                let now = Instant::now();
                if !scan_busy {
                    let mut all = Vec::new();
                    if !scan_buffer.is_empty() {
                        all.append(&mut engine.push_batch(std::mem::take(&mut scan_buffer), now));
                    }
                    all.append(&mut engine.tick(now));
                    for action in all {
                        emitter.dispatch(action, &mut engine, now);
                    }
                    emitter.flush_all();
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }

    // debouncer 随 Drop 结束内部线程;监听线程退出后预留管线通道随之关闭。
    drop(debouncer);
}

/// 事件发射/管线投递的批次缓存:树条目按批(≤200)发出,删除与改名即时发出。
struct WatchEmitter {
    app: AppHandle,
    opened_at: u64,
    entries_buf: Vec<TreeEntry>,
    deleted_buf: Vec<String>,
    renames_buf: Vec<RenamePair>,
    changed_buf: Vec<FileChange>,
    analyzer_tx: SyncSender<FileChange>,
}

impl WatchEmitter {
    fn dispatch(&mut self, action: WatchAction, engine: &mut WatchEngine, now: Instant) {
        match action {
            WatchAction::Entries(entries) => {
                self.entries_buf.extend(entries);
                if self.entries_buf.len() >= BATCH_SIZE {
                    self.flush_entries();
                }
            }
            WatchAction::Deletes(paths) => self.deleted_buf.extend(paths),
            WatchAction::Renames(pairs) => {
                self.renames_buf
                    .extend(pairs.into_iter().map(|(from, to)| RenamePair { from, to }));
                if self.renames_buf.len() >= BATCH_SIZE {
                    self.flush_renames();
                }
            }
            WatchAction::RescanDir(dir) => {
                spawn_dir_rescan(self.app.clone(), self.opened_at, dir, engine);
            }
            WatchAction::FullRescan => {
                let payload = WatchRescanPayload {
                    opened_at: self.opened_at,
                };
                let _ = self.app.emit(EVENT_RESCAN, payload);
            }
            WatchAction::FileChanged(change) => {
                match self.analyzer_tx.try_send(change.clone()) {
                    Ok(()) => {}
                    Err(TrySendError::Full(_)) => {
                        // 背压兜底(设计 D8):以一次全量重扫代替无界堆积。
                        if let Some(action) = engine.request_rescan(now) {
                            self.dispatch(action, engine, now);
                        }
                    }
                    Err(TrySendError::Disconnected(_)) => {}
                }
                // 前端事件线(预留):change-annotations 等后续能力直接消费,
                // 本轮前端不做任何展示。
                self.changed_buf.push(change);
                if self.changed_buf.len() >= BATCH_SIZE {
                    self.flush_changed();
                }
            }
        }
    }

    fn flush_entries(&mut self) {
        if self.entries_buf.is_empty() {
            return;
        }
        let payload = WatchEntriesPayload {
            opened_at: self.opened_at,
            entries: std::mem::take(&mut self.entries_buf),
        };
        let _ = self.app.emit(EVENT_ENTRIES, payload);
    }

    fn flush_deleted(&mut self) {
        if self.deleted_buf.is_empty() {
            return;
        }
        let payload = WatchDeletedPayload {
            opened_at: self.opened_at,
            paths: std::mem::take(&mut self.deleted_buf),
        };
        let _ = self.app.emit(EVENT_DELETED, payload);
    }

    fn flush_renames(&mut self) {
        if self.renames_buf.is_empty() {
            return;
        }
        let payload = WatchRenamedPayload {
            opened_at: self.opened_at,
            renames: std::mem::take(&mut self.renames_buf),
        };
        let _ = self.app.emit(EVENT_RENAMED, payload);
    }

    fn flush_changed(&mut self) {
        if self.changed_buf.is_empty() {
            return;
        }
        let payload = WatchChangedPayload {
            opened_at: self.opened_at,
            changes: std::mem::take(&mut self.changed_buf),
        };
        let _ = self.app.emit(EVENT_CHANGED, payload);
    }

    fn flush_all(&mut self) {
        self.flush_entries();
        self.flush_deleted();
        self.flush_renames();
        self.flush_changed();
    }
}

/// 把定点重扫产出的条目映射到工作区坐标系:子树扫描相对路径前加目录
/// 相对前缀;扫不到父级的顶层条目归到新目录节点之下(设计 D4)。
fn prefix_tree_entry(mut entry: TreeEntry, prefix: &str) -> TreeEntry {
    entry.id = format!("{prefix}/{}", entry.id);
    entry.relative_path = entry.id.clone();
    entry.parent_id = match entry.parent_id {
        Some(parent) => Some(format!("{prefix}/{parent}")),
        None => Some(prefix.to_string()),
    };
    entry
}

/// 同步执行一次定点重扫:发现文档时返回"祖先链 + 目录节点 + 前缀映射后的
/// 子树条目",空目录返回空(与生产 spawn 同语义)。
/// 供集成测试与调试复用;生产线程走 spawn_dir_rescan 的流式观察者。
pub fn rescan_dir_entries(dir: &Path, prefix: &str) -> Vec<TreeEntry> {
    let mut subtree: Vec<TreeEntry> = Vec::new();

    struct Collector<'a> {
        prefix: &'a str,
        buf: &'a mut Vec<TreeEntry>,
    }
    impl ScanObserver for Collector<'_> {
        fn on_batch(&mut self, batch: ScanBatch) {
            for entry in batch.entries {
                self.buf.push(prefix_tree_entry(entry, self.prefix));
            }
        }
        fn on_warning(&mut self, _warning: ScanWarning) {}
    }

    let cancel = AtomicBool::new(false);
    let mut collector = Collector {
        prefix,
        buf: &mut subtree,
    };
    let _ = run_scan(
        dir,
        &cancel,
        &mut collector,
        &ScanOptions { exclude: vec![] },
    );
    if subtree.is_empty() {
        return subtree;
    }
    let mut emitted: BTreeSet<String> = BTreeSet::new();
    let mut leading: Vec<TreeEntry> = Vec::new();
    push_ancestor_directories(Path::new(prefix), &mut emitted, &mut leading);
    leading.push(TreeEntry {
        id: prefix.to_string(),
        parent_id: parent_id_of(prefix),
        kind: TreeEntryKind::Directory,
        name: prefix.rsplit('/').next().unwrap_or(prefix).to_string(),
        relative_path: prefix.to_string(),
    });
    leading.append(&mut subtree);
    leading
}

/// 定点重扫子线程(设计 D4):复用 run_scan 扫描新目录,将结果加上目录
/// 相对前缀后以 watch://entries 批发出。目录自身与祖先节点仅在发现文档时
/// 一并补发(空目录不出现在树中)。绕过前端世代令牌的旧事件会被前端拒绝,
/// 无需另行取消。
fn spawn_dir_rescan(app: AppHandle, opened_at: u64, dir: PathBuf, engine: &WatchEngine) {
    let exclude = engine
        .exclude
        .iter()
        .map(|pattern| pattern.as_str().to_string())
        .collect::<Vec<_>>();
    let Some(prefix) = relative_slash(&engine.root, &dir) else {
        return;
    };
    if prefix.is_empty() {
        return;
    }

    std::thread::spawn(move || {
        // 延迟一个沉降窗口再扫描:目录创建的瞬间,RDCW 对新子目录的覆盖
        // 存在竞态窗口,立即扫描会拿到空目录;+200ms 的单次扫描可抓住
        // 窗口期的子项,之后的变更由正常事件流交付。
        std::thread::sleep(SETTLE_WINDOW);

        let options = ScanOptions { exclude };
        let mut subtree: Vec<TreeEntry> = Vec::new();

        struct PrefixObserver<'a> {
            app: &'a AppHandle,
            opened_at: u64,
            prefix: &'a str,
            buf: &'a mut Vec<TreeEntry>,
        }
        impl ScanObserver for PrefixObserver<'_> {
            fn on_batch(&mut self, batch: ScanBatch) {
                for entry in batch.entries {
                    self.buf.push(prefix_tree_entry(entry, self.prefix));
                }
                if self.buf.len() >= BATCH_SIZE {
                    self.flush();
                }
            }

            fn on_warning(&mut self, _warning: ScanWarning) {}
        }
        impl PrefixObserver<'_> {
            fn flush(&mut self) {
                if self.buf.is_empty() {
                    return;
                }
                let payload = WatchEntriesPayload {
                    opened_at: self.opened_at,
                    entries: std::mem::take(self.buf),
                };
                let _ = self.app.emit(EVENT_ENTRIES, payload);
            }
        }

        let cancel = AtomicBool::new(false);
        let mut observer = PrefixObserver {
            app: &app,
            opened_at,
            prefix: &prefix,
            buf: &mut subtree,
        };
        let _ = run_scan(&dir, &cancel, &mut observer, &options);

        // 只有发现文档才补发祖先链与目录节点(空目录不产生任何条目)。
        if !subtree.is_empty() {
            let mut emitted: BTreeSet<String> = BTreeSet::new();
            let mut leading: Vec<TreeEntry> = Vec::new();
            push_ancestor_directories(Path::new(&prefix), &mut emitted, &mut leading);
            leading.push(TreeEntry {
                id: prefix.clone(),
                parent_id: parent_id_of(&prefix),
                kind: TreeEntryKind::Directory,
                name: Path::new(&prefix)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| prefix.clone()),
                relative_path: prefix.clone(),
            });
            leading.append(&mut subtree);
            let payload = WatchEntriesPayload {
                opened_at,
                entries: leading,
            };
            let _ = app.emit(EVENT_ENTRIES, payload);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use notify::event::ModifyKind;
    use std::collections::HashMap;

    const WINDOW: Duration = SETTLE_WINDOW;

    struct TestProbe {
        map: HashMap<PathBuf, PathKind>,
    }

    impl PathProbe for TestProbe {
        fn kind(&self, abs: &Path) -> PathKind {
            self.map.get(abs).copied().unwrap_or(PathKind::Missing)
        }
    }

    fn root() -> PathBuf {
        PathBuf::from(r"C:\ws")
    }

    fn ev(kind: EventKind, root: &Path, rel: &str) -> DebouncedEvent {
        DebouncedEvent {
            event: Event {
                kind,
                paths: vec![root.join(rel)],
                attrs: Default::default(),
            },
            time: Instant::now(),
        }
    }

    fn rename_ev(root: &Path, rel_from: &str, rel_to: &str) -> DebouncedEvent {
        DebouncedEvent {
            event: Event {
                kind: EventKind::Modify(ModifyKind::Name(RenameMode::Both)),
                paths: vec![root.join(rel_from), root.join(rel_to)],
                attrs: Default::default(),
            },
            time: Instant::now(),
        }
    }

    fn engine_with(files: &[&str], dirs: &[&str]) -> WatchEngine {
        let root = root();
        let mut map = HashMap::new();
        for rel in files {
            map.insert(root.join(rel), PathKind::File);
        }
        for rel in dirs {
            map.insert(root.join(rel), PathKind::Directory);
        }
        WatchEngine::new(root, &[], Box::new(TestProbe { map }))
    }

    #[test]
    fn filters_non_doc_files_and_excluded_paths() {
        let root = root();
        let mut engine = WatchEngine::new(
            root.clone(),
            &["(^|/)node_modules(/|$)".to_string()],
            Box::new(TestProbe {
                map: [(root.join("assets"), PathKind::Directory)].into(),
            }),
        );
        let now = Instant::now();

        // 非文档扩展名 → 无动作。
        assert!(
            engine
                .push_batch(
                    vec![ev(
                        EventKind::Create(notify::event::CreateKind::Any),
                        &root,
                        "src/a.js"
                    )],
                    now
                )
                .is_empty()
        );
        // 命中排除规则 → 无动作。
        assert!(
            engine
                .push_batch(
                    vec![ev(
                        EventKind::Create(notify::event::CreateKind::Any),
                        &root,
                        "node_modules/x.md"
                    )],
                    now
                )
                .is_empty()
        );
        // 目录事件不被扩展名过滤 → 定点重扫。
        let actions = engine.push_batch(
            vec![ev(
                EventKind::Create(notify::event::CreateKind::Any),
                &root,
                "assets",
            )],
            now,
        );
        assert_eq!(actions, vec![WatchAction::RescanDir(root.join("assets"))]);
    }

    #[test]
    fn deletion_settles_then_delivers_or_revives() {
        let root = root();
        let mut engine = engine_with(&[], &[]);
        let t0 = Instant::now();

        // 删除不立即交付。
        let actions = engine.push_batch(
            vec![ev(
                EventKind::Remove(notify::event::RemoveKind::Any),
                &root,
                "x.md",
            )],
            t0,
        );
        assert!(actions.is_empty());
        // 窗口内不动。
        assert!(engine.tick(t0 + WINDOW / 2).is_empty());
        // 过期后交付。
        let actions = engine.tick(t0 + WINDOW + Duration::from_millis(1));
        assert_eq!(
            actions,
            vec![WatchAction::Deletes(vec!["x.md".to_string()])]
        );

        // 复活:删除 → 后续 Create 取消沉降。
        let mut engine = engine_with(&["b.md"], &[]);
        engine.push_batch(
            vec![ev(
                EventKind::Remove(notify::event::RemoveKind::Any),
                &root,
                "b.md",
            )],
            t0,
        );
        assert_eq!(engine.pending_deletes.len(), 1);
        engine.push_batch(
            vec![
                ev(
                    EventKind::Create(notify::event::CreateKind::Any),
                    &root,
                    "b.md",
                ),
                ev(EventKind::Modify(ModifyKind::Any), &root, "b.md"),
            ],
            t0 + WINDOW / 2,
        );
        assert_eq!(engine.pending_deletes.len(), 0);
        assert!(
            engine
                .tick(t0 + WINDOW + Duration::from_millis(1))
                .is_empty()
        );
    }

    #[test]
    fn atomic_save_noise_never_flickers_deletion() {
        // 场景:编辑器原子保存已存在文档。探针观测的序列为
        // 批次1 = C,M,R(目标短暂消失),批次2 = C,M(复活)。
        let root = root();
        let mut engine = engine_with(&["b.md"], &[]);
        let t0 = Instant::now();
        let _ = engine.push_batch(
            vec![
                ev(
                    EventKind::Create(notify::event::CreateKind::Any),
                    &root,
                    "b.md",
                ),
                ev(EventKind::Modify(ModifyKind::Any), &root, "b.md"),
                ev(
                    EventKind::Remove(notify::event::RemoveKind::Any),
                    &root,
                    "b.md",
                ),
            ],
            t0,
        );
        let _ = engine.push_batch(
            vec![
                ev(
                    EventKind::Create(notify::event::CreateKind::Any),
                    &root,
                    "b.md",
                ),
                ev(EventKind::Modify(ModifyKind::Any), &root, "b.md"),
            ],
            t0 + WINDOW,
        );
        // 到期 tick:路径存在于磁盘 → 不交付删除、不留残存。
        assert!(
            engine
                .tick(t0 + WINDOW + Duration::from_millis(1))
                .is_empty()
        );
        assert_eq!(engine.pending_deletes.len(), 0);
    }

    #[test]
    fn revived_after_expiry_check_is_not_deleted() {
        // tick 到期的路径已复活(存在)时同样不产生删除。
        let root = root();
        let mut engine = engine_with(&["b.md"], &[]);
        let t0 = Instant::now();
        let _ = engine.push_batch(
            vec![ev(
                EventKind::Remove(notify::event::RemoveKind::Any),
                &root,
                "b.md",
            )],
            t0,
        );
        assert!(
            engine
                .tick(t0 + WINDOW + Duration::from_millis(1))
                .is_empty()
        );
        assert_eq!(engine.pending_deletes.len(), 0);
    }

    #[test]
    fn atomic_save_reports_modified_to_pipeline() {
        let root = root();
        let mut engine = engine_with(&["b.md"], &[]);
        let t0 = Instant::now();
        engine.push_batch(
            vec![
                ev(
                    EventKind::Create(notify::event::CreateKind::Any),
                    &root,
                    "b.md",
                ),
                ev(EventKind::Modify(ModifyKind::Any), &root, "b.md"),
            ],
            t0,
        );
        let actions = engine.push_batch(
            vec![ev(EventKind::Modify(ModifyKind::Any), &root, "b.md")],
            t0 + WINDOW,
        );
        assert!(actions.contains(&WatchAction::FileChanged(FileChange {
            relative_path: "b.md".to_string(),
            semantic: ChangeSemantic::Modified,
        })));
    }

    #[test]
    fn rename_both_emits_prefix_pair() {
        let root = root();
        let mut engine = engine_with(&[], &[]);
        let t0 = Instant::now();
        let actions = engine.push_batch(vec![rename_ev(&root, "c.md", "d.md")], t0);
        assert_eq!(
            actions,
            vec![WatchAction::Renames(vec![(
                "c.md".to_string(),
                "d.md".to_string()
            )])]
        );
        // 改名目标不重复计为新建。
        assert!(!actions.iter().any(|a| matches!(a, WatchAction::Entries(_))));
    }

    #[test]
    fn rename_to_doc_creates_node() {
        // rename 进入文档扩展名(如 txt→md、从未入树的目标):前端重映射
        // 是空操作,引擎必须补发目标节点。
        let root = root();
        let mut engine = engine_with(&["d.md"], &[]);
        let t0 = Instant::now();
        let actions = engine.push_batch(vec![rename_ev(&root, "tmp.txt", "d.md")], t0);
        assert!(actions.contains(&WatchAction::Renames(vec![(
            "tmp.txt".to_string(),
            "d.md".to_string()
        )])));
        let entries: Vec<TreeEntry> = actions
            .iter()
            .flat_map(|a| match a {
                WatchAction::Entries(entries) => entries.clone(),
                _ => Vec::new(),
            })
            .collect();
        assert!(
            entries.iter().any(|e| e.id == "d.md"),
            "改名目标必须补发节点,got: {:?}",
            entries
        );
    }

    #[test]
    fn rename_to_dir_triggers_rescan() {
        let root = root();
        let mut engine = engine_with(&[], &["incoming"]);
        let t0 = Instant::now();
        let actions = engine.push_batch(vec![rename_ev(&root, "staging", "incoming")], t0);
        assert!(actions.contains(&WatchAction::Renames(vec![(
            "staging".to_string(),
            "incoming".to_string()
        )])));
        assert!(actions.contains(&WatchAction::RescanDir(root.join("incoming"))));
    }

    #[test]
    fn split_rename_from_to_pairs_across_batches() {
        let root = root();
        let mut engine = engine_with(&[], &[]);
        let t0 = Instant::now();

        let from = DebouncedEvent {
            event: Event {
                kind: EventKind::Modify(ModifyKind::Name(RenameMode::From)),
                paths: vec![root.join("c.md")],
                attrs: Default::default(),
            },
            time: t0,
        };
        let to = DebouncedEvent {
            event: Event {
                kind: EventKind::Modify(ModifyKind::Name(RenameMode::To)),
                paths: vec![root.join("d.md")],
                attrs: Default::default(),
            },
            time: t0 + WINDOW / 2,
        };
        assert!(engine.push_batch(vec![from], t0).is_empty());
        let actions = engine.push_batch(vec![to], t0 + WINDOW / 2);
        assert_eq!(
            actions,
            vec![WatchAction::Renames(vec![(
                "c.md".to_string(),
                "d.md".to_string()
            )])]
        );
    }

    #[test]
    fn rename_from_without_to_settles_as_delete() {
        // From 无配对 = 移出工作区:路径在磁盘上已不存在。
        let root = root();
        let mut engine = engine_with(&[], &[]);
        let t0 = Instant::now();

        let from = DebouncedEvent {
            event: Event {
                kind: EventKind::Modify(ModifyKind::Name(RenameMode::From)),
                paths: vec![root.join("c.md")],
                attrs: Default::default(),
            },
            time: t0,
        };
        assert!(engine.push_batch(vec![from], t0).is_empty());
        // From 过期 → 转入删除沉降;再过一个窗口交付删除。
        assert!(
            engine
                .tick(t0 + WINDOW + Duration::from_millis(1))
                .is_empty()
        );
        let actions = engine.tick(t0 + 2 * WINDOW + Duration::from_millis(1));
        assert_eq!(
            actions,
            vec![WatchAction::Deletes(vec!["c.md".to_string()])]
        );
    }

    #[test]
    fn dir_creation_triggers_targeted_rescan_with_cooldown() {
        let root = root();
        let mut engine = engine_with(&[], &["assets"]);
        let t0 = Instant::now();
        let actions = engine.push_batch(
            vec![ev(
                EventKind::Create(notify::event::CreateKind::Any),
                &root,
                "assets",
            )],
            t0,
        );
        assert_eq!(actions, vec![WatchAction::RescanDir(root.join("assets"))]);
        // 冷却期内同名事件不重复触发。
        let actions = engine.push_batch(
            vec![ev(
                EventKind::Create(notify::event::CreateKind::Any),
                &root,
                "assets",
            )],
            t0 + WINDOW / 2,
        );
        assert!(actions.is_empty());
    }

    #[test]
    fn new_file_add_completes_ancestors() {
        let root = root();
        let mut engine = engine_with(&["docs/a/b.md"], &[]);
        let t0 = Instant::now();
        let actions = engine.push_batch(
            vec![ev(
                EventKind::Create(notify::event::CreateKind::Any),
                &root,
                "docs/a/b.md",
            )],
            t0,
        );
        let entries: Vec<TreeEntry> = actions
            .into_iter()
            .filter_map(|a| match a {
                WatchAction::Entries(entries) => Some(entries),
                _ => None,
            })
            .flatten()
            .collect();
        let ids: Vec<&str> = entries.iter().map(|e| e.id.as_str()).collect();
        assert!(ids.contains(&"docs"));
        assert!(ids.contains(&"docs/a"));
        assert!(ids.contains(&"docs/a/b.md"));
        let file = entries.iter().find(|e| e.id == "docs/a/b.md").unwrap();
        assert_eq!(file.parent_id.as_deref(), Some("docs/a"));
    }

    #[test]
    fn dir_rescan_entries_get_workspace_prefix() {
        // 任务 2.4:定点重扫条目映射到工作区坐标系。
        let entry = TreeEntry {
            id: "nested/readme.md".to_string(),
            parent_id: Some("nested".to_string()),
            kind: TreeEntryKind::File,
            name: "readme.md".to_string(),
            relative_path: "nested/readme.md".to_string(),
        };
        let mapped = prefix_tree_entry(entry, "docs/a");
        assert_eq!(mapped.id, "docs/a/nested/readme.md");
        assert_eq!(mapped.parent_id.as_deref(), Some("docs/a/nested"));

        let top_level = TreeEntry {
            id: "readme.md".to_string(),
            parent_id: None,
            kind: TreeEntryKind::File,
            name: "readme.md".to_string(),
            relative_path: "readme.md".to_string(),
        };
        let mapped = prefix_tree_entry(top_level, "docs/a");
        assert_eq!(mapped.id, "docs/a/readme.md");
        assert_eq!(mapped.parent_id.as_deref(), Some("docs/a"));
    }

    #[test]
    fn modified_new_file_also_adds_entry() {
        let root = root();
        let mut engine = engine_with(&["new.md"], &[]);
        let t0 = Instant::now();
        // 新文件只收到 Modify(未收到 Create)时按 Modify 收尾:补节点 + 管线。
        let actions = engine.push_batch(
            vec![ev(EventKind::Modify(ModifyKind::Any), &root, "new.md")],
            t0,
        );
        assert!(actions.iter().any(|a| matches!(a, WatchAction::Entries(_))));
        assert!(actions.contains(&WatchAction::FileChanged(FileChange {
            relative_path: "new.md".to_string(),
            semantic: ChangeSemantic::Modified,
        })));
    }
}
