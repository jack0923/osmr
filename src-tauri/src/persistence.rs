//! 工作区持久化:最近工作区注册表 + 每工作区一份 namespaced 数据容器,
//! 全部位于应用数据目录(`<app_data_dir>/mdreader`)之下(workspace-persistence
//! 设计 D1)。写入一律原子(temp file + rename)并由单一 Mutex 串行保护;
//! 读取容错:文件缺失或损坏一律退化为空状态,不产生用户可见错误。

use crate::error::{AppError, ErrorCode};
use crate::scan::{MAX_EXCLUDE_PATTERNS, MAX_PATTERN_LENGTH};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// 注册表条数上限(规格:达到上限时淘汰最久未打开的一条)。
pub const MAX_REGISTRY_ENTRIES: usize = 10;
/// 单个 namespace 序列化后的字节上限(规格:超限拒绝且原值保留)。
pub const MAX_NAMESPACE_BYTES: usize = 64 * 1024;
/// 扫描排除规则所在的数据命名空间。
pub const SCAN_EXCLUDE_NAMESPACE: &str = "scan-exclude";
/// 工作区身份键的十六进制长度(SHA-256 前 16 字节)。
pub const KEY_HEX_LENGTH: usize = 32;

const REGISTRY_FILE_NAME: &str = "registry.json";
const WORKSPACES_DIR_NAME: &str = "workspaces";
const DATA_FILE_NAME: &str = "data.json";
const STORE_VERSION: u32 = 1;

/// 预设排除规则(设计 D5,自前端平移):只命中路径中与名称逐字相同的整个
/// 段,大小写不敏感由 `compile_exclude_patterns` 统一处理。
pub const PRESET_EXCLUSIONS: [(&str, &str); 5] = [
    ("node_modules", "(^|/)node_modules(/|$)"),
    (".git", "(^|/)\\.git(/|$)"),
    ("target", "(^|/)target(/|$)"),
    ("dist", "(^|/)dist(/|$)"),
    (".venv", "(^|/)\\.venv(/|$)"),
];

/// 预设排除规则的正则字符串列表。
pub fn preset_exclude_patterns() -> Vec<String> {
    PRESET_EXCLUSIONS
        .iter()
        .map(|(_, pattern)| (*pattern).to_string())
        .collect()
}

/// 注册表条目:身份键 + 展示路径 + 最近打开时间(MRU 序由数组顺序表达)。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryEntry {
    pub key: String,
    pub display_path: String,
    pub last_opened_at: u64,
}

#[derive(Default, Serialize, Deserialize)]
struct RegistryFile {
    version: u32,
    #[serde(default)]
    entries: Vec<RegistryEntry>,
}

#[derive(Default, Serialize, Deserialize)]
struct WorkspaceDataFile {
    version: u32,
    #[serde(default)]
    namespaces: BTreeMap<String, Value>,
}

/// 应用数据目录下的持久化存储;同进程内由单一 Mutex 串行保护(设计 D9)。
pub struct PersistenceStore {
    root: PathBuf,
    guard: Mutex<()>,
}

impl PersistenceStore {
    pub fn at(root: impl Into<PathBuf>) -> Self {
        Self {
            root: root.into(),
            guard: Mutex::new(()),
        }
    }

    /// 由应用数据目录构造(建在其下的 `mdreader` 子目录)。
    pub fn from_app_data_dir(app_data_dir: &Path) -> Self {
        Self::at(app_data_dir.join("mdreader"))
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// 工作区身份键:规范化路径原始字节的 SHA-256 前 16 字节十六进制。
    /// 文件名不泄露路径,key 本身不含任何文件名字符;路径写法差异由
    /// canonicalize 归一,同一工作区永远派生同一 key。
    pub fn derive_key(canonical: &Path) -> String {
        let digest = Sha256::digest(canonical.as_os_str().as_encoded_bytes());
        let mut key = String::with_capacity(KEY_HEX_LENGTH);
        for byte in digest.iter().take(KEY_HEX_LENGTH / 2) {
            write!(&mut key, "{byte:02x}").expect("writing into a String cannot fail");
        }
        key
    }

    fn registry_path(&self) -> PathBuf {
        self.root.join(REGISTRY_FILE_NAME)
    }

    fn workspace_path(&self, key: &str) -> PathBuf {
        self.root
            .join(WORKSPACES_DIR_NAME)
            .join(key)
            .join(DATA_FILE_NAME)
    }

    /// 最近工作区列表(数组首项为最近);文件缺失、损坏或版本不符时为空。
    pub fn read_registry(&self) -> Vec<RegistryEntry> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        match read_envelope::<RegistryFile>(&self.registry_path()) {
            Ok(Some(file)) => file.entries,
            _ => Vec::new(),
        }
    }

    /// 登记一次打开:同 key 去重置顶,超出上限淘汰最旧,原子写。
    pub fn register(
        &self,
        key: String,
        display_path: String,
        last_opened_at: u64,
    ) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut registry =
            read_envelope::<RegistryFile>(&self.registry_path())?.unwrap_or_default();
        registry.entries.retain(|entry| entry.key != key);
        registry.entries.insert(
            0,
            RegistryEntry {
                key,
                display_path,
                last_opened_at,
            },
        );
        registry.entries.truncate(MAX_REGISTRY_ENTRIES);
        write_envelope(&self.registry_path(), &mut registry)
    }

    /// 移除条目连同其数据文件;条目或数据文件不存在同样视为成功(幂等)。
    pub fn remove(&self, key: &str) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut registry =
            read_envelope::<RegistryFile>(&self.registry_path())?.unwrap_or_default();
        registry.entries.retain(|entry| entry.key != key);
        write_envelope(&self.registry_path(), &mut registry)?;
        match fs::remove_file(self.workspace_path(key)) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(err) => Err(AppError::io(&err)),
        }
    }

    /// 读取命名空间值:未写入、容器缺失、损坏或版本不符一律返回 None,
    /// 不产生错误(规格:损坏数据读为不存在)。
    pub fn workspace_data_get(
        &self,
        key: &str,
        namespace: &str,
    ) -> Result<Option<Value>, AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let data =
            read_envelope::<WorkspaceDataFile>(&self.workspace_path(key))?.unwrap_or_default();
        Ok(data.namespaces.get(namespace).cloned())
    }

    /// 写入命名空间值:先校验序列化大小上限(超限拒绝且不动既有值),
    /// 随后原子写整个容器。
    pub fn workspace_data_set(
        &self,
        key: &str,
        namespace: &str,
        value: Value,
    ) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let serialized = serde_json::to_string(&value).expect("serde_json::Value serializes");
        if serialized.len() > MAX_NAMESPACE_BYTES {
            return Err(AppError::new(
                ErrorCode::StoreValueTooLarge,
                format!("命名空间数据超过 {MAX_NAMESPACE_BYTES} 字节上限"),
            ));
        }
        let mut data =
            read_envelope::<WorkspaceDataFile>(&self.workspace_path(key))?.unwrap_or_default();
        data.namespaces.insert(namespace.to_string(), value);
        write_envelope(&self.workspace_path(key), &mut data)
    }
}

/// 解析当前工作区的扫描排除规则(设计 D5):项目级记录存在且结构合法时
/// 整体取代预设;无法编译或超限的条目被忽略、其余照常生效;任何损坏退回预设。
pub fn resolve_scan_exclude(store: &PersistenceStore, key: &str) -> Vec<String> {
    match store.workspace_data_get(key, SCAN_EXCLUDE_NAMESPACE) {
        Ok(Some(value)) => {
            parse_scan_exclude_record(&value).unwrap_or_else(preset_exclude_patterns)
        }
        _ => preset_exclude_patterns(),
    }
}

/// 校验记录形状 `{ version: 1, patterns: [...] }`,无效条目按扫描编译的
/// 同一口径跳过(空串、超长、无法编译、超出数量上限)。
fn parse_scan_exclude_record(value: &Value) -> Option<Vec<String>> {
    let object = value.as_object()?;
    if object.get("version").and_then(Value::as_u64) != Some(1) {
        return None;
    }
    let patterns = object.get("patterns")?.as_array()?;
    let mut valid = Vec::new();
    for entry in patterns.iter().take(MAX_EXCLUDE_PATTERNS) {
        let pattern = entry.as_str()?;
        if pattern.is_empty() || pattern.len() > MAX_PATTERN_LENGTH {
            continue;
        }
        if regex::Regex::new(pattern).is_err() {
            continue;
        }
        valid.push(pattern.to_string());
    }
    Some(valid)
}

/// 读取带版本的持久化文件:不存在 → None;解析失败或版本不符 → None(容错)。
fn read_envelope<T>(path: &Path) -> Result<Option<T>, AppError>
where
    T: Default + for<'de> Deserialize<'de> + EnvelopeVersion,
{
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(AppError::io(&err)),
    };
    let file: T = match serde_json::from_slice(&bytes) {
        Ok(file) => file,
        Err(_) => return Ok(None),
    };
    if file.version() != STORE_VERSION {
        return Ok(None);
    }
    Ok(Some(file))
}

/// 原子写:临时文件 + rename,父目录按需创建;失败统一映射为存储错误码。
fn write_envelope<T: Serialize + EnvelopeVersion>(
    path: &Path,
    file: &mut T,
) -> Result<(), AppError> {
    file.set_version(STORE_VERSION);
    let bytes = serde_json::to_vec_pretty(file).expect("envelope serializes");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(write_error)?;
    }
    let temp = {
        let mut name = path.file_name().unwrap_or_default().to_os_string();
        name.push(".tmp");
        path.with_file_name(name)
    };
    fs::write(&temp, &bytes).map_err(write_error)?;
    fs::rename(&temp, path).map_err(write_error)?;
    Ok(())
}

fn write_error(err: io::Error) -> AppError {
    AppError::new(ErrorCode::StoreWriteFailed, format!("存储写入失败：{err}"))
}

trait EnvelopeVersion {
    fn version(&self) -> u32;
    fn set_version(&mut self, version: u32);
}

impl EnvelopeVersion for RegistryFile {
    fn version(&self) -> u32 {
        self.version
    }
    fn set_version(&mut self, version: u32) {
        self.version = version;
    }
}

impl EnvelopeVersion for WorkspaceDataFile {
    fn version(&self) -> u32 {
        self.version
    }
    fn set_version(&mut self, version: u32) {
        self.version = version;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use serde_json::json;

    fn temp_store() -> (tempfile::TempDir, PersistenceStore) {
        let dir = tempfile::tempdir().expect("store temp dir");
        let store = PersistenceStore::at(dir.path().to_path_buf());
        (dir, store)
    }

    #[test]
    fn derive_key_is_stable_32_char_hex() {
        let path = Path::new(r"D:\projects\mdreader");
        let key = PersistenceStore::derive_key(path);
        assert_eq!(key.len(), KEY_HEX_LENGTH);
        assert!(key.bytes().all(|b| b.is_ascii_hexdigit()));
        assert_eq!(key, PersistenceStore::derive_key(path));
        assert_ne!(
            key,
            PersistenceStore::derive_key(Path::new(r"D:\projects\other"))
        );
    }

    #[test]
    fn register_deduplicates_and_moves_to_front() {
        let (_, store) = temp_store();
        store.register("k1".into(), "D:\\a".into(), 1).unwrap();
        store.register("k2".into(), "D:\\b".into(), 2).unwrap();
        store.register("k1".into(), "D:\\a".into(), 3).unwrap();

        let entries = store.read_registry();
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].key, "k1");
        assert_eq!(entries[0].last_opened_at, 3);
        assert_eq!(entries[1].key, "k2");
    }

    #[test]
    fn register_enforces_the_cap_dropping_the_oldest() {
        let (_, store) = temp_store();
        for index in 0..(MAX_REGISTRY_ENTRIES + 2) {
            store
                .register(format!("k{index}"), format!("D:\\w{index}"), index as u64)
                .unwrap();
        }
        let entries = store.read_registry();
        assert_eq!(entries.len(), MAX_REGISTRY_ENTRIES);
        assert_eq!(entries[0].key, format!("k{}", MAX_REGISTRY_ENTRIES + 1));
        assert!(entries.iter().all(|entry| entry.key != "k0"));
        assert!(entries.iter().all(|entry| entry.key != "k1"));
    }

    #[test]
    fn corrupt_registry_reads_as_empty_and_register_recovers() {
        let (dir, store) = temp_store();
        fs::write(dir.path().join(REGISTRY_FILE_NAME), "{bad json").unwrap();
        assert!(store.read_registry().is_empty());

        store.register("k1".into(), "D:\\a".into(), 1).unwrap();
        assert_eq!(store.read_registry().len(), 1);
    }

    #[test]
    fn data_roundtrips_and_unknown_namespace_reads_as_none() {
        let (_, store) = temp_store();
        assert_eq!(store.workspace_data_get("k1", "note").unwrap(), None);
        store
            .workspace_data_set("k1", "note", json!({"v": 1}))
            .unwrap();
        assert_eq!(
            store.workspace_data_get("k1", "note").unwrap(),
            Some(json!({"v": 1}))
        );
        assert_eq!(store.workspace_data_get("k1", "other").unwrap(), None);
    }

    #[test]
    fn oversized_write_is_rejected_and_existing_value_survives() {
        let (_, store) = temp_store();
        store
            .workspace_data_set("k1", "note", json!("keep me"))
            .unwrap();
        let too_big = json!({ "blob": "x".repeat(MAX_NAMESPACE_BYTES) });
        let err = store.workspace_data_set("k1", "note", too_big).unwrap_err();
        assert_eq!(err.code, ErrorCode::StoreValueTooLarge);
        assert_eq!(
            store.workspace_data_get("k1", "note").unwrap(),
            Some(json!("keep me"))
        );
    }

    #[test]
    fn corrupt_or_wrong_version_data_reads_as_none() {
        let (dir, store) = temp_store();
        store
            .workspace_data_set("k1", "note", json!("intact"))
            .unwrap();

        let corrupt = dir
            .path()
            .join(WORKSPACES_DIR_NAME)
            .join("k2")
            .join(DATA_FILE_NAME);
        fs::create_dir_all(corrupt.parent().unwrap()).unwrap();
        fs::write(&corrupt, "{not json").unwrap();
        assert_eq!(store.workspace_data_get("k2", "note").unwrap(), None);

        let wrong = dir
            .path()
            .join(WORKSPACES_DIR_NAME)
            .join("k3")
            .join(DATA_FILE_NAME);
        fs::create_dir_all(wrong.parent().unwrap()).unwrap();
        fs::write(
            &wrong,
            serde_json::to_vec(&json!({"version": 2, "namespaces": {"note": "x"}})).unwrap(),
        )
        .unwrap();
        assert_eq!(store.workspace_data_get("k3", "note").unwrap(), None);

        // 单容器损坏不波及其他工作区。
        assert_eq!(
            store.workspace_data_get("k1", "note").unwrap(),
            Some(json!("intact"))
        );
    }

    #[test]
    fn remove_deletes_entry_and_data_and_is_idempotent() {
        let (dir, store) = temp_store();
        store.register("k1".into(), "D:\\a".into(), 1).unwrap();
        store
            .workspace_data_set("k1", "note", json!("gone"))
            .unwrap();

        store.remove("k1").unwrap();
        assert!(store.read_registry().is_empty());
        assert_eq!(store.workspace_data_get("k1", "note").unwrap(), None);
        assert!(
            !dir.path()
                .join(WORKSPACES_DIR_NAME)
                .join("k1")
                .join(DATA_FILE_NAME)
                .exists()
        );

        store.remove("k1").unwrap();
    }

    #[test]
    fn data_survives_a_store_reopen_simulating_restart() {
        let (dir, store) = temp_store();
        store
            .workspace_data_set("k1", "note", json!({"v": 1}))
            .unwrap();

        let reopened = PersistenceStore::at(dir.path().to_path_buf());
        assert_eq!(
            reopened.workspace_data_get("k1", "note").unwrap(),
            Some(json!({"v": 1}))
        );
    }

    #[test]
    fn presets_match_the_documented_default_list() {
        assert_eq!(
            preset_exclude_patterns(),
            vec![
                "(^|/)node_modules(/|$)",
                "(^|/)\\.git(/|$)",
                "(^|/)target(/|$)",
                "(^|/)dist(/|$)",
                "(^|/)\\.venv(/|$)",
            ]
        );
        let names: Vec<&str> = PRESET_EXCLUSIONS.iter().map(|(name, _)| *name).collect();
        assert_eq!(
            names,
            vec!["node_modules", ".git", "target", "dist", ".venv"]
        );
    }

    #[test]
    fn scan_exclude_falls_back_to_presets_without_a_record() {
        let (_, store) = temp_store();
        assert_eq!(
            resolve_scan_exclude(&store, "fresh"),
            preset_exclude_patterns()
        );
    }

    #[test]
    fn scan_exclude_record_replaces_presets_and_skips_invalid_entries() {
        let (_, store) = temp_store();
        store
            .workspace_data_set(
                "k1",
                SCAN_EXCLUDE_NAMESPACE,
                json!({
                    "version": 1,
                    "patterns": ["(^|/)target(/|$)", "(", ""]
                }),
            )
            .unwrap();
        assert_eq!(resolve_scan_exclude(&store, "k1"), vec!["(^|/)target(/|$)"]);

        let (_, corrupt) = temp_store();
        corrupt
            .workspace_data_set("k2", SCAN_EXCLUDE_NAMESPACE, json!({"version": 9}))
            .unwrap();
        assert_eq!(
            resolve_scan_exclude(&corrupt, "k2"),
            preset_exclude_patterns()
        );
    }
}
