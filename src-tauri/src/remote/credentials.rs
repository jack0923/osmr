//! 远程连接凭据:优先系统凭据管理器(Windows Credential Manager),
//! 不可用时退回进程内会话缓存并在写入结果中标记;任何路径不落盘明文。

use std::collections::HashMap;
use std::sync::Mutex;

use serde::Serialize;

/// 凭据管理器中的服务名(osmr 的凭据统一命名空间)。
const KEYRING_SERVICE: &str = "osmr.remote";

/// 凭据写入结果:是否已持久化到系统凭据管理器。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CredentialPersistence {
    /// 已写入系统凭据管理器,跨启动可用。
    System,
    /// 凭据管理器不可用,仅保存在本次会话内存中(界面需明确提示)。
    SessionOnly,
}

/// 凭据后端抽象:便于测试注入失败或模拟实现。
pub trait SecretBackend: Send + Sync {
    fn set(&self, key: &str, secret: &str) -> Result<(), String>;
    fn get(&self, key: &str) -> Result<Option<String>, String>;
    fn delete(&self, key: &str) -> Result<(), String>;
}

/// 系统凭据管理器后端。
pub struct KeyringBackend;

impl SecretBackend for KeyringBackend {
    fn set(&self, key: &str, secret: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, key).map_err(|error| error.to_string())?;
        entry
            .set_password(secret)
            .map_err(|error| error.to_string())
    }

    fn get(&self, key: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, key).map_err(|error| error.to_string())?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    fn delete(&self, key: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(KEYRING_SERVICE, key).map_err(|error| error.to_string())?;
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(keyring::Error::NoEntry) => Ok(()),
            Err(error) => Err(error.to_string()),
        }
    }
}

/// 凭据存取器:会话缓存 + 系统后端;缓存保证本次会话内的最新值立即可用,
/// 也承载系统后端不可用时的回退。
pub struct Credentials {
    backend: Box<dyn SecretBackend>,
    cache: Mutex<HashMap<String, String>>,
}

impl Default for Credentials {
    fn default() -> Self {
        Self::system()
    }
}

impl Credentials {
    pub fn with_backend(backend: Box<dyn SecretBackend>) -> Self {
        Self {
            backend,
            cache: Mutex::new(HashMap::new()),
        }
    }

    pub fn system() -> Self {
        Self::with_backend(Box::new(KeyringBackend))
    }

    /// 保存凭据:总是先入会话缓存;系统后端失败不报错,以 SessionOnly 提示。
    pub fn store(&self, connection_id: &str, secret: &str) -> CredentialPersistence {
        self.cache
            .lock()
            .expect("credential cache poisoned")
            .insert(connection_id.to_string(), secret.to_string());
        match self.backend.set(connection_id, secret) {
            Ok(()) => CredentialPersistence::System,
            Err(_) => CredentialPersistence::SessionOnly,
        }
    }

    /// 读取凭据:会话缓存优先(本次会话最新值),其次系统后端;均无则为 None。
    pub fn load(&self, connection_id: &str) -> Option<String> {
        if let Some(secret) = self
            .cache
            .lock()
            .expect("credential cache poisoned")
            .get(connection_id)
            .cloned()
        {
            return Some(secret);
        }
        self.backend.get(connection_id).ok().flatten()
    }

    /// 删除凭据(会话缓存与系统后端);后端失败静默,删除语义幂等。
    pub fn forget(&self, connection_id: &str) {
        self.cache
            .lock()
            .expect("credential cache poisoned")
            .remove(connection_id);
        let _ = self.backend.delete(connection_id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::persistence::{ConnectionAuth, ConnectionEntry, PersistenceStore};
    use std::sync::Arc;
    use std::sync::Mutex as StdMutex;

    #[derive(Clone, Default)]
    struct MockBackend {
        entries: Arc<StdMutex<HashMap<String, String>>>,
        fail: bool,
    }

    impl SecretBackend for MockBackend {
        fn set(&self, key: &str, secret: &str) -> Result<(), String> {
            if self.fail {
                return Err("backend unavailable".into());
            }
            self.entries
                .lock()
                .expect("mock backend")
                .insert(key.to_string(), secret.to_string());
            Ok(())
        }

        fn get(&self, key: &str) -> Result<Option<String>, String> {
            if self.fail {
                return Err("backend unavailable".into());
            }
            Ok(self.entries.lock().expect("mock backend").get(key).cloned())
        }

        fn delete(&self, key: &str) -> Result<(), String> {
            if self.fail {
                return Err("backend unavailable".into());
            }
            self.entries.lock().expect("mock backend").remove(key);
            Ok(())
        }
    }

    #[test]
    fn store_and_load_via_system_backend() {
        let backend = MockBackend::default();
        let entries = Arc::clone(&backend.entries);
        let credentials = Credentials::with_backend(Box::new(backend));

        assert_eq!(
            credentials.store("conn-1", "s3cret"),
            CredentialPersistence::System
        );
        assert_eq!(credentials.load("conn-1").as_deref(), Some("s3cret"));
        assert_eq!(
            entries
                .lock()
                .expect("mock backend")
                .get("conn-1")
                .map(String::as_str),
            Some("s3cret"),
            "system backend received the secret"
        );

        credentials.forget("conn-1");
        assert!(entries.lock().expect("mock backend").is_empty());
    }

    #[test]
    fn unavailable_backend_falls_back_to_session_only() {
        let backend = MockBackend {
            entries: Arc::new(StdMutex::new(HashMap::new())),
            fail: true,
        };
        let credentials = Credentials::with_backend(Box::new(backend));

        assert_eq!(
            credentials.store("conn-1", "session-secret"),
            CredentialPersistence::SessionOnly
        );
        assert_eq!(
            credentials.load("conn-1").as_deref(),
            Some("session-secret"),
            "session cache serves the value"
        );

        // 模拟重启:新的凭据器没有会话缓存,后端不可用 => 读不到。
        let restarted = Credentials::with_backend(Box::new(MockBackend {
            entries: Arc::new(StdMutex::new(HashMap::new())),
            fail: true,
        }));
        assert_eq!(restarted.load("conn-1"), None);
    }

    #[test]
    fn secret_is_never_written_into_the_connection_record() {
        let dir = tempfile::tempdir().expect("temp dir");
        let store = PersistenceStore::at(dir.path().to_path_buf());
        store
            .insert_connection(ConnectionEntry {
                id: "conn-1".into(),
                host: "build-01".into(),
                port: 22,
                user: "dev".into(),
                name: None,
                auth: ConnectionAuth::Password,
                key_path: None,
                host_key_fingerprint: None,
            })
            .expect("insert connection");

        let credentials = Credentials::with_backend(Box::new(MockBackend {
            entries: Arc::new(StdMutex::new(HashMap::new())),
            fail: true,
        }));
        credentials.store("conn-1", "never-on-disk");

        let raw = std::fs::read_to_string(dir.path().join("connections.json"))
            .expect("connection record exists");
        assert!(
            !raw.contains("never-on-disk"),
            "credentials must not be persisted into connections.json"
        );
        assert!(
            !raw.contains("\"password\":"),
            "no credential field exists in the record"
        );
    }
}
