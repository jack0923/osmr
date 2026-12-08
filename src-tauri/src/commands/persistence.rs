//! 工作区持久化命令:最近工作区注册表与当前工作区数据读写
//! (workspace-persistence 规格)。数据命令不带路径与 key 参数——身份一律
//! 由后端从当前工作区的规范化根路径派生,前端不可指定存储位置(设计 D4)。

use crate::error::{AppError, ErrorCode};
use crate::persistence::{KEY_HEX_LENGTH, PersistenceStore};
use crate::state::AppState;
use serde::Serialize;
use serde_json::Value;
use std::fs;
use std::path::PathBuf;
use std::sync::OnceLock;
use tauri::{AppHandle, Manager, State};

/// 注册表条目的 IPC 形状:`available` 在读取时以 `fs::metadata` 动态判定
/// (设计 D1),不落库、不产生陈旧状态。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryEntryResponse {
    pub key: String,
    pub display_path: String,
    pub last_opened_at: u64,
    pub available: bool,
    /// 远程条目的连接标识与规范化远程路径;本地条目为 null。
    pub connection_id: Option<String>,
    pub remote_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceRegistryResponse {
    pub entries: Vec<RegistryEntryResponse>,
}

/// 进程级存储句柄:首次使用时按应用数据目录初始化(目录在进程生命周期内
/// 稳定)。解析失败时退回 %APPDATA% 或系统临时目录——best-effort 持久化
/// 永不使工作区打开失败。
pub fn store_for(app: &AppHandle) -> &'static PersistenceStore {
    static STORE: OnceLock<PersistenceStore> = OnceLock::new();
    STORE.get_or_init(|| {
        let dir = app
            .path()
            .app_data_dir()
            .map(|dir| dir.join("osmr"))
            .unwrap_or_else(|_| fallback_app_data_dir());
        PersistenceStore::at(dir)
    })
}

fn fallback_app_data_dir() -> PathBuf {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("osmr")
}

/// key 是后端派生的 hex 标识,同时用作目录名——严格校验形状以防路径注入。
fn validate_key(key: &str) -> Result<(), AppError> {
    let valid = key.len() == KEY_HEX_LENGTH && key.bytes().all(|b| b.is_ascii_hexdigit());
    if valid {
        Ok(())
    } else {
        Err(AppError::invalid_path("工作区标识不合法"))
    }
}

/// 命名空间名收敛为 kebab-case 短标识,未来数据类型都装在同一容器里。
fn validate_namespace(namespace: &str) -> Result<(), AppError> {
    let valid = !namespace.is_empty()
        && namespace.len() <= 64
        && namespace.bytes().enumerate().all(|(index, byte)| {
            let ch = byte as char;
            ch.is_ascii_lowercase() || ch.is_ascii_digit() || (ch == '-' && index > 0)
        });
    if valid {
        Ok(())
    } else {
        Err(AppError::invalid_path("命名空间不合法"))
    }
}

pub fn workspace_registry_impl(store: &PersistenceStore) -> WorkspaceRegistryResponse {
    let entries = store
        .read_registry()
        .into_iter()
        .map(|entry| {
            // 远程条目不做网络探测:可用性由最近一次自动恢复的持久标记决定;
            // 本地条目沿用打开时机的磁盘探测。
            let available = if entry.connection_id.is_some() {
                !entry.unavailable
            } else {
                fs::metadata(&entry.display_path)
                    .map(|metadata| metadata.is_dir())
                    .unwrap_or(false)
            };
            RegistryEntryResponse {
                key: entry.key,
                display_path: entry.display_path,
                last_opened_at: entry.last_opened_at,
                available,
                connection_id: entry.connection_id,
                remote_path: entry.remote_path,
            }
        })
        .collect();
    WorkspaceRegistryResponse { entries }
}

pub fn workspace_registry_remove_impl(
    store: &PersistenceStore,
    key: String,
) -> Result<(), AppError> {
    validate_key(&key)?;
    store.remove(&key)
}

pub fn workspace_data_get_impl(
    state: &AppState,
    store: &PersistenceStore,
    namespace: String,
) -> Result<Option<Value>, AppError> {
    validate_namespace(&namespace)?;
    let key = state
        .current_workspace_key()
        .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))?;
    store.workspace_data_get(&key, &namespace)
}

pub fn workspace_data_set_impl(
    state: &AppState,
    store: &PersistenceStore,
    namespace: String,
    value: Value,
) -> Result<(), AppError> {
    validate_namespace(&namespace)?;
    let key = state
        .current_workspace_key()
        .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))?;
    store.workspace_data_set(&key, &namespace, value)
}

/// 启动自动恢复失败后标记远程条目不可用;成功打开时由登记自动清除。
pub fn workspace_registry_mark_unavailable_impl(
    store: &PersistenceStore,
    key: String,
) -> Result<(), AppError> {
    validate_key(&key)?;
    store.mark_unavailable(&key)
}

#[tauri::command]
pub fn workspace_registry(app: AppHandle) -> Result<WorkspaceRegistryResponse, AppError> {
    Ok(workspace_registry_impl(store_for(&app)))
}

#[tauri::command]
pub fn workspace_registry_mark_unavailable(app: AppHandle, key: String) -> Result<(), AppError> {
    workspace_registry_mark_unavailable_impl(store_for(&app), key)
}

#[tauri::command]
pub fn workspace_registry_remove(app: AppHandle, key: String) -> Result<(), AppError> {
    workspace_registry_remove_impl(store_for(&app), key)
}

#[tauri::command]
pub fn workspace_data_get(
    app: AppHandle,
    state: State<'_, AppState>,
    namespace: String,
) -> Result<Option<Value>, AppError> {
    workspace_data_get_impl(state.inner(), store_for(&app), namespace)
}

#[tauri::command]
pub fn workspace_data_set(
    app: AppHandle,
    state: State<'_, AppState>,
    namespace: String,
    value: Value,
) -> Result<(), AppError> {
    workspace_data_set_impl(state.inner(), store_for(&app), namespace, value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::persistence::RegistryEntry;

    #[test]
    fn remote_registry_entries_use_persisted_availability() {
        let dir = tempfile::tempdir().expect("temp dir");
        let store = PersistenceStore::at(dir.path().to_path_buf());
        store
            .register_entry(RegistryEntry {
                key: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".into(),
                display_path: "dev@build-01  /srv".into(),
                last_opened_at: 1,
                connection_id: Some("conn-1".into()),
                remote_path: Some("/srv".into()),
                unavailable: false,
            })
            .expect("register remote entry");
        // 本地条目仍按磁盘探测;不存在的路径不可用。
        store
            .register(
                "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb".into(),
                r"D:\definitely-missing-osmr".into(),
                2,
            )
            .expect("register local entry");

        let response = workspace_registry_impl(&store);
        assert_eq!(response.entries.len(), 2);
        let remote = response
            .entries
            .iter()
            .find(|entry| entry.key == "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
            .expect("remote entry listed");
        let local = response
            .entries
            .iter()
            .find(|entry| entry.key == "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
            .expect("local entry listed");
        assert_eq!(remote.connection_id.as_deref(), Some("conn-1"));
        assert_eq!(remote.remote_path.as_deref(), Some("/srv"));
        assert!(
            remote.available,
            "remote availability never hits the network"
        );
        assert!(!local.available, "local availability probes disk");

        workspace_registry_mark_unavailable_impl(&store, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".into())
            .expect("mark");
        let response = workspace_registry_impl(&store);
        let remote = response
            .entries
            .iter()
            .find(|entry| entry.key == "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
            .expect("remote entry listed");
        assert!(!remote.available, "unavailable mark honored");
    }
}
