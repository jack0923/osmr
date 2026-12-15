//! 携密请求专用网络边界：代理检测、DNS 公网校验和目标固定。
use crate::error::{AppError, ErrorCode};
use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    time::Duration,
};

fn invalid_target(message: &str) -> AppError {
    AppError::new(ErrorCode::AiRequestFailed, message)
}

fn public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(a == 0
        || a == 10
        || a == 127
        || a >= 224
        || (a == 100 && (64..=127).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 192 && b == 0 && c == 0)
        || (a == 192 && b == 0 && c == 2)
        || (a == 192 && b == 88 && c == 99)
        || (a == 198 && (b == 18 || b == 19))
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113))
}

fn public_v6(ip: Ipv6Addr) -> bool {
    if let Some(v4) = ip.to_ipv4_mapped() {
        return public_v4(v4);
    }
    let s = ip.segments();
    // 保守地只接受全球单播，并排除 IETF 特殊用途与文档网段。
    (s[0] & 0xe000) == 0x2000
        && !(s[0] == 0x2001 && (s[1] <= 0x01ff || s[1] == 0x0db8))
        && !(s[0] == 0x2002)
}

pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => public_v4(ip),
        IpAddr::V6(ip) => public_v6(ip),
    }
}

/// 常见 TUN/fake-IP 代理使用的虚拟地址段；允许经系统 TUN 代理连接，
/// 仍依赖 TLS 校验证书与禁止重定向，不将其视为普通公网地址。
fn fake_v4(ip: Ipv4Addr) -> bool {
    let [a, b, _, _] = ip.octets();
    a == 198 && matches!(b, 18 | 19)
}

fn is_tun_fake_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => fake_v4(ip),
        IpAddr::V6(ip) => {
            if let Some(v4) = ip.to_ipv4_mapped() {
                return fake_v4(v4);
            }
            let s = ip.segments();
            s[0] == 0x2001 && s[1] == 0x0002
        }
    }
}

fn validate_addresses(addresses: &[SocketAddr]) -> Result<(), AppError> {
    let all_public = !addresses.is_empty() && addresses.iter().all(|a| is_public(a.ip()));
    let all_tun_fake = !addresses.is_empty() && addresses.iter().all(|a| is_tun_fake_ip(a.ip()));
    if !all_public && !all_tun_fake {
        return Err(invalid_target("服务地址不属于安全的公网地址。"));
    }
    Ok(())
}

/// 创建每次请求独立的客户端，DNS 校验结果绑定连接，禁止重定向。
/// 显式系统/环境代理命中时拒绝；系统 TUN/fake-IP 代理返回的虚拟地址允许直连校验。
pub async fn credential_client(endpoint: &str) -> Result<reqwest::Client, AppError> {
    credential_client_with(
        endpoint,
        &hyper_util::client::proxy::matcher::Matcher::from_system(),
        |host, port| async move {
            tokio::net::lookup_host((host.as_str(), port))
                .await
                .map(|addresses| addresses.collect())
        },
    )
    .await
}

async fn credential_client_with<F, Fut>(
    endpoint: &str,
    proxy: &hyper_util::client::proxy::matcher::Matcher,
    resolve: F,
) -> Result<reqwest::Client, AppError>
where
    F: FnOnce(String, u16) -> Fut,
    Fut: std::future::Future<Output = std::io::Result<Vec<SocketAddr>>>,
{
    let normalized = super::dynamic_catalog::normalize_endpoint(endpoint)
        .ok_or_else(|| invalid_target("服务地址不安全，无法发送密钥。"))?;
    let url = reqwest::Url::parse(&normalized).map_err(|_| invalid_target("服务地址无效。"))?;
    let uri: http::Uri = normalized
        .parse()
        .map_err(|_| invalid_target("服务地址无效。"))?;
    if proxy.intercept(&uri).is_some() {
        return Err(invalid_target("当前代理无法验证服务目标，不能发送密钥。"));
    }
    let host = url
        .host_str()
        .ok_or_else(|| invalid_target("服务地址无效。"))?
        .trim_matches(['[', ']']);
    let port = url
        .port_or_known_default()
        .filter(|port| *port != 0)
        .ok_or_else(|| invalid_target("服务端口无效。"))?;
    let addresses = resolve(host.to_string(), port)
        .await
        .map_err(|_| invalid_target("无法解析服务地址。"))?;
    validate_addresses(&addresses)?;
    client_for_validated_addresses(host, &addresses)
}

// 单独构建可供本地传输测试复用；生产调用必须先校验全部地址。
fn client_for_validated_addresses(
    host: &str,
    addresses: &[SocketAddr],
) -> Result<reqwest::Client, AppError> {
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent("OSMR/0.1")
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .resolve_to_addrs(host, addresses)
        .build()
        .map_err(|_| invalid_target("无法创建安全的模型连接。"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use hyper_util::client::proxy::matcher::Matcher;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[tokio::test]
    async fn simulated_dns_is_checked_once_before_client_creation() {
        let proxy = Matcher::builder().build();
        let calls = AtomicUsize::new(0);
        let client =
            credential_client_with("https://provider.invalid:8443/v1/", &proxy, |host, port| {
                calls.fetch_add(1, Ordering::SeqCst);
                assert_eq!((host.as_str(), port), ("provider.invalid", 8443));
                async { Ok(vec!["1.1.1.1:8443".parse().unwrap()]) }
            })
            .await
            .expect("public answer");
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        // Inspect the actual constructed client, not a separate policy fixture.
        assert!(format!("{client:?}").contains("Policy(None)"));

        for answers in [
            vec![],
            vec!["1.1.1.1:443", "127.0.0.1:443"],
            vec!["[::1]:443"],
        ] {
            let addresses = answers.into_iter().map(|s| s.parse().unwrap()).collect();
            assert!(
                credential_client_with("https://provider.invalid/", &proxy, |_, _| async {
                    Ok(addresses)
                })
                .await
                .is_err()
            );
        }
        assert!(
            credential_client_with("https://provider.invalid/", &proxy, |_, _| async {
                Err(std::io::Error::other("simulated DNS failure"))
            })
            .await
            .is_err()
        );
    }

    #[tokio::test]
    async fn proxy_matching_rejects_before_dns_and_honors_exceptions() {
        let proxy = Matcher::builder()
            .https("http://127.0.0.1:9999")
            .no("allowed.invalid")
            .build();
        let calls = AtomicUsize::new(0);
        let resolve = |_, _| {
            calls.fetch_add(1, Ordering::SeqCst);
            async { Ok(vec!["1.1.1.1:443".parse().unwrap()]) }
        };
        assert!(
            credential_client_with("https://blocked.invalid/", &proxy, resolve)
                .await
                .is_err()
        );
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        assert!(
            credential_client_with("https://api.allowed.invalid/", &proxy, resolve)
                .await
                .is_ok()
        );
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert!(
            credential_client_with("https://notallowed.invalid/", &proxy, resolve)
                .await
                .is_err()
        );
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }

    #[tokio::test]
    async fn rejects_invalid_endpoints_before_resolving() {
        let proxy = Matcher::builder().build();
        for endpoint in [
            "http://provider.invalid/",
            "https://user@provider.invalid/",
            "https://provider.invalid/#fragment",
            "https://provider.invalid:0/",
        ] {
            let result = credential_client_with(endpoint, &proxy, |_, _| async {
                panic!("invalid endpoint must not reach DNS")
            })
            .await;
            assert!(result.is_err(), "{endpoint}");
        }
    }

    #[tokio::test]
    async fn pinned_client_reaches_validated_address_and_never_follows_redirect() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;
        // 使用本地 HTTP mock 检验生产客户端构建器；公网校验在上游独立测试。
        // .invalid 不能经正常 DNS 解析，成功连接证明构建器使用固定地址。
        let source = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let destination = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let source_address = source.local_addr().unwrap();
        let destination_address = destination.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = source.accept().await.unwrap();
            let mut bytes = vec![0; 8192];
            let n = socket.read(&mut bytes).await.unwrap();
            let request = String::from_utf8_lossy(&bytes[..n]).to_ascii_lowercase();
            let response = format!(
                "HTTP/1.1 302 Found\r\nLocation: http://{destination_address}/stolen\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
            );
            socket.write_all(response.as_bytes()).await.unwrap();
            request
        });
        let client = client_for_validated_addresses("provider.invalid", &[source_address]).unwrap();
        let response = client
            .get(format!(
                "http://provider.invalid:{}/models",
                source_address.port()
            ))
            .bearer_auth("synthetic-key")
            .send()
            .await
            .unwrap();
        assert!(response.status().is_redirection());
        assert!(
            server
                .await
                .unwrap()
                .contains("authorization: bearer synthetic-key")
        );
        assert!(
            tokio::time::timeout(Duration::from_millis(200), destination.accept())
                .await
                .is_err(),
            "redirect target must never receive the credential"
        );
    }

    #[test]
    fn rejects_empty_or_mixed_dns_answers() {
        let public = "1.1.1.1:443".parse().unwrap();
        let private = "127.0.0.1:443".parse().unwrap();
        let fake = "198.18.0.12:443".parse().unwrap();
        assert!(validate_addresses(&[]).is_err());
        assert!(validate_addresses(&[public]).is_ok());
        assert!(validate_addresses(&[public, private]).is_err());
        assert!(validate_addresses(&[public, fake]).is_err());
    }

    #[test]
    fn allows_tun_fake_ip_answers() {
        let v4 = "198.18.0.12:443".parse().unwrap();
        let v6 = "[2001:2::b]:443".parse().unwrap();
        assert!(validate_addresses(&[v4, v6]).is_ok());
        assert!(validate_addresses(&[v4]).is_ok());
        assert!(validate_addresses(&[v6]).is_ok());
        assert!(!is_public(v4.ip()));
        assert!(!is_public(v6.ip()));
    }

    #[tokio::test]
    async fn rejects_loopback_endpoint_before_connecting() {
        assert!(credential_client("https://127.0.0.1/").await.is_err());
        assert!(credential_client("http://example.com/").await.is_err());
    }

    #[test]
    fn blocks_private_and_special_addresses() {
        for ip in [
            "127.0.0.1",
            "10.1.1.1",
            "100.64.0.1",
            "169.254.169.254",
            "192.168.0.1",
            "192.0.2.1",
            "::1",
            "::ffff:127.0.0.1",
            "fc00::1",
            "2001:db8::1",
        ] {
            assert!(!is_public(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["1.1.1.1", "2606:4700:4700::1111"] {
            assert!(is_public(ip.parse().unwrap()), "{ip}");
        }
    }
}
