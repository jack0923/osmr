//! 工作区持久化:最近工作区注册表 + 每工作区一份 namespaced 数据容器,
//! 全部位于应用数据目录(`<app_data_dir>/osmr`)之下(workspace-persistence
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
/// 译文缓存文件与容量上限(design D5):按工作区一份,独立于 data.json。
pub const TRANSLATION_CACHE_FILE_NAME: &str = "translations.json";
pub const MAX_TRANSLATION_ENTRIES: usize = 4096;
pub const MAX_TRANSLATION_BYTES: usize = 4 * 1024 * 1024;

const REGISTRY_FILE_NAME: &str = "registry.json";
const CONNECTIONS_FILE_NAME: &str = "connections.json";
const AI_CONFIG_FILE_NAME: &str = "ai.json";
const AI_CATALOG_FILE_NAME: &str = "ai-catalog.json";
const AI_ENDPOINTS_FILE_NAME: &str = "ai-endpoints.json";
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
    /// 远程条目所属连接;本地条目为 None(旧数据可缺省)。
    #[serde(default)]
    pub connection_id: Option<String>,
    /// 远程条目的规范化远程路径;本地条目为 None(旧数据可缺省)。
    #[serde(default)]
    pub remote_path: Option<String>,
    /// 远程条目在最近一次自动恢复中不可达的标记;成功打开即清除。
    /// 本地条目的可用性由读取时的磁盘探测决定,不使用此标记。
    #[serde(default)]
    pub unavailable: bool,
}

#[derive(Default, Serialize, Deserialize)]
struct RegistryFile {
    version: u32,
    #[serde(default)]
    entries: Vec<RegistryEntry>,
}

/// 连接认证方式;新增方式时旧数据按默认(密码)读取。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum ConnectionAuth {
    #[default]
    Password,
    KeyFile,
}

/// 远程连接条目:只含非敏感元数据,凭据由系统安全存储另行保管。
/// 新增字段一律带 `serde(default)`,旧版本数据可被新版本读取。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionEntry {
    pub id: String,
    pub host: String,
    #[serde(default = "default_ssh_port")]
    pub port: u16,
    pub user: String,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub auth: ConnectionAuth,
    /// 密钥文件认证时本机私钥路径(不落凭据)。
    #[serde(default)]
    pub key_path: Option<String>,
    /// TOFU 主机指纹:首次连接确认后锁定,之后变更一律拒绝。
    #[serde(default)]
    pub host_key_fingerprint: Option<String>,
}

fn default_ssh_port() -> u16 {
    22
}

#[derive(Default, Serialize, Deserialize)]
struct ConnectionsFile {
    version: u32,
    #[serde(default)]
    entries: Vec<ConnectionEntry>,
}

/// 生效的 AI 模型配置:服务商 + 模型标识,应用级、不含任何密钥字段(设计 D2)。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfig {
    pub provider_id: String,
    pub model_id: String,
}

/// `ai.json` 信封:`{ "version": 1, "providerId": ..., "modelId": ... }`。
#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AiConfigFile {
    version: u32,
    #[serde(default)]
    provider_id: String,
    #[serde(default)]
    model_id: String,
}

#[derive(Default, Serialize, Deserialize)]
struct AiEndpointsFile {
    version: u32,
    #[serde(default)]
    confirmed: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiEndpointView {
    pub provider_id: String,
    pub provider_name: String,
    pub model_id: String,
    pub endpoint: String,
    pub confirmed: bool,
}

#[derive(Default, Serialize, Deserialize)]
struct WorkspaceDataFile {
    version: u32,
    #[serde(default)]
    namespaces: BTreeMap<String, Value>,
}

/// 译文缓存条目:可直接复用的译文,或「无需翻译」的专名标记。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TranslationCacheKind {
    Translated,
    Preserved,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslationCacheEntry {
    pub kind: TranslationCacheKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    pub updated_at: u64,
}

#[derive(Default, Serialize, Deserialize)]
struct TranslationCacheFile {
    version: u32,
    #[serde(default)]
    entries: BTreeMap<String, TranslationCacheEntry>,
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

    /// 由应用数据目录构造(建在其下的 `osmr` 子目录)。
    pub fn from_app_data_dir(app_data_dir: &Path) -> Self {
        Self::at(app_data_dir.join("osmr"))
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// 工作区身份键:规范化路径原始字节的 SHA-256 前 16 字节十六进制。
    /// 文件名不泄露路径,key 本身不含任何文件名字符;路径写法差异由
    /// canonicalize 归一,同一工作区永远派生同一 key。
    pub fn derive_key(canonical: &Path) -> String {
        Self::derive_identity_key(canonical.as_os_str().as_encoded_bytes())
    }

    /// 远程工作区身份键:由"连接标识 + 规范化远程路径"经同一派生管线生成。
    /// 连接或路径任一不同即为不同工作区;同一组合永远派生同一 key。
    pub fn derive_remote_key(connection_id: &str, remote_path: &str) -> String {
        Self::derive_identity_key(format!("remote:{connection_id}:{remote_path}").as_bytes())
    }

    fn derive_identity_key(identity: &[u8]) -> String {
        let digest = Sha256::digest(identity);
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

    fn translations_path(&self, key: &str) -> PathBuf {
        self.root
            .join(WORKSPACES_DIR_NAME)
            .join(key)
            .join(TRANSLATION_CACHE_FILE_NAME)
    }

    fn connections_path(&self) -> PathBuf {
        self.root.join(CONNECTIONS_FILE_NAME)
    }

    fn ai_config_path(&self) -> PathBuf {
        self.root.join(AI_CONFIG_FILE_NAME)
    }

    /// 读取模型配置；只校验字段形状，供应商归属由命令层对照动态目录校验。
    pub fn read_ai_config(&self) -> Option<AiConfig> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let file = read_envelope::<AiConfigFile>(&self.ai_config_path()).ok()??;
        if file.provider_id.is_empty()
            || file.provider_id.len() > 200
            || !file
                .provider_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
        {
            return None;
        }
        if crate::ai::normalize_model_id(&file.model_id)
            .as_deref()
            .is_none_or(|normalized| normalized != file.model_id)
        {
            return None;
        }
        Some(AiConfig {
            provider_id: file.provider_id,
            model_id: file.model_id,
        })
    }

    /// 写入生效的 AI 模型配置(原子写);调用方须先完成服务商与模型校验。
    /// 文件只含服务商与模型标识,不含任何密钥字段(设计 D2)。
    pub fn write_ai_config(&self, config: &AiConfig) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut file = AiConfigFile {
            version: STORE_VERSION,
            provider_id: config.provider_id.clone(),
            model_id: config.model_id.clone(),
        };
        write_envelope(&self.ai_config_path(), &mut file)
    }

    /// 读取应用级模型目录缓存；无效条目跳过，损坏或版本不符视为无缓存。
    pub fn read_ai_catalog(&self) -> Option<crate::ai::dynamic_catalog::CatalogCache> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        self.read_ai_catalog_unlocked()
    }

    fn read_ai_catalog_unlocked(&self) -> Option<crate::ai::dynamic_catalog::CatalogCache> {
        use crate::ai::dynamic_catalog::{
            CatalogCache, CatalogProvider, DiscoveredModels, MAX_CATALOG_BYTES,
        };
        let path = self.root.join(AI_CATALOG_FILE_NAME);
        if fs::metadata(&path).ok()?.len() > MAX_CATALOG_BYTES as u64 {
            return None;
        }
        let value: Value = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
        if value.get("version")?.as_u64()? != u64::from(STORE_VERSION) {
            return None;
        }
        let fetched_at = value.get("fetchedAt")?.as_u64()?;
        let providers: Vec<CatalogProvider> = value
            .get("providers")?
            .as_array()?
            .iter()
            .filter_map(|value| serde_json::from_value(value.clone()).ok())
            .collect();
        if providers.is_empty() {
            return None;
        }
        let discovered = value
            .get("discovered")
            .and_then(Value::as_object)
            .map(|map| {
                map.iter()
                    .filter_map(|(id, value)| {
                        serde_json::from_value::<DiscoveredModels>(value.clone())
                            .ok()
                            .map(|item| (id.clone(), item))
                    })
                    .collect()
            })
            .unwrap_or_default();
        Some(CatalogCache {
            version: STORE_VERSION,
            fetched_at,
            providers,
            discovered,
        })
    }

    /// 原子写入目录缓存，不包含密钥。
    pub fn write_ai_catalog(
        &self,
        cache: &crate::ai::dynamic_catalog::CatalogCache,
    ) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut cache = cache.clone();
        cache.version = STORE_VERSION;
        let bytes = serde_json::to_vec(&cache)
            .map_err(|_| AppError::new(ErrorCode::StoreWriteFailed, "模型目录序列化失败"))?;
        if bytes.len() > crate::ai::dynamic_catalog::MAX_CATALOG_BYTES {
            return Err(AppError::new(
                ErrorCode::StoreValueTooLarge,
                "模型目录缓存过大",
            ));
        }
        write_bytes_atomic(&self.root.join(AI_CATALOG_FILE_NAME), &bytes)
    }

    /// 根据当前配置和目录计算即将使用的实际端点，不接受前端指定地址。
    fn ai_endpoint_unlocked(
        &self,
        for_model: bool,
    ) -> Option<(AiEndpointView, crate::ai::dynamic_catalog::Protocol)> {
        let config = read_envelope::<AiConfigFile>(&self.ai_config_path()).ok()??;
        let cache = self.read_ai_catalog_unlocked()?;
        let provider = cache
            .providers
            .iter()
            .find(|p| p.id == config.provider_id)?;
        let target = for_model
            .then(|| provider.model_targets.get(&config.model_id))
            .flatten();
        let endpoint = target
            .map_or(&provider.base_url, |target| &target.base_url)
            .clone();
        let protocol = target.map_or(provider.protocol, |target| target.protocol);
        let approved = read_envelope::<AiEndpointsFile>(&self.root.join(AI_ENDPOINTS_FILE_NAME))
            .ok()
            .flatten()
            .unwrap_or_default();
        let confirmed = approved.confirmed.get(&provider.id) == Some(&endpoint);
        Some((
            AiEndpointView {
                provider_id: provider.id.clone(),
                provider_name: provider.name.clone(),
                model_id: config.model_id,
                endpoint,
                confirmed,
            },
            protocol,
        ))
    }

    pub fn ai_endpoint(
        &self,
        for_model: bool,
    ) -> Option<(AiEndpointView, crate::ai::dynamic_catalog::Protocol)> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        self.ai_endpoint_unlocked(for_model)
    }

    /// 确认时在同一持久化锁内重新比对配置和目录，拒绝过期确认。
    pub fn confirm_ai_endpoint(
        &self,
        for_model: bool,
        provider_id: &str,
        model_id: &str,
        endpoint: &str,
    ) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let (current, _) = self
            .ai_endpoint_unlocked(for_model)
            .ok_or_else(|| AppError::new(ErrorCode::AiNotConfigured, "模型配置不可用。"))?;
        if current.provider_id != provider_id
            || current.model_id != model_id
            || current.endpoint != endpoint
        {
            return Err(AppError::new(
                ErrorCode::InvalidAiConfig,
                "服务地址已变化，请重新确认。",
            ));
        }
        let path = self.root.join(AI_ENDPOINTS_FILE_NAME);
        let mut file = read_envelope::<AiEndpointsFile>(&path)?.unwrap_or_default();
        file.confirmed.insert(current.provider_id, current.endpoint);
        write_envelope(&path, &mut file)
    }

    /// 全部连接条目(按创建顺序);文件缺失或损坏时为空。
    pub fn read_connections(&self) -> Vec<ConnectionEntry> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        match read_envelope::<ConnectionsFile>(&self.connections_path()) {
            Ok(Some(file)) => file.entries,
            _ => Vec::new(),
        }
    }

    pub fn connection(&self, id: &str) -> Option<ConnectionEntry> {
        self.read_connections()
            .into_iter()
            .find(|entry| entry.id == id)
    }

    /// 新增连接;id 重复视为编程错误并拒绝。
    pub fn insert_connection(&self, entry: ConnectionEntry) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut file =
            read_envelope::<ConnectionsFile>(&self.connections_path())?.unwrap_or_default();
        if file.entries.iter().any(|existing| existing.id == entry.id) {
            return Err(AppError::new(
                ErrorCode::StoreWriteFailed,
                "连接已存在，无法重复创建",
            ));
        }
        file.entries.push(entry);
        write_envelope(&self.connections_path(), &mut file)
    }

    /// 按 id 整体替换连接;不存在时返回 NOT_FOUND。
    pub fn update_connection(&self, entry: ConnectionEntry) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut file =
            read_envelope::<ConnectionsFile>(&self.connections_path())?.unwrap_or_default();
        let Some(existing) = file.entries.iter_mut().find(|item| item.id == entry.id) else {
            return Err(AppError::not_found("连接不存在"));
        };
        *existing = entry;
        write_envelope(&self.connections_path(), &mut file)
    }

    /// 删除连接并返回被删除的条目;不存在视为成功(幂等)。
    pub fn remove_connection(&self, id: &str) -> Result<Option<ConnectionEntry>, AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut file =
            read_envelope::<ConnectionsFile>(&self.connections_path())?.unwrap_or_default();
        let Some(index) = file.entries.iter().position(|entry| entry.id == id) else {
            return Ok(None);
        };
        let removed = file.entries.remove(index);
        write_envelope(&self.connections_path(), &mut file)?;
        Ok(Some(removed))
    }

    /// 最近工作区列表(数组首项为最近);文件缺失、损坏或版本不符时为空。
    pub fn read_registry(&self) -> Vec<RegistryEntry> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        match read_envelope::<RegistryFile>(&self.registry_path()) {
            Ok(Some(file)) => file.entries,
            _ => Vec::new(),
        }
    }

    /// 登记一次本地打开:同 key 去重置顶,超出上限淘汰最旧,原子写。
    pub fn register(
        &self,
        key: String,
        display_path: String,
        last_opened_at: u64,
    ) -> Result<(), AppError> {
        self.register_entry(RegistryEntry {
            key,
            display_path,
            last_opened_at,
            connection_id: None,
            remote_path: None,
            unavailable: false,
        })
    }

    /// 登记任意形态条目(本地或远程):同 key 去重置顶,超出上限淘汰最旧。
    /// 成功打开即清除该条目的不可用标记。
    pub fn register_entry(&self, mut entry: RegistryEntry) -> Result<(), AppError> {
        entry.unavailable = false;
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut registry =
            read_envelope::<RegistryFile>(&self.registry_path())?.unwrap_or_default();
        registry
            .entries
            .retain(|existing| existing.key != entry.key);
        registry.entries.insert(0, entry);
        registry.entries.truncate(MAX_REGISTRY_ENTRIES);
        write_envelope(&self.registry_path(), &mut registry)
    }

    /// 标记某条目的自动恢复不可用(远程连接失败);未知 key 视为成功。
    pub fn mark_unavailable(&self, key: &str) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut registry =
            read_envelope::<RegistryFile>(&self.registry_path())?.unwrap_or_default();
        let Some(entry) = registry.entries.iter_mut().find(|entry| entry.key == key) else {
            return Ok(());
        };
        entry.unavailable = true;
        write_envelope(&self.registry_path(), &mut registry)
    }

    /// 删除属于某连接的全部工作区条目及其私有数据,返回被删除条目的 key。
    /// 与"移除条目"语义一致:条目消失,其私有数据一并删除。
    pub fn remove_entries_for_connection(
        &self,
        connection_id: &str,
    ) -> Result<Vec<String>, AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut registry =
            read_envelope::<RegistryFile>(&self.registry_path())?.unwrap_or_default();
        let removed: Vec<String> = registry
            .entries
            .iter()
            .filter(|entry| entry.connection_id.as_deref() == Some(connection_id))
            .map(|entry| entry.key.clone())
            .collect();
        if removed.is_empty() {
            return Ok(Vec::new());
        }
        registry
            .entries
            .retain(|entry| entry.connection_id.as_deref() != Some(connection_id));
        write_envelope(&self.registry_path(), &mut registry)?;
        for key in &removed {
            self.remove_workspace_files(key)?;
        }
        Ok(removed)
    }

    /// 移除条目连同其数据文件;条目或数据文件不存在同样视为成功(幂等)。
    pub fn remove(&self, key: &str) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let mut registry =
            read_envelope::<RegistryFile>(&self.registry_path())?.unwrap_or_default();
        registry.entries.retain(|entry| entry.key != key);
        write_envelope(&self.registry_path(), &mut registry)?;
        self.remove_workspace_files(key)
    }

    /// 删除某工作区的全部私有数据文件(命名空间数据与译文缓存),幂等。
    fn remove_workspace_files(&self, key: &str) -> Result<(), AppError> {
        for path in [self.workspace_path(key), self.translations_path(key)] {
            match fs::remove_file(&path) {
                Ok(()) => {}
                Err(err) if err.kind() == io::ErrorKind::NotFound => {}
                Err(err) => return Err(AppError::io(&err)),
            }
        }
        Ok(())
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

    /// 批量读取译文缓存;文件缺失、损坏或版本不符一律视为无缓存。
    pub fn translation_cache_get_many(
        &self,
        key: &str,
        hashes: &[String],
    ) -> Result<Vec<Option<TranslationCacheEntry>>, AppError> {
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let file = read_envelope::<TranslationCacheFile>(&self.translations_path(key))?
            .unwrap_or_default();
        Ok(hashes
            .iter()
            .map(|hash| file.entries.get(hash).cloned())
            .collect())
    }

    /// 批量写入译文缓存:单条超限跳过,条目/字节超限时淘汰最久未更新项;
    /// 写入全程原子,失败只影响缓存本身。
    pub fn translation_cache_put_many(
        &self,
        key: &str,
        entries: Vec<(String, TranslationCacheEntry)>,
    ) -> Result<(), AppError> {
        if entries.is_empty() {
            return Ok(());
        }
        let _guard = self.guard.lock().expect("persistence lock poisoned");
        let path = self.translations_path(key);
        let mut file = read_envelope::<TranslationCacheFile>(&path)?.unwrap_or_default();
        for (hash, entry) in entries {
            if hash.len() != 64 || !hash.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                continue;
            }
            let entry_bytes = serde_json::to_vec(&entry)
                .map(|bytes| bytes.len())
                .unwrap_or(usize::MAX);
            if entry_bytes.saturating_add(1024) > MAX_TRANSLATION_BYTES {
                continue;
            }
            file.entries.insert(hash, entry);
        }
        while file.entries.len() > MAX_TRANSLATION_ENTRIES {
            remove_oldest_translation_entry(&mut file.entries);
        }
        file.set_version(STORE_VERSION);
        let mut bytes = serde_json::to_vec_pretty(&file)
            .map_err(|_| AppError::new(ErrorCode::StoreWriteFailed, "译文缓存序列化失败"))?;
        while bytes.len() > MAX_TRANSLATION_BYTES && !file.entries.is_empty() {
            remove_oldest_translation_entry(&mut file.entries);
            bytes = serde_json::to_vec_pretty(&file)
                .map_err(|_| AppError::new(ErrorCode::StoreWriteFailed, "译文缓存序列化失败"))?;
        }
        write_bytes_atomic(&path, &bytes)
    }
}

/// 淘汰 `updated_at` 最小的条目(最近更新口径,design D5)。
fn remove_oldest_translation_entry(entries: &mut BTreeMap<String, TranslationCacheEntry>) {
    let oldest = entries
        .iter()
        .min_by_key(|(_, entry)| entry.updated_at)
        .map(|(hash, _)| hash.clone());
    if let Some(hash) = oldest {
        entries.remove(&hash);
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
    write_bytes_atomic(path, &bytes)
}

/// 已序列化内容的原子写(译文缓存需要先按字节上限裁剪再落盘)。
fn write_bytes_atomic(path: &Path, bytes: &[u8]) -> Result<(), AppError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(write_error)?;
    }
    let temp = {
        let mut name = path.file_name().unwrap_or_default().to_os_string();
        name.push(".tmp");
        path.with_file_name(name)
    };
    fs::write(&temp, bytes).map_err(write_error)?;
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

impl EnvelopeVersion for TranslationCacheFile {
    fn version(&self) -> u32 {
        self.version
    }
    fn set_version(&mut self, version: u32) {
        self.version = version;
    }
}

impl EnvelopeVersion for ConnectionsFile {
    fn version(&self) -> u32 {
        self.version
    }
    fn set_version(&mut self, version: u32) {
        self.version = version;
    }
}

impl EnvelopeVersion for AiEndpointsFile {
    fn version(&self) -> u32 {
        self.version
    }
    fn set_version(&mut self, version: u32) {
        self.version = version;
    }
}

impl EnvelopeVersion for AiConfigFile {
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
    fn ai_catalog_cache_roundtrip_and_corruption() {
        use crate::ai::dynamic_catalog::{CatalogCache, CatalogModel, CatalogProvider, Protocol};
        let (dir, store) = temp_store();
        let cache = CatalogCache {
            version: 0,
            fetched_at: 123,
            discovered: Default::default(),
            providers: vec![CatalogProvider {
                id: "p".into(),
                name: "Provider".into(),
                protocol: Protocol::OpenAi,
                base_url: "https://example.com/".into(),
                doc_url: None,
                model_targets: Default::default(),
                models: vec![CatalogModel {
                    id: "model".into(),
                    label: "Model".into(),
                }],
            }],
        };
        store.write_ai_catalog(&cache).unwrap();
        let reopened = PersistenceStore::at(dir.path());
        let restored = reopened.read_ai_catalog().unwrap();
        assert_eq!(restored.version, 1);
        assert_eq!(restored.providers, cache.providers);
        assert_eq!(restored.fetched_at, 123);
        let path = dir.path().join(AI_CATALOG_FILE_NAME);
        fs::write(&path, b"bad json").unwrap();
        assert!(reopened.read_ai_catalog().is_none());
        fs::write(&path, br#"{"version":2,"fetchedAt":123,"providers":[]}"#).unwrap();
        assert!(reopened.read_ai_catalog().is_none());
    }

    #[test]
    fn ai_endpoint_confirmation_binds_selected_model_and_catalog_snapshot() {
        use crate::ai::dynamic_catalog::{
            CatalogCache, CatalogModel, CatalogProvider, ModelTarget, Protocol,
        };
        let (_dir, store) = temp_store();
        let mut cache = CatalogCache {
            version: 1,
            fetched_at: 123,
            discovered: Default::default(),
            providers: vec![CatalogProvider {
                id: "p".into(),
                name: "Provider".into(),
                protocol: Protocol::OpenAi,
                base_url: "https://provider.example/".into(),
                doc_url: None,
                models: vec![CatalogModel {
                    id: "model".into(),
                    label: "Model".into(),
                }],
                model_targets: BTreeMap::from([(
                    "model".into(),
                    ModelTarget {
                        protocol: Protocol::Anthropic,
                        base_url: "https://model.example/".into(),
                    },
                )]),
            }],
        };
        store.write_ai_catalog(&cache).unwrap();
        store
            .write_ai_config(&AiConfig {
                provider_id: "p".into(),
                model_id: "model".into(),
            })
            .unwrap();
        let (target, protocol) = store.ai_endpoint(true).unwrap();
        assert!(!target.confirmed);
        assert_eq!(protocol, Protocol::Anthropic);
        assert_eq!(target.endpoint, "https://model.example/");
        assert!(!store.ai_endpoint(false).unwrap().0.confirmed);
        assert!(
            store
                .confirm_ai_endpoint(true, "p", "model", "https://wrong.example/")
                .is_err()
        );
        store
            .confirm_ai_endpoint(true, "p", "model", &target.endpoint)
            .unwrap();
        assert!(store.ai_endpoint(true).unwrap().0.confirmed);
        cache.providers[0]
            .model_targets
            .get_mut("model")
            .unwrap()
            .base_url = "https://changed.example/".into();
        store.write_ai_catalog(&cache).unwrap();
        assert!(!store.ai_endpoint(true).unwrap().0.confirmed);
        assert!(
            store
                .confirm_ai_endpoint(true, "p", "model", &target.endpoint)
                .is_err()
        );
    }

    #[test]
    fn derive_key_is_stable_32_char_hex() {
        let path = Path::new(r"D:\projects\osmr");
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
    fn remote_identity_keys_are_stable_and_distinct() {
        let key = PersistenceStore::derive_remote_key("conn-1", "/srv/project");
        assert_eq!(key.len(), KEY_HEX_LENGTH);
        assert!(key.bytes().all(|byte| byte.is_ascii_hexdigit()));
        assert_eq!(
            key,
            PersistenceStore::derive_remote_key("conn-1", "/srv/project")
        );
        assert_ne!(
            key,
            PersistenceStore::derive_remote_key("conn-2", "/srv/project")
        );
        assert_ne!(
            key,
            PersistenceStore::derive_remote_key("conn-1", "/srv/other")
        );
        assert_ne!(key, PersistenceStore::derive_key(Path::new("/srv/project")));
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

    fn sample_connection(id: &str) -> ConnectionEntry {
        ConnectionEntry {
            id: id.into(),
            host: "build-01".into(),
            port: 22,
            user: "dev".into(),
            name: None,
            auth: ConnectionAuth::Password,
            key_path: None,
            host_key_fingerprint: None,
        }
    }

    #[test]
    fn connections_crud_roundtrip_and_persist() {
        let (dir, store) = temp_store();
        let mut entry = sample_connection("c1");
        entry.name = Some("构建机".into());
        entry.host_key_fingerprint = Some("SHA256:abc".into());
        store.insert_connection(entry.clone()).unwrap();
        store.insert_connection(sample_connection("c2")).unwrap();

        assert_eq!(store.read_connections().len(), 2);
        assert_eq!(store.connection("c1"), Some(entry.clone()));

        let mut updated = entry.clone();
        updated.host = "build-02".into();
        updated.port = 2222;
        store.update_connection(updated.clone()).unwrap();

        let reopened = PersistenceStore::at(dir.path().to_path_buf());
        assert_eq!(reopened.connection("c1"), Some(updated));

        let removed = store.remove_connection("c1").unwrap();
        assert!(removed.is_some());
        assert_eq!(store.connection("c1"), None);
        assert_eq!(store.remove_connection("c1").unwrap(), None);
    }

    #[test]
    fn removing_a_connection_cascades_entries_and_data() {
        let (dir, store) = temp_store();
        store
            .register_entry(RegistryEntry {
                key: "r1".into(),
                display_path: "dev@build-01  /srv/project".into(),
                last_opened_at: 1,
                connection_id: Some("conn-1".into()),
                remote_path: Some("/srv/project".into()),
                unavailable: false,
            })
            .unwrap();
        store.register("l1".into(), "D:\\local".into(), 2).unwrap();
        store
            .register_entry(RegistryEntry {
                key: "r2".into(),
                display_path: "dev@build-02  /srv/other".into(),
                last_opened_at: 3,
                connection_id: Some("conn-2".into()),
                remote_path: Some("/srv/other".into()),
                unavailable: false,
            })
            .unwrap();
        store
            .workspace_data_set("r1", "note", json!("remote data"))
            .unwrap();

        let removed = store.remove_entries_for_connection("conn-1").unwrap();
        assert_eq!(removed, vec!["r1"]);

        let entries = store.read_registry();
        assert_eq!(entries.len(), 2, "other entries survive");
        assert!(entries.iter().all(|entry| entry.key != "r1"));
        assert_eq!(
            store.workspace_data_get("r1", "note").unwrap(),
            None,
            "private data deleted with the entry"
        );
        assert!(
            !dir.path()
                .join(WORKSPACES_DIR_NAME)
                .join("r1")
                .join(DATA_FILE_NAME)
                .exists()
        );
        assert!(
            store
                .remove_entries_for_connection("conn-1")
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn unavailable_mark_roundtrips_and_register_clears_it() {
        let (_, store) = temp_store();
        let entry = RegistryEntry {
            key: "r1".into(),
            display_path: "dev@build-01  /srv".into(),
            last_opened_at: 1,
            connection_id: Some("conn-1".into()),
            remote_path: Some("/srv".into()),
            unavailable: false,
        };
        store.register_entry(entry.clone()).unwrap();
        store.mark_unavailable("r1").unwrap();
        assert!(store.read_registry()[0].unavailable);
        store.mark_unavailable("unknown-key").unwrap();

        // 成功打开(重新登记)即清除不可用标记。
        store.register_entry(entry).unwrap();
        assert!(!store.read_registry()[0].unavailable);
    }

    #[test]
    fn legacy_registry_without_new_fields_reads_with_defaults() {
        let (dir, store) = temp_store();
        fs::write(
            dir.path().join(REGISTRY_FILE_NAME),
            serde_json::to_vec(&json!({
                "version": 1,
                "entries": [{
                    "key": "legacy-key",
                    "displayPath": "D:\\old",
                    "lastOpenedAt": 1
                }]
            }))
            .unwrap(),
        )
        .unwrap();
        let entries = store.read_registry();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].key, "legacy-key");
        assert_eq!(entries[0].connection_id, None);
        assert_eq!(entries[0].remote_path, None);
        assert!(!entries[0].unavailable);
    }

    #[test]
    fn duplicate_connection_id_is_rejected() {
        let (_, store) = temp_store();
        store.insert_connection(sample_connection("c1")).unwrap();
        let err = store
            .insert_connection(sample_connection("c1"))
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::StoreWriteFailed);
        assert_eq!(store.read_connections().len(), 1);
    }

    #[test]
    fn update_unknown_connection_reports_not_found() {
        let (_, store) = temp_store();
        let err = store
            .update_connection(sample_connection("missing"))
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::NotFound);
    }

    #[test]
    fn connections_file_tolerates_corruption_and_legacy_fields() {
        let (dir, store) = temp_store();
        fs::write(dir.path().join(CONNECTIONS_FILE_NAME), "{bad json").unwrap();
        assert!(store.read_connections().is_empty());

        store.insert_connection(sample_connection("c1")).unwrap();
        assert_eq!(store.read_connections().len(), 1);

        // 旧数据缺少可选字段与 port 时按默认读取。
        fs::write(
            dir.path().join(CONNECTIONS_FILE_NAME),
            serde_json::to_vec(&json!({
                "version": 1,
                "entries": [{ "id": "legacy", "host": "h", "user": "u" }]
            }))
            .unwrap(),
        )
        .unwrap();
        let entries = store.read_connections();
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].port, 22);
        assert_eq!(entries[0].auth, ConnectionAuth::Password);
        assert_eq!(entries[0].name, None);
        assert_eq!(entries[0].host_key_fingerprint, None);
    }

    #[test]
    fn ai_config_roundtrips_across_restart() {
        let (dir, store) = temp_store();
        assert_eq!(
            store.read_ai_config(),
            None,
            "no config before the first save"
        );

        let config = AiConfig {
            provider_id: "deepseek".into(),
            model_id: "deepseek-chat".into(),
        };
        store.write_ai_config(&config).unwrap();

        // 模拟重启:新实例从同一目录读回。
        let reopened = PersistenceStore::at(dir.path().to_path_buf());
        assert_eq!(reopened.read_ai_config(), Some(config));
    }

    #[test]
    fn ai_config_never_contains_key_material() {
        let (dir, store) = temp_store();
        store
            .write_ai_config(&AiConfig {
                provider_id: "openai".into(),
                model_id: "gpt-5".into(),
            })
            .unwrap();

        let raw = fs::read_to_string(dir.path().join(AI_CONFIG_FILE_NAME)).unwrap();
        let value: Value = serde_json::from_str(&raw).unwrap();
        let object = value.as_object().unwrap();
        let mut keys: Vec<&str> = object.keys().map(String::as_str).collect();
        keys.sort_unstable();
        assert_eq!(
            keys,
            vec!["modelId", "providerId", "version"],
            "ai.json has no key fields at all"
        );
        assert!(!raw.contains("sk-"), "no secret material in ai.json");
    }

    #[test]
    fn corrupt_or_wrong_version_ai_config_reads_as_unset() {
        let (dir, store) = temp_store();
        store
            .write_ai_config(&AiConfig {
                provider_id: "gemini".into(),
                model_id: "gemini-2.5-pro".into(),
            })
            .unwrap();

        let path = dir.path().join(AI_CONFIG_FILE_NAME);
        fs::write(&path, "{bad json").unwrap();
        assert_eq!(store.read_ai_config(), None, "corrupt reads as unset");

        fs::write(
            &path,
            serde_json::to_vec(&json!({
                "version": 2,
                "providerId": "deepseek",
                "modelId": "deepseek-chat"
            }))
            .unwrap(),
        )
        .unwrap();
        assert_eq!(
            store.read_ai_config(),
            None,
            "version mismatch reads as unset"
        );

        store
            .write_ai_config(&AiConfig {
                provider_id: "deepseek".into(),
                model_id: "deepseek-chat".into(),
            })
            .unwrap();
        assert!(
            store.read_ai_config().is_some(),
            "a later valid write recovers"
        );
    }

    #[test]
    fn valid_unknown_provider_is_preserved_and_invalid_model_is_rejected() {
        let (dir, store) = temp_store();
        let path = dir.path().join(AI_CONFIG_FILE_NAME);

        fs::write(
            &path,
            serde_json::to_vec(&json!({
                "version": 1,
                "providerId": "openrouter",
                "modelId": "orca-2"
            }))
            .unwrap(),
        )
        .unwrap();
        assert_eq!(
            store.read_ai_config().unwrap().provider_id,
            "openrouter",
            "provider membership is checked against the live catalog by commands"
        );

        fs::write(
            &path,
            serde_json::to_vec(&json!({
                "version": 1,
                "providerId": "deepseek",
                "modelId": "bad model id"
            }))
            .unwrap(),
        )
        .unwrap();
        assert_eq!(store.read_ai_config(), None, "invalid model reads as unset");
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

    fn translated(text: &str, updated_at: u64) -> TranslationCacheEntry {
        TranslationCacheEntry {
            kind: TranslationCacheKind::Translated,
            text: Some(text.to_string()),
            updated_at,
        }
    }

    #[test]
    fn translation_cache_roundtrips_and_persists_across_reopen() {
        let (dir, store) = temp_store();
        let hash_a = "a".repeat(64);
        let hash_b = "b".repeat(64);
        assert_eq!(
            store
                .translation_cache_get_many("k1", std::slice::from_ref(&hash_a))
                .unwrap(),
            vec![None]
        );

        store
            .translation_cache_put_many(
                "k1",
                vec![
                    (hash_a.clone(), translated("你好", 1)),
                    (
                        hash_b.clone(),
                        TranslationCacheEntry {
                            kind: TranslationCacheKind::Preserved,
                            text: None,
                            updated_at: 2,
                        },
                    ),
                ],
            )
            .unwrap();

        let hits = store
            .translation_cache_get_many("k1", &[hash_a.clone(), hash_b.clone()])
            .unwrap();
        assert_eq!(hits[0].as_ref().unwrap().text.as_deref(), Some("你好"));
        assert_eq!(
            hits[1].as_ref().unwrap().kind,
            TranslationCacheKind::Preserved
        );

        let reopened = PersistenceStore::at(dir.path().to_path_buf());
        assert_eq!(
            reopened
                .translation_cache_get_many("k1", &[hash_a])
                .unwrap()[0]
                .as_ref()
                .unwrap()
                .text
                .as_deref(),
            Some("你好")
        );
    }

    #[test]
    fn translation_cache_enforces_entry_cap_evicting_oldest() {
        let (_, store) = temp_store();
        let entries: Vec<_> = (0..MAX_TRANSLATION_ENTRIES + 5)
            .map(|index| {
                (
                    format!("{index:064x}"),
                    translated(&format!("译文 {index}"), index as u64),
                )
            })
            .collect();
        store.translation_cache_put_many("k1", entries).unwrap();

        let oldest = store
            .translation_cache_get_many("k1", &[format!("{:064x}", 0)])
            .unwrap();
        assert!(oldest[0].is_none(), "oldest entries are evicted");
        let newest = store
            .translation_cache_get_many("k1", &[format!("{:064x}", MAX_TRANSLATION_ENTRIES + 4)])
            .unwrap();
        assert!(newest[0].is_some(), "newest entries survive");
    }

    #[test]
    fn translation_cache_enforces_byte_cap_evicting_oldest() {
        let (_, store) = temp_store();
        let big = "x".repeat(1_500_000);
        let entries: Vec<_> = (0..4)
            .map(|index| (format!("{index:064x}"), translated(&big, index as u64)))
            .collect();
        store.translation_cache_put_many("k1", entries).unwrap();

        let hits = store
            .translation_cache_get_many("k1", &[format!("{:064x}", 0), format!("{:064x}", 3)])
            .unwrap();
        assert!(hits[0].is_none(), "oldest evicted for size");
        assert!(hits[1].is_some(), "newest kept for size");
    }

    #[test]
    fn oversized_single_translation_entry_is_not_cached() {
        let (_, store) = temp_store();
        let hash = "f".repeat(64);
        let big = "x".repeat(MAX_TRANSLATION_BYTES);
        store
            .translation_cache_put_many("k1", vec![(hash.clone(), translated(&big, 1))])
            .unwrap();
        assert!(
            store.translation_cache_get_many("k1", &[hash]).unwrap()[0].is_none(),
            "single oversized entry is skipped silently"
        );
    }

    #[test]
    fn corrupt_translation_cache_reads_empty_and_recovers() {
        let (dir, store) = temp_store();
        let path = dir
            .path()
            .join(WORKSPACES_DIR_NAME)
            .join("k1")
            .join(TRANSLATION_CACHE_FILE_NAME);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, "{bad json").unwrap();

        let hash = "c".repeat(64);
        assert!(
            store
                .translation_cache_get_many("k1", std::slice::from_ref(&hash))
                .unwrap()[0]
                .is_none()
        );
        store
            .translation_cache_put_many("k1", vec![(hash.clone(), translated("你好", 1))])
            .unwrap();
        assert!(store.translation_cache_get_many("k1", &[hash]).unwrap()[0].is_some());
    }

    #[test]
    fn removing_workspace_deletes_translation_cache() {
        let (dir, store) = temp_store();
        store.register("k1".into(), "D:\\a".into(), 1).unwrap();
        let hash = "d".repeat(64);
        store
            .translation_cache_put_many("k1", vec![(hash.clone(), translated("你好", 1))])
            .unwrap();
        assert!(
            dir.path()
                .join(WORKSPACES_DIR_NAME)
                .join("k1")
                .join(TRANSLATION_CACHE_FILE_NAME)
                .exists()
        );

        store.remove("k1").unwrap();
        assert_eq!(
            store.translation_cache_get_many("k1", &[hash]).unwrap(),
            vec![None]
        );
        assert!(
            !dir.path()
                .join(WORKSPACES_DIR_NAME)
                .join("k1")
                .join(TRANSLATION_CACHE_FILE_NAME)
                .exists()
        );
    }

    #[test]
    fn removing_connection_cascades_translation_cache() {
        let (dir, store) = temp_store();
        store
            .register_entry(RegistryEntry {
                key: "r1".into(),
                display_path: "dev@build-01  /srv/project".into(),
                last_opened_at: 1,
                connection_id: Some("conn-1".into()),
                remote_path: Some("/srv/project".into()),
                unavailable: false,
            })
            .unwrap();
        store.register("l1".into(), "D:\\local".into(), 2).unwrap();
        let remote_hash = "e".repeat(64);
        let local_hash = "a".repeat(64);
        store
            .translation_cache_put_many("r1", vec![(remote_hash.clone(), translated("远程", 1))])
            .unwrap();
        store
            .translation_cache_put_many("l1", vec![(local_hash.clone(), translated("本地", 1))])
            .unwrap();

        store.remove_entries_for_connection("conn-1").unwrap();

        assert_eq!(
            store
                .translation_cache_get_many("r1", &[remote_hash])
                .unwrap(),
            vec![None]
        );
        assert!(
            !dir.path()
                .join(WORKSPACES_DIR_NAME)
                .join("r1")
                .join(TRANSLATION_CACHE_FILE_NAME)
                .exists()
        );
        assert!(
            store
                .translation_cache_get_many("l1", &[local_hash])
                .unwrap()[0]
                .is_some(),
            "other workspaces keep their cache"
        );
    }
}
