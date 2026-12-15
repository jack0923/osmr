//! 固定在线目录的获取。携密的模型发现使用独立的受限传输。

use std::time::Duration;

use crate::ai::dynamic_catalog::{
    CatalogModel, CatalogProvider, MAX_CATALOG_BYTES, Protocol, parse_catalog,
};
use crate::error::{AppError, ErrorCode};

const CATALOG_URL: &str = "https://models.dev/api.json";

fn catalog_error() -> AppError {
    AppError::new(ErrorCode::AiCatalogFailed, "模型目录获取失败，请稍后重试。")
}

/// 只从固定 HTTPS 来源读取，重定向不得改变源；限制完整响应的大小。
pub async fn fetch_catalog() -> Result<Vec<CatalogProvider>, AppError> {
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .user_agent("OSMR/0.1")
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            let url = attempt.url();
            if attempt.previous().len() >= 5
                || url.scheme() != "https"
                || url.host_str() != Some("models.dev")
                || url.port_or_known_default() != Some(443)
            {
                attempt.stop()
            } else {
                attempt.follow()
            }
        }))
        .build()
        .map_err(|_| catalog_error())?;
    let mut response = client
        .get(CATALOG_URL)
        .send()
        .await
        .map_err(|_| catalog_error())?
        .error_for_status()
        .map_err(|_| catalog_error())?;
    if response
        .content_length()
        .is_some_and(|length| length > MAX_CATALOG_BYTES as u64)
    {
        return Err(catalog_error());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| catalog_error())? {
        if chunk.len() > MAX_CATALOG_BYTES.saturating_sub(bytes.len()) {
            return Err(catalog_error());
        }
        bytes.extend_from_slice(&chunk);
    }
    parse_catalog(&bytes).map_err(|_| catalog_error())
}

const MAX_DISCOVERED_MODELS: usize = 2000;
const MAX_DISCOVERY_BYTES: usize = 4 * 1024 * 1024;

/// 此函数仅供确认和安全传输检查之后调用，不返回上游正文或密钥。
pub async fn discover(
    provider: &CatalogProvider,
    api_key: &str,
) -> Result<Vec<CatalogModel>, AppError> {
    let client = super::network::credential_client(&provider.base_url).await?;
    discover_with_client(&client, provider.protocol, &provider.base_url, api_key).await
}

async fn discover_with_client(
    client: &reqwest::Client,
    protocol: Protocol,
    base_url: &str,
    api_key: &str,
) -> Result<Vec<CatalogModel>, AppError> {
    let error = || AppError::new(ErrorCode::AiRequestFailed, "获取服务商模型列表失败。");
    let mut url = reqwest::Url::parse(base_url)
        .map_err(|_| error())?
        .join("models")
        .map_err(|_| error())?;
    match protocol {
        Protocol::Anthropic => {
            url.query_pairs_mut().append_pair("limit", "1000");
        }
        Protocol::Gemini => {
            url.query_pairs_mut().append_pair("pageSize", "1000");
        }
        Protocol::OpenAi => (),
    }
    let builder = client.get(url);
    let builder = match protocol {
        Protocol::OpenAi => builder.bearer_auth(api_key),
        Protocol::Anthropic => builder
            .header("x-api-key", api_key)
            .header("anthropic-version", "2023-06-01"),
        Protocol::Gemini => builder.header("x-goog-api-key", api_key),
    };
    let mut response = builder
        .send()
        .await
        .map_err(|_| error())?
        .error_for_status()
        .map_err(|_| error())?;
    if response
        .content_length()
        .is_some_and(|n| n > MAX_DISCOVERY_BYTES as u64)
    {
        return Err(error());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| error())? {
        if chunk.len() > MAX_DISCOVERY_BYTES.saturating_sub(bytes.len()) {
            return Err(error());
        }
        bytes.extend_from_slice(&chunk);
    }
    parse_discovery(protocol, &bytes).ok_or_else(error)
}

fn parse_discovery(protocol: Protocol, bytes: &[u8]) -> Option<Vec<CatalogModel>> {
    let data: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let items = data
        .get(if protocol == Protocol::Gemini {
            "models"
        } else {
            "data"
        })?
        .as_array()?;
    if items.len() > MAX_DISCOVERED_MODELS {
        return None;
    }
    let mut result = Vec::new();
    for item in items {
        let raw = if protocol == Protocol::Gemini {
            if !item
                .get("supportedGenerationMethods")
                .and_then(|x| x.as_array())
                .is_some_and(|a| a.iter().any(|m| m.as_str() == Some("generateContent")))
            {
                continue;
            }
            item.get("name")
                .and_then(|x| x.as_str())
                .and_then(|s| s.strip_prefix("models/"))
        } else {
            item.get("id").and_then(|x| x.as_str())
        };
        let Some(id) = raw.and_then(super::normalize_model_id) else {
            continue;
        };
        let label = item
            .get(if protocol == Protocol::Gemini {
                "displayName"
            } else {
                "display_name"
            })
            .and_then(|x| x.as_str())
            .filter(|s| !s.is_empty() && s.len() <= 2048 && !s.chars().any(char::is_control))
            .unwrap_or(&id)
            .to_string();
        if !result.iter().any(|m: &CatalogModel| m.id == id) {
            result.push(CatalogModel { id, label });
        }
    }
    Some(result)
}

/// 刷新公共目录，并在安全门禁允许时仅发现当前服务商的模型。
pub async fn refresh_catalog(
    store: &crate::persistence::PersistenceStore,
    state: &crate::state::AppState,
) -> Result<crate::ai::dynamic_catalog::CatalogView, AppError> {
    refresh_catalog_with(store, state, fetch_catalog, |provider, secret| async move {
        discover(&provider, &secret).await
    })
    .await
}

// 抽出网络调用使刷新编排可用确定性 mock 验证；生产路径仍只使用固定目录端点。
async fn refresh_catalog_with<F, FFut, D, DFut>(
    store: &crate::persistence::PersistenceStore,
    state: &crate::state::AppState,
    fetch: F,
    discover_models: D,
) -> Result<crate::ai::dynamic_catalog::CatalogView, AppError>
where
    F: FnOnce() -> FFut,
    FFut: std::future::Future<Output = Result<Vec<CatalogProvider>, AppError>>,
    D: FnOnce(CatalogProvider, String) -> DFut,
    DFut: std::future::Future<Output = Result<Vec<CatalogModel>, AppError>>,
{
    use crate::ai::dynamic_catalog::{CatalogCache, DiscoveredModels};
    let observed = store.read_ai_catalog().map(|cache| cache.fetched_at);
    let _guard = state.catalog_refresh.lock().await;
    let previous = store.read_ai_catalog();
    if previous.as_ref().map(|cache| cache.fetched_at) != observed
        && let Some(cache) = previous
    {
        return Ok(cache.view(crate::state::now_millis()));
    }
    let providers = fetch().await?;
    // 保证连续刷新即使发生在同一毫秒也有不同版本，等待者可可靠识别已完成的刷新。
    let now = crate::state::now_millis().max(
        previous
            .as_ref()
            .map(|cache| cache.fetched_at.saturating_add(1))
            .unwrap_or_default(),
    );
    let mut cache = CatalogCache {
        version: 1,
        fetched_at: now,
        providers,
        discovered: previous.map(|old| old.discovered).unwrap_or_default(),
    };
    if let Some((target, _)) = store.ai_endpoint(false)
        && target.confirmed
        && let Some(provider) = cache
            .providers
            .iter()
            .find(|p| p.id == target.provider_id && p.base_url == target.endpoint)
        && let Some(secret) = state.ai_credentials.load(&provider.id)
        && let Ok(models) = discover_models(provider.clone(), secret).await
    {
        cache.discovered.insert(
            provider.id.clone(),
            DiscoveredModels {
                fetched_at: now,
                models,
            },
        );
    }
    store.write_ai_catalog(&cache)?;
    Ok(cache.view(now))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::dynamic_catalog::CatalogCache;
    use crate::persistence::{AiConfig, PersistenceStore};
    use crate::security::secrets::{Credentials, SecretBackend};
    use crate::state::AppState;
    use std::sync::{
        Arc,
        atomic::{AtomicUsize, Ordering},
    };

    struct EmptySecretBackend;
    impl SecretBackend for EmptySecretBackend {
        fn set(&self, _: &str, _: &str) -> Result<(), String> {
            Err("test backend".into())
        }
        fn get(&self, _: &str) -> Result<Option<String>, String> {
            Ok(None)
        }
        fn delete(&self, _: &str) -> Result<(), String> {
            Ok(())
        }
    }

    fn provider(id: &str) -> CatalogProvider {
        CatalogProvider {
            id: id.into(),
            name: id.into(),
            protocol: Protocol::OpenAi,
            base_url: format!("https://{id}.example/v1/"),
            doc_url: None,
            models: vec![CatalogModel {
                id: "model".into(),
                label: "Model".into(),
            }],
            model_targets: Default::default(),
        }
    }

    fn test_state() -> AppState {
        AppState {
            ai_credentials: Credentials::with_backend(Box::new(EmptySecretBackend)),
            ..Default::default()
        }
    }

    fn cache(providers: Vec<CatalogProvider>) -> CatalogCache {
        CatalogCache {
            version: 1,
            fetched_at: 1,
            providers,
            discovered: Default::default(),
        }
    }

    #[tokio::test]
    async fn refresh_coalesces_waiters_after_one_successful_fetch() {
        let dir = tempfile::tempdir().unwrap();
        let store = PersistenceStore::at(dir.path());
        let state = test_state();
        store
            .write_ai_catalog(&cache(vec![provider("old")]))
            .unwrap();
        let count = Arc::new(AtomicUsize::new(0));
        let (started_tx, started_rx) = tokio::sync::oneshot::channel();
        let (release_tx, release_rx) = tokio::sync::oneshot::channel();
        let first_count = Arc::clone(&count);
        let first = refresh_catalog_with(
            &store,
            &state,
            || async move {
                first_count.fetch_add(1, Ordering::SeqCst);
                started_tx.send(()).unwrap();
                release_rx.await.unwrap();
                Ok(vec![provider("new")])
            },
            |_, _| async { panic!("no selected provider") },
        );
        tokio::pin!(first);
        tokio::select! {
            biased;
            result = &mut first => panic!("unexpected completion: {result:?}"),
            result = started_rx => result.unwrap(),
        }
        let second_count = Arc::clone(&count);
        let second = refresh_catalog_with(
            &store,
            &state,
            || async move {
                second_count.fetch_add(1, Ordering::SeqCst);
                Ok(vec![provider("unexpected")])
            },
            |_, _| async { panic!("no selected provider") },
        );
        tokio::pin!(second);
        tokio::select! {
            biased;
            result = &mut second => panic!("waiter completed early: {result:?}"),
            _ = tokio::task::yield_now() => (),
        }
        release_tx.send(()).unwrap();
        let (first_result, second_result) = tokio::join!(first, second);
        assert_eq!(count.load(Ordering::SeqCst), 1);
        assert_eq!(first_result.unwrap().providers[0].id, "new");
        assert_eq!(second_result.unwrap().providers[0].id, "new");
    }

    #[tokio::test]
    async fn refresh_failure_preserves_cache_and_reports_error_without_cache() {
        let dir = tempfile::tempdir().unwrap();
        let store = PersistenceStore::at(dir.path());
        let state = test_state();
        store
            .write_ai_catalog(&cache(vec![provider("saved")]))
            .unwrap();
        let fail = || async { Err(catalog_error()) };
        let no_discovery = |_, _| async { panic!("discovery must not run") };
        let err = refresh_catalog_with(&store, &state, fail, no_discovery)
            .await
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::AiCatalogFailed);
        assert_eq!(store.read_ai_catalog().unwrap().providers[0].id, "saved");
        let empty_dir = tempfile::tempdir().unwrap();
        let empty_store = PersistenceStore::at(empty_dir.path());
        let err = refresh_catalog_with(&empty_store, &state, fail, no_discovery)
            .await
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::AiCatalogFailed);
        assert!(empty_store.read_ai_catalog().is_none());
    }

    #[tokio::test]
    async fn discovery_only_queries_current_confirmed_provider_with_saved_key() {
        let dir = tempfile::tempdir().unwrap();
        let store = PersistenceStore::at(dir.path());
        let state = test_state();
        let providers = vec![provider("one"), provider("two")];
        store.write_ai_catalog(&cache(providers.clone())).unwrap();
        store
            .write_ai_config(&AiConfig {
                provider_id: "one".into(),
                model_id: "model".into(),
            })
            .unwrap();
        state.ai_credentials.store("two", "other-key");
        let count = Arc::new(AtomicUsize::new(0));
        let refresh = |count: Arc<AtomicUsize>| {
            refresh_catalog_with(
                &store,
                &state,
                || async { Ok(providers.clone()) },
                move |provider, secret| async move {
                    count.fetch_add(1, Ordering::SeqCst);
                    assert_eq!(provider.id, "one");
                    assert_eq!(secret, "one-key");
                    Ok(vec![CatalogModel {
                        id: "account-model".into(),
                        label: "Account".into(),
                    }])
                },
            )
        };
        // 无密钥或未确认时不得查询，其他服务商有密钥也无影响。
        refresh(Arc::clone(&count)).await.unwrap();
        state.ai_credentials.store("one", "one-key");
        refresh(Arc::clone(&count)).await.unwrap();
        assert_eq!(count.load(Ordering::SeqCst), 0);
        let endpoint = store.ai_endpoint(false).unwrap().0;
        store
            .confirm_ai_endpoint(
                false,
                &endpoint.provider_id,
                &endpoint.model_id,
                &endpoint.endpoint,
            )
            .unwrap();
        let view = refresh(Arc::clone(&count)).await.unwrap();
        assert_eq!(count.load(Ordering::SeqCst), 1);
        assert!(
            view.providers[0]
                .models
                .iter()
                .any(|m| m.id == "account-model")
        );
        assert!(
            !view.providers[1]
                .models
                .iter()
                .any(|m| m.id == "account-model")
        );
    }

    #[tokio::test]
    async fn discovery_failure_and_changed_endpoint_preserve_cached_models() {
        use crate::ai::dynamic_catalog::DiscoveredModels;
        let dir = tempfile::tempdir().unwrap();
        let store = PersistenceStore::at(dir.path());
        let state = test_state();
        let original = provider("one");
        let mut previous = cache(vec![original.clone()]);
        previous.discovered.insert(
            "one".into(),
            DiscoveredModels {
                fetched_at: 1,
                models: vec![CatalogModel {
                    id: "old-account-model".into(),
                    label: "Old".into(),
                }],
            },
        );
        store.write_ai_catalog(&previous).unwrap();
        store
            .write_ai_config(&AiConfig {
                provider_id: "one".into(),
                model_id: "model".into(),
            })
            .unwrap();
        state.ai_credentials.store("one", "secret-for-test");
        let target = store.ai_endpoint(false).unwrap().0;
        store
            .confirm_ai_endpoint(
                false,
                &target.provider_id,
                &target.model_id,
                &target.endpoint,
            )
            .unwrap();
        let calls = AtomicUsize::new(0);
        let view = refresh_catalog_with(
            &store,
            &state,
            || async { Ok(vec![original.clone()]) },
            |_, _| async {
                calls.fetch_add(1, Ordering::SeqCst);
                Err(AppError::new(
                    ErrorCode::AiRequestFailed,
                    "upstream failure",
                ))
            },
        )
        .await
        .unwrap();
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert!(
            view.providers[0]
                .models
                .iter()
                .any(|m| m.id == "old-account-model")
        );
        let mut changed = original;
        changed.base_url = "https://different.example/v1/".into();
        let view = refresh_catalog_with(
            &store,
            &state,
            || async { Ok(vec![changed]) },
            |_, _| async { panic!("changed endpoint must not receive a secret") },
        )
        .await
        .unwrap();
        assert!(
            view.providers[0]
                .models
                .iter()
                .any(|m| m.id == "old-account-model")
        );
        assert!(!store.ai_endpoint(false).unwrap().0.confirmed);
    }

    #[tokio::test]
    async fn discovery_sends_expected_paths_and_authentication() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        for (protocol, expected_path, expected_header, body) in [
            (
                Protocol::OpenAi,
                "/v1/models",
                "authorization: bearer test-key",
                r#"{"data":[{"id":"m"}]}"#,
            ),
            (
                Protocol::Anthropic,
                "/v1/models?limit=1000",
                "x-api-key: test-key",
                r#"{"data":[{"id":"m"}]}"#,
            ),
            (
                Protocol::Gemini,
                "/v1/models?pageSize=1000",
                "x-goog-api-key: test-key",
                r#"{"models":[{"name":"models/m","supportedGenerationMethods":["generateContent"]}]}"#,
            ),
        ] {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let address = listener.local_addr().unwrap();
            let server = tokio::spawn(async move {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buffer = vec![0u8; 8192];
                let n = socket.read(&mut buffer).await.unwrap();
                let request = String::from_utf8_lossy(&buffer[..n]).to_ascii_lowercase();
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                socket.write_all(response.as_bytes()).await.unwrap();
                request
            });
            let client = reqwest::Client::builder().no_proxy().build().unwrap();
            let models = discover_with_client(
                &client,
                protocol,
                &format!("http://{address}/v1/"),
                "test-key",
            )
            .await
            .unwrap();
            assert_eq!(models[0].id, "m");
            let request = server.await.unwrap();
            assert!(
                request.starts_with(&format!("get {} ", expected_path.to_ascii_lowercase())),
                "{request}"
            );
            assert!(request.contains(expected_header), "{request}");
        }
    }

    #[test]
    fn parses_three_protocols_and_filters_bad_entries() {
        let openai = parse_discovery(
            Protocol::OpenAi,
            br#"{"data":[{"id":"model-a"},{"id":"bad model"}]}"#,
        )
        .unwrap();
        assert_eq!(openai.len(), 1);
        let anthropic = parse_discovery(
            Protocol::Anthropic,
            br#"{"data":[{"id":"model-b","display_name":"Model B"}]}"#,
        )
        .unwrap();
        assert_eq!(anthropic[0].label, "Model B");
        let gemini = parse_discovery(Protocol::Gemini, br#"{"models":[{"name":"models/model-c","displayName":"C","supportedGenerationMethods":["generateContent"]},{"name":"models/embed","supportedGenerationMethods":["embedContent"]}]}"#).unwrap();
        assert_eq!(gemini.len(), 1);
        assert_eq!(gemini[0].id, "model-c");
        assert!(parse_discovery(Protocol::OpenAi, b"{}").is_none());
    }
}
