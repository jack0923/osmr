//! 通道解析与端点派生(design D1):`OSMR_CHANNEL`(缺省 stable)与
//! `OSMR_UPDATE_BASE` 在构建期注入;端点固定为
//! `{BASE}/updates/{channel}/latest.json`,通道同时决定验签公钥。
//! debug 构建恒禁用;BASE 缺失或非法时更新静默禁用。

use tauri::Url;

/// stable 通道(默认)。
pub const STABLE_CHANNEL: &str = "stable";
/// dev 通道(开发构建)。
pub const DEV_CHANNEL: &str = "dev";

/// stable 通道验签公钥(`tauri signer generate` 产出的 `.key.pub` 内容)。
pub const STABLE_PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDVFNDYzN0VDN0ZDODRDNTgKUldSWVRNaC83RGRHWHRKSzhIZ25WNW5wWUluc0lBelYzUTJycHI4d2VManlLQm9KRUVuUGVOTDIK";
/// dev 通道验签公钥(与 stable 完全隔离)。
pub const DEV_PUBKEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDhDNDdEQzhGNUJFMzJDMDcKUldRSExPTmJqOXhIakNYcDBLUnJEcWtLc3dGUW9sVGRNVWtrNXVzTzJPNkltMEYzaUhuTHZZOSsK";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Channel {
    Stable,
    Dev,
}

impl Channel {
    /// `OSMR_CHANNEL` 解析:缺省与未知值一律回落到 stable。
    pub fn parse(value: Option<&str>) -> Self {
        match value.map(str::trim) {
            Some(DEV_CHANNEL) => Self::Dev,
            _ => Self::Stable,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Stable => STABLE_CHANNEL,
            Self::Dev => DEV_CHANNEL,
        }
    }

    pub fn pubkey(self) -> &'static str {
        match self {
            Self::Stable => STABLE_PUBKEY,
            Self::Dev => DEV_PUBKEY,
        }
    }

    pub fn is_dev(self) -> bool {
        matches!(self, Self::Dev)
    }
}

/// 构建期固定的更新配置:通道、检查端点与验签公钥。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdateConfig {
    pub channel: Channel,
    pub endpoint: Url,
    pub pubkey: String,
}

/// 编译期配置:debug 构建、BASE 缺失或非法时返回 None(更新静默禁用)。
pub fn compile_time_config() -> Option<UpdateConfig> {
    resolve_with_debug(
        cfg!(debug_assertions),
        option_env!("OSMR_CHANNEL"),
        option_env!("OSMR_UPDATE_BASE"),
    )
}

/// 由通道与 BASE 派生配置;供单元测试使用(不应用 debug 禁用)。
pub fn resolve(channel: Option<&str>, base: Option<&str>) -> Option<UpdateConfig> {
    resolve_with_debug(false, channel, base)
}

fn resolve_with_debug(
    debug: bool,
    channel: Option<&str>,
    base: Option<&str>,
) -> Option<UpdateConfig> {
    if debug {
        return None;
    }
    let base = base?.trim().trim_end_matches('/');
    if base.is_empty() {
        return None;
    }
    let channel = Channel::parse(channel);
    let endpoint = Url::parse(&format!("{base}/updates/{}/latest.json", channel.as_str())).ok()?;
    if !matches!(endpoint.scheme(), "http" | "https") {
        return None;
    }
    Some(UpdateConfig {
        channel,
        endpoint,
        pubkey: channel.pubkey().to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stable_is_the_default_channel() {
        let config = resolve(None, Some("https://updates.example.com")).expect("config");
        assert_eq!(config.channel, Channel::Stable);
        assert_eq!(
            config.endpoint.as_str(),
            "https://updates.example.com/updates/stable/latest.json"
        );
        assert_eq!(config.pubkey, STABLE_PUBKEY);
    }

    #[test]
    fn dev_channel_is_selected_explicitly() {
        let config = resolve(Some("dev"), Some("http://10.0.0.5:8730")).expect("config");
        assert_eq!(config.channel, Channel::Dev);
        assert_eq!(
            config.endpoint.as_str(),
            "http://10.0.0.5:8730/updates/dev/latest.json"
        );
        assert_eq!(config.pubkey, DEV_PUBKEY);
        assert_ne!(config.pubkey, STABLE_PUBKEY);
    }

    #[test]
    fn debug_builds_never_get_a_config() {
        assert!(resolve_with_debug(true, Some("dev"), Some("http://10.0.0.5:8730")).is_none());
        assert!(compile_time_config().is_none(), "tests run as debug builds");
    }

    #[test]
    fn missing_or_blank_base_disables_updates_silently() {
        assert!(resolve(None, None).is_none());
        assert!(resolve(Some("dev"), None).is_none());
        assert!(resolve(None, Some("   ")).is_none());
        assert!(resolve(None, Some("https://updates.example.com/")).is_some());
    }

    #[test]
    fn invalid_base_disables_updates_silently() {
        assert!(resolve(None, Some("not a url")).is_none());
        assert!(resolve(None, Some("ftp://updates.example.com")).is_none());
        assert!(resolve(None, Some("file:///srv/updates")).is_none());
    }

    #[test]
    fn endpoint_join_normalizes_trailing_slashes() {
        let config = resolve(Some("dev"), Some("https://updates.example.com/")).expect("config");
        assert_eq!(
            config.endpoint.as_str(),
            "https://updates.example.com/updates/dev/latest.json"
        );
    }
}
