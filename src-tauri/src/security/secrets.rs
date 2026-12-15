//! 凭据存取(远程连接与 AI 服务商密钥共用):
//! 优先系统凭据管理器(Windows Credential Manager),不可用时退回进程内
//! 会话缓存并在写入结果中标记;任何路径不落盘明文。
//!
//! 命名空间由调用方显式指定(设计 D3):
//! - 远程连接凭据使用 `osmr.remote`;
//! - AI 服务商密钥使用 `osmr.ai`,账户名即 provider id,按服务商分别保存。

use std::collections::HashMap;
use std::sync::Mutex;

use serde::Serialize;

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

/// 系统凭据管理器后端;`service` 为凭据命名空间(如 `osmr.remote`、
/// `osmr.ai`),由调用方显式指定,不同命名空间互不读取。
pub struct KeyringBackend {
    service: &'static str,
}

impl KeyringBackend {
    pub fn new(service: &'static str) -> Self {
        Self { service }
    }
}

impl SecretBackend for KeyringBackend {
    fn set(&self, key: &str, secret: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(self.service, key).map_err(|error| error.to_string())?;
        entry
            .set_password(secret)
            .map_err(|error| error.to_string())
    }

    fn get(&self, key: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(self.service, key).map_err(|error| error.to_string())?;
        match entry.get_password() {
            Ok(secret) => Ok(Some(secret)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(error.to_string()),
        }
    }

    fn delete(&self, key: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(self.service, key).map_err(|error| error.to_string())?;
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

impl Credentials {
    /// 由注入后端构造(测试用)。
    pub fn with_backend(backend: Box<dyn SecretBackend>) -> Self {
        Self {
            backend,
            cache: Mutex::new(HashMap::new()),
        }
    }

    /// 系统凭据管理器 + 显式命名空间。
    pub fn system(service: &'static str) -> Self {
        Self::with_backend(Box::new(KeyringBackend::new(service)))
    }

    /// 保存凭据:总是先入会话缓存;系统后端失败不报错,以 SessionOnly 提示。
    pub fn store(&self, id: &str, secret: &str) -> CredentialPersistence {
        self.cache
            .lock()
            .expect("credential cache poisoned")
            .insert(id.to_string(), secret.to_string());
        match self.backend.set(id, secret) {
            Ok(()) => CredentialPersistence::System,
            Err(_) => CredentialPersistence::SessionOnly,
        }
    }

    /// 读取凭据:会话缓存优先(本次会话最新值),其次系统后端;均无则为 None。
    pub fn load(&self, id: &str) -> Option<String> {
        if let Some(secret) = self
            .cache
            .lock()
            .expect("credential cache poisoned")
            .get(id)
            .cloned()
        {
            return Some(secret);
        }
        self.backend.get(id).ok().flatten()
    }

    /// 删除凭据(会话缓存与系统后端);后端失败静默,删除语义幂等。
    pub fn forget(&self, id: &str) {
        self.cache
            .lock()
            .expect("credential cache poisoned")
            .remove(id);
        let _ = self.backend.delete(id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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
    fn credential_namespaces_do_not_collide() {
        // 同一账户名写入两个不同服务命名空间,互不可见。
        let remote_store = Credentials::with_backend(Box::new(MockBackend::default()));
        let ai_store = Credentials::with_backend(Box::new(MockBackend::default()));
        remote_store.store("shared", "remote-secret");
        ai_store.store("shared", "ai-secret");

        assert_eq!(
            remote_store.load("shared").as_deref(),
            Some("remote-secret")
        );
        assert_eq!(ai_store.load("shared").as_deref(), Some("ai-secret"));

        ai_store.forget("shared");
        assert_eq!(ai_store.load("shared"), None);
        assert_eq!(
            remote_store.load("shared").as_deref(),
            Some("remote-secret"),
            "clearing one namespace must not clear the other"
        );
    }
}
