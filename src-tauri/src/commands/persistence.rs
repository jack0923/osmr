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
            .map(|dir| dir.join("mdreader"))
            .unwrap_or_else(|_| fallback_app_data_dir());
        PersistenceStore::at(dir)
    })
}

fn fallback_app_data_dir() -> PathBuf {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir)
        .join("mdreader")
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
            let available = fs::metadata(&entry.display_path)
                .map(|metadata| metadata.is_dir())
                .unwrap_or(false);
            RegistryEntryResponse {
                key: entry.key,
                display_path: entry.display_path,
                last_opened_at: entry.last_opened_at,
                available,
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
    let root = state
        .current_root()
        .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))?;
    store.workspace_data_get(&PersistenceStore::derive_key(&root), &namespace)
}

pub fn workspace_data_set_impl(
    state: &AppState,
    store: &PersistenceStore,
    namespace: String,
    value: Value,
) -> Result<(), AppError> {
    validate_namespace(&namespace)?;
    let root = state
        .current_root()
        .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))?;
    store.workspace_data_set(&PersistenceStore::derive_key(&root), &namespace, value)
}

#[tauri::command]
pub fn workspace_registry(app: AppHandle) -> Result<WorkspaceRegistryResponse, AppError> {
    Ok(workspace_registry_impl(store_for(&app)))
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
