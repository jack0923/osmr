//! 远程连接命令:连接的创建/读取/修改/删除与凭据写入。
//! 连接记录只含非敏感元数据;凭据经 `Credentials` 写入系统安全存储,
//! 写入结果以 `credentialPersistence` 告知前端是否仅本次会话有效。

use crate::error::{AppError, ErrorCode};
use crate::persistence::{ConnectionAuth, ConnectionEntry, PersistenceStore};
use crate::remote::connection::{ConnectionOptions, connect as remote_connect};
use crate::remote::credentials::{CredentialPersistence, Credentials};
use crate::state::AppState;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

use super::persistence::store_for;

const MAX_NAME_LEN: usize = 100;
const MAX_HOST_LEN: usize = 255;
const MAX_USER_LEN: usize = 128;
const MAX_KEY_PATH_LEN: usize = 4096;

/// 连接创建/修改的前端输入;`secret` 只写不读,永不回传。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionInput {
    /// 修改时必填;创建时忽略(后端生成 id)。
    #[serde(default)]
    pub id: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    pub host: String,
    #[serde(default)]
    pub port: Option<u16>,
    pub user: String,
    #[serde(default)]
    pub auth: Option<ConnectionAuth>,
    #[serde(default)]
    pub key_path: Option<String>,
    #[serde(default)]
    pub secret: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectionSaveResult {
    pub connection: ConnectionEntry,
    /// 本次是否写入了凭据及其持久化位置;未提交凭据时为 null。
    pub credential_persistence: Option<CredentialPersistence>,
}

fn invalid(message: &str) -> AppError {
    AppError::new(ErrorCode::InvalidConnection, message)
}

/// 校验并归一输入;id 由调用方填空位。
fn validate_input(input: &ConnectionInput) -> Result<ConnectionEntry, AppError> {
    let host = input.host.trim();
    if host.is_empty()
        || host.len() > MAX_HOST_LEN
        || host.chars().any(|ch| ch.is_whitespace() || ch.is_control())
    {
        return Err(invalid("主机名不合法"));
    }

    let port = input.port.unwrap_or(22);
    if port == 0 {
        return Err(invalid("端口必须在 1–65535 之间"));
    }

    let user = input.user.trim();
    if user.is_empty() || user.len() > MAX_USER_LEN || user.chars().any(char::is_control) {
        return Err(invalid("用户名不合法"));
    }

    let name = input
        .name
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
        .map(str::to_string);
    if name
        .as_deref()
        .is_some_and(|name| name.chars().count() > MAX_NAME_LEN)
    {
        return Err(invalid("连接名称过长"));
    }

    let auth = input.auth.unwrap_or_default();
    let key_path = match auth {
        ConnectionAuth::KeyFile => {
            let path = input.key_path.as_deref().map(str::trim).unwrap_or_default();
            if path.is_empty() || path.len() > MAX_KEY_PATH_LEN {
                return Err(invalid("密钥文件路径不能为空"));
            }
            Some(path.to_string())
        }
        ConnectionAuth::Password => None,
    };

    Ok(ConnectionEntry {
        id: String::new(),
        host: host.to_string(),
        port,
        user: user.to_string(),
        name,
        auth,
        key_path,
        host_key_fingerprint: None,
    })
}

pub fn list_connections_impl(store: &PersistenceStore) -> Vec<ConnectionEntry> {
    store.read_connections()
}

pub fn create_connection_impl(
    store: &PersistenceStore,
    credentials: &Credentials,
    input: ConnectionInput,
) -> Result<ConnectionSaveResult, AppError> {
    let mut entry = validate_input(&input)?;
    entry.id = uuid::Uuid::new_v4().to_string();
    store.insert_connection(entry.clone())?;
    let credential_persistence = input
        .secret
        .as_deref()
        .map(|secret| credentials.store(&entry.id, secret));
    Ok(ConnectionSaveResult {
        connection: entry,
        credential_persistence,
    })
}

pub fn update_connection_impl(
    store: &PersistenceStore,
    credentials: &Credentials,
    input: ConnectionInput,
) -> Result<ConnectionSaveResult, AppError> {
    let id = input.id.clone().ok_or_else(|| invalid("缺少连接标识"))?;
    let existing = store
        .connection(&id)
        .ok_or_else(|| AppError::not_found("连接不存在"))?;

    let mut entry = validate_input(&input)?;
    entry.id = id;
    // 指纹锁定跟随主机身份:主机/端口不变则保留 TOFU 指纹,
    // 变更后清空,下次连接需重新确认(设计 D3)。
    entry.host_key_fingerprint = if existing.host == entry.host && existing.port == entry.port {
        existing.host_key_fingerprint
    } else {
        None
    };

    store.update_connection(entry.clone())?;
    let credential_persistence = input
        .secret
        .as_deref()
        .map(|secret| credentials.store(&entry.id, secret));
    Ok(ConnectionSaveResult {
        connection: entry,
        credential_persistence,
    })
}

pub fn delete_connection_impl(
    store: &PersistenceStore,
    credentials: &Credentials,
    id: &str,
) -> Result<bool, AppError> {
    // 级联:先按连接清理其工作区条目与私有数据,再删除连接本身。
    store.remove_entries_for_connection(id)?;
    let removed = store.remove_connection(id)?.is_some();
    if removed {
        credentials.forget(id);
    }
    Ok(removed)
}

pub fn set_connection_credential_impl(
    store: &PersistenceStore,
    credentials: &Credentials,
    id: &str,
    secret: &str,
) -> Result<CredentialPersistence, AppError> {
    if store.connection(id).is_none() {
        return Err(AppError::not_found("连接不存在"));
    }
    Ok(credentials.store(id, secret))
}

/// 探针结果:服务器指纹与是否与已锁定指纹一致。
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProbeResult {
    pub fingerprint: String,
    pub matches_pinned: bool,
}

/// 连接探针:认证并回报服务器指纹(不建立工作区)。
/// 用于首次连接的指纹确认与已锁定连接的连通性检查。
pub async fn probe_connection_impl(
    state: &AppState,
    store: &PersistenceStore,
    id: &str,
) -> Result<ProbeResult, AppError> {
    let entry = store
        .connection(id)
        .ok_or_else(|| AppError::not_found("连接不存在"))?;
    let options = ConnectionOptions {
        host: entry.host.clone(),
        port: entry.port,
        user: entry.user.clone(),
        auth: entry.auth,
        key_path: entry.key_path.clone(),
        secret: state.credentials.load(id),
        expected_fingerprint: None,
    };
    let connected = remote_connect(options).await?;
    let fingerprint = connected.fingerprint.clone();
    let matches_pinned = entry.host_key_fingerprint.as_deref() == Some(fingerprint.as_str());
    drop(connected);
    Ok(ProbeResult {
        fingerprint,
        matches_pinned,
    })
}

/// 未保存/未提交凭据的检测连接:用输入字段直接建立一次连接并回报指纹,
/// 不写入连接注册表;已存在连接可复用其已保存的凭据。
pub async fn probe_input_impl(
    state: &AppState,
    store: &PersistenceStore,
    input: ConnectionInput,
) -> Result<ProbeResult, AppError> {
    let entry = validate_input(&input)?;
    let pinned = input
        .id
        .as_deref()
        .and_then(|id| store.connection(id))
        .and_then(|existing| existing.host_key_fingerprint);
    let secret = input.secret.clone().or_else(|| {
        input
            .id
            .as_deref()
            .and_then(|id| state.credentials.load(id))
    });
    let options = ConnectionOptions {
        host: entry.host,
        port: entry.port,
        user: entry.user,
        auth: entry.auth,
        key_path: entry.key_path,
        secret,
        expected_fingerprint: None,
    };
    let connected = remote_connect(options).await?;
    let fingerprint = connected.fingerprint.clone();
    drop(connected);
    Ok(ProbeResult {
        matches_pinned: pinned.as_deref().is_none_or(|pinned| pinned == fingerprint),
        fingerprint,
    })
}

/// 用户确认后锁定主机指纹(TOFU);格式受校验。
pub fn trust_connection_host_impl(
    store: &PersistenceStore,
    id: &str,
    fingerprint: &str,
) -> Result<(), AppError> {
    let mut entry = store
        .connection(id)
        .ok_or_else(|| AppError::not_found("连接不存在"))?;
    if !fingerprint.starts_with("SHA256:") || fingerprint.len() > 256 {
        return Err(invalid("主机指纹格式不合法"));
    }
    entry.host_key_fingerprint = Some(fingerprint.to_string());
    store.update_connection(entry)
}

#[tauri::command]
pub async fn connection_probe(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<ProbeResult, AppError> {
    probe_connection_impl(state.inner(), store_for(&app), &id).await
}

#[tauri::command]
pub async fn connection_probe_input(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ConnectionInput,
) -> Result<ProbeResult, AppError> {
    probe_input_impl(state.inner(), store_for(&app), input).await
}

#[tauri::command]
pub fn connection_trust_host(
    app: AppHandle,
    id: String,
    fingerprint: String,
) -> Result<(), AppError> {
    trust_connection_host_impl(store_for(&app), &id, &fingerprint)
}

#[tauri::command]
pub fn connections_list(
    app: AppHandle,
    _state: State<'_, AppState>,
) -> Result<Vec<ConnectionEntry>, AppError> {
    Ok(list_connections_impl(store_for(&app)))
}

#[tauri::command]
pub fn connection_create(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ConnectionInput,
) -> Result<ConnectionSaveResult, AppError> {
    create_connection_impl(store_for(&app), &state.credentials, input)
}

#[tauri::command]
pub fn connection_update(
    app: AppHandle,
    state: State<'_, AppState>,
    input: ConnectionInput,
) -> Result<ConnectionSaveResult, AppError> {
    update_connection_impl(store_for(&app), &state.credentials, input)
}

#[tauri::command]
pub fn connection_delete(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<bool, AppError> {
    delete_connection_impl(store_for(&app), &state.credentials, &id)
}

#[tauri::command]
pub fn connection_set_credential(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    secret: String,
) -> Result<CredentialPersistence, AppError> {
    set_connection_credential_impl(store_for(&app), &state.credentials, &id, &secret)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::remote::credentials::SecretBackend;
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex};

    #[derive(Clone, Default)]
    struct MemoryBackend {
        entries: Arc<Mutex<HashMap<String, String>>>,
    }

    impl SecretBackend for MemoryBackend {
        fn set(&self, key: &str, secret: &str) -> Result<(), String> {
            self.entries
                .lock()
                .expect("memory backend")
                .insert(key.to_string(), secret.to_string());
            Ok(())
        }

        fn get(&self, key: &str) -> Result<Option<String>, String> {
            Ok(self
                .entries
                .lock()
                .expect("memory backend")
                .get(key)
                .cloned())
        }

        fn delete(&self, key: &str) -> Result<(), String> {
            self.entries.lock().expect("memory backend").remove(key);
            Ok(())
        }
    }

    fn setup() -> (tempfile::TempDir, PersistenceStore, Credentials) {
        let dir = tempfile::tempdir().expect("temp dir");
        let store = PersistenceStore::at(dir.path().to_path_buf());
        let credentials = Credentials::with_backend(Box::new(MemoryBackend::default()));
        (dir, store, credentials)
    }

    fn input(host: &str) -> ConnectionInput {
        ConnectionInput {
            id: None,
            name: None,
            host: host.into(),
            port: None,
            user: "dev".into(),
            auth: None,
            key_path: None,
            secret: Some("pw".into()),
        }
    }

    fn with_id(mut input: ConnectionInput, id: &str) -> ConnectionInput {
        input.id = Some(id.into());
        input
    }

    #[test]
    fn create_list_update_delete_roundtrip() {
        let (_dir, store, credentials) = setup();

        let created = create_connection_impl(&store, &credentials, input("build-01")).unwrap();
        assert_eq!(
            created.credential_persistence,
            Some(CredentialPersistence::System)
        );
        let id = created.connection.id.clone();
        assert_eq!(credentials.load(&id).as_deref(), Some("pw"));

        let listed = list_connections_impl(&store);
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].host, "build-01");
        assert_eq!(listed[0].port, 22);

        let mut update = with_id(input("build-02"), &id);
        update.port = Some(2222);
        update.secret = None;
        let updated = update_connection_impl(&store, &credentials, update).unwrap();
        assert_eq!(updated.connection.host, "build-02");
        assert_eq!(updated.connection.port, 2222);
        assert_eq!(updated.credential_persistence, None);

        let removed = delete_connection_impl(&store, &credentials, &id).unwrap();
        assert!(removed);
        assert!(list_connections_impl(&store).is_empty());
        assert_eq!(credentials.load(&id), None, "credential deleted with it");
        assert!(!delete_connection_impl(&store, &credentials, &id).unwrap());
    }

    #[test]
    fn input_validation_rejects_invalid_shapes() {
        let (_dir, store, credentials) = setup();
        let cases: [(&str, Option<u16>); 3] =
            [("", None), ("bad host", None), ("ok-host", Some(0))];
        for (host, port) in cases {
            let mut input = input(host);
            input.port = port;
            let error = create_connection_impl(&store, &credentials, input).unwrap_err();
            assert_eq!(error.code, ErrorCode::InvalidConnection, "host={host:?}");
        }

        let mut key_file = input("ok-host");
        key_file.auth = Some(ConnectionAuth::KeyFile);
        key_file.key_path = None;
        let error = create_connection_impl(&store, &credentials, key_file).unwrap_err();
        assert_eq!(error.code, ErrorCode::InvalidConnection);

        let key_file_ok = {
            let mut input = input("ok-host");
            input.auth = Some(ConnectionAuth::KeyFile);
            input.key_path = Some(r"C:\keys\id_ed25519".into());
            input
        };
        let created = create_connection_impl(&store, &credentials, key_file_ok).unwrap();
        assert_eq!(created.connection.auth, ConnectionAuth::KeyFile);
        assert_eq!(
            created.connection.key_path.as_deref(),
            Some(r"C:\keys\id_ed25519")
        );
    }

    #[test]
    fn fingerprint_survives_same_host_edit_and_clears_on_host_change() {
        let (_dir, store, credentials) = setup();
        let created = create_connection_impl(&store, &credentials, input("build-01")).unwrap();
        let id = created.connection.id.clone();

        let mut pinned = store.connection(&id).unwrap();
        pinned.host_key_fingerprint = Some("SHA256:pinned".into());
        store.update_connection(pinned).unwrap();

        let updated =
            update_connection_impl(&store, &credentials, with_id(input("build-01"), &id)).unwrap();
        assert_eq!(
            updated.connection.host_key_fingerprint.as_deref(),
            Some("SHA256:pinned"),
            "same host keeps TOFU pin"
        );

        let moved =
            update_connection_impl(&store, &credentials, with_id(input("build-02"), &id)).unwrap();
        assert_eq!(
            moved.connection.host_key_fingerprint, None,
            "host change requires re-confirmation"
        );
    }

    #[test]
    fn deleting_a_connection_cascades_workspace_entries() {
        use crate::persistence::RegistryEntry;

        let (_dir, store, credentials) = setup();
        let created = create_connection_impl(&store, &credentials, input("build-01")).unwrap();
        let id = created.connection.id.clone();

        store
            .register_entry(RegistryEntry {
                key: "remote-1".into(),
                display_path: "dev@build-01  /srv/project".into(),
                last_opened_at: 1,
                connection_id: Some(id.clone()),
                remote_path: Some("/srv/project".into()),
                unavailable: false,
            })
            .unwrap();
        store
            .register("local-1".into(), "D:\\local".into(), 2)
            .unwrap();
        store
            .workspace_data_set("remote-1", "note", serde_json::json!({"v": 1}))
            .unwrap();

        assert!(delete_connection_impl(&store, &credentials, &id).unwrap());

        let entries = store.read_registry();
        assert_eq!(entries.len(), 1, "local entry survives");
        assert_eq!(entries[0].key, "local-1");
        assert_eq!(
            store.workspace_data_get("remote-1", "note").unwrap(),
            None,
            "cascaded workspace data deleted"
        );
        assert_eq!(credentials.load(&id), None);
    }

    #[test]
    fn set_credential_requires_existing_connection() {
        let (_dir, store, credentials) = setup();
        let error =
            set_connection_credential_impl(&store, &credentials, "missing", "pw").unwrap_err();
        assert_eq!(error.code, ErrorCode::NotFound);

        let created = create_connection_impl(&store, &credentials, input("build-01")).unwrap();
        let id = created.connection.id;
        assert_eq!(
            set_connection_credential_impl(&store, &credentials, &id, "new-pw").unwrap(),
            CredentialPersistence::System
        );
        assert_eq!(credentials.load(&id).as_deref(), Some("new-pw"));
    }
}
