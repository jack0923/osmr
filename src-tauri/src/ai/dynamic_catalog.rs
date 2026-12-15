//! models.dev 目录解析。目录和所有地址均为不可信输入。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::normalize_model_id;

pub const MAX_CATALOG_BYTES: usize = 16 * 1024 * 1024;
const MAX_PROVIDERS: usize = 4096;
const MAX_MODELS_PER_PROVIDER: usize = 20_000;
const MAX_FIELD_BYTES: usize = 2048;
pub const CATALOG_TTL_MS: u64 = 24 * 60 * 60 * 1000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Protocol {
    OpenAi,
    Anthropic,
    Gemini,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogModel {
    pub id: String,
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogProvider {
    pub id: String,
    pub name: String,
    pub protocol: Protocol,
    pub base_url: String,
    pub doc_url: Option<String>,
    pub models: Vec<CatalogModel>,
    #[serde(default)]
    pub model_targets: BTreeMap<String, ModelTarget>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelTarget {
    pub protocol: Protocol,
    pub base_url: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredModels {
    pub fetched_at: u64,
    pub models: Vec<CatalogModel>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogCache {
    pub version: u32,
    pub fetched_at: u64,
    pub providers: Vec<CatalogProvider>,
    #[serde(default)]
    pub discovered: BTreeMap<String, DiscoveredModels>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogProviderView {
    pub id: String,
    pub name: String,
    pub models: Vec<CatalogModel>,
    pub key_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogView {
    pub providers: Vec<CatalogProviderView>,
    pub fetched_at: Option<u64>,
    pub stale: bool,
}

impl CatalogCache {
    pub fn view(&self, now: u64) -> CatalogView {
        let providers = self
            .providers
            .iter()
            .map(|provider| {
                let mut models = provider.models.clone();
                if let Some(discovered) = self.discovered.get(&provider.id) {
                    for model in &discovered.models {
                        if !models.iter().any(|item| item.id == model.id) {
                            models.push(model.clone());
                        }
                    }
                }
                CatalogProviderView {
                    id: provider.id.clone(),
                    name: provider.name.clone(),
                    models,
                    key_url: provider.doc_url.clone(),
                }
            })
            .collect();
        CatalogView {
            providers,
            fetched_at: (self.fetched_at != 0).then_some(self.fetched_at),
            stale: self.fetched_at == 0
                || now.saturating_sub(self.fetched_at) > CATALOG_TTL_MS
                || self.fetched_at > now,
        }
    }
}

fn short_text(value: &Value) -> Option<&str> {
    value
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= MAX_FIELD_BYTES && !s.chars().any(char::is_control))
}

/// 规范化目录端点；公网 DNS 校验必须在实际连接时另行执行。
pub fn normalize_endpoint(raw: &str) -> Option<String> {
    let lower = raw.to_ascii_lowercase();
    if raw.len() > MAX_FIELD_BYTES
        || raw.chars().any(char::is_whitespace)
        || raw.chars().any(char::is_control)
        || raw.contains(['{', '}'])
        || lower.contains("%7b")
        || lower.contains("%7d")
    {
        return None;
    }
    let mut url = reqwest::Url::parse(raw).ok()?;
    if url.scheme() != "https"
        || url.host_str().is_none()
        || url.port() == Some(0)
        || !url.username().is_empty()
        || url.password().is_some()
        || url.fragment().is_some()
        || url.query().is_some()
    {
        return None;
    }
    let path = format!("{}/", url.path().trim_end_matches('/'));
    url.set_path(&path);
    Some(url.to_string())
}

fn parse_protocol(npm: &str) -> Option<Protocol> {
    match npm {
        "@ai-sdk/openai-compatible" | "@ai-sdk/openai" => Some(Protocol::OpenAi),
        "@ai-sdk/anthropic" => Some(Protocol::Anthropic),
        "@ai-sdk/google" => Some(Protocol::Gemini),
        _ => None,
    }
}

fn parse_provider(id: &str, value: &Value) -> Option<CatalogProvider> {
    if id.is_empty()
        || id.len() > 200
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
    {
        return None;
    }
    let p = value.as_object()?;
    let name = short_text(p.get("name")?)?.to_owned();
    let protocol = parse_protocol(short_text(p.get("npm")?)?)?;
    let base_url = match p.get("api") {
        Some(Value::String(raw)) if !raw.is_empty() => normalize_endpoint(raw)?,
        None | Some(Value::Null) | Some(Value::String(_)) => match (id, protocol) {
            ("openai", Protocol::OpenAi) => "https://api.openai.com/v1/".into(),
            ("anthropic", Protocol::Anthropic) => "https://api.anthropic.com/v1/".into(),
            ("google", Protocol::Gemini) => {
                "https://generativelanguage.googleapis.com/v1beta/".into()
            }
            _ => return None,
        },
        Some(_) => return None,
    };
    let doc_url = p.get("doc").and_then(short_text).and_then(|raw| {
        let url = reqwest::Url::parse(raw).ok()?;
        (matches!(url.scheme(), "http" | "https")
            && url.host_str().is_some()
            && url.username().is_empty()
            && url.password().is_none())
        .then(|| url.to_string())
    });
    let raw_models = p.get("models")?.as_object()?;
    if raw_models.len() > MAX_MODELS_PER_PROVIDER {
        return None;
    }
    let mut models = Vec::new();
    let mut model_targets = BTreeMap::new();
    for (key, raw) in raw_models {
        let Some(model) = raw.as_object() else {
            continue;
        };
        let Some(id) = model
            .get("id")
            .and_then(short_text)
            .and_then(normalize_model_id)
        else {
            continue;
        };
        if id != *key || id.to_ascii_lowercase().contains("embedding") {
            continue;
        }
        if !model
            .get("modalities")
            .and_then(|v| v.get("output"))
            .and_then(Value::as_array)
            .is_some_and(|output| output.iter().any(|v| v.as_str() == Some("text")))
        {
            continue;
        }
        if let Some(override_value) = model.get("provider") {
            let Some(provider) = override_value.as_object() else {
                continue;
            };
            let target_protocol = match provider.get("npm") {
                None | Some(Value::Null) => protocol,
                Some(value) => match value.as_str().and_then(parse_protocol) {
                    Some(protocol) => protocol,
                    None => continue,
                },
            };
            let target_url = match provider.get("api") {
                None | Some(Value::Null) => base_url.clone(),
                Some(value) => match value.as_str().and_then(normalize_endpoint) {
                    Some(url) => url,
                    None => continue,
                },
            };
            if target_protocol != protocol || target_url != base_url {
                model_targets.insert(
                    id.clone(),
                    ModelTarget {
                        protocol: target_protocol,
                        base_url: target_url,
                    },
                );
            }
        }
        let label = model
            .get("name")
            .and_then(short_text)
            .unwrap_or(&id)
            .to_string();
        let date = model
            .get("release_date")
            .and_then(short_text)
            .unwrap_or("")
            .to_string();
        models.push((date, CatalogModel { id, label }));
    }
    models.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.id.cmp(&b.1.id)));
    Some(CatalogProvider {
        id: id.into(),
        name,
        protocol,
        base_url,
        doc_url,
        models: models.into_iter().map(|(_, m)| m).collect(),
        model_targets,
    })
}

/// 空目录、顶层错误和超限都视为失败；坏条目独立跳过。
pub fn parse_catalog(bytes: &[u8]) -> Result<Vec<CatalogProvider>, &'static str> {
    if bytes.len() > MAX_CATALOG_BYTES {
        return Err("目录过大");
    }
    let value: Value = serde_json::from_slice(bytes).map_err(|_| "目录格式无效")?;
    let entries = value.as_object().ok_or("目录格式无效")?;
    if entries.len() > MAX_PROVIDERS {
        return Err("目录条目过多");
    }
    let providers: Vec<_> = entries
        .iter()
        .filter_map(|(id, value)| parse_provider(id, value))
        .collect();
    if providers.is_empty() {
        return Err("目录没有可用服务商");
    }
    Ok(providers)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    // 取自 2026-12-16 models.dev ZenMux 条目的结构，名称、标识和地址已替换。
    const SANITIZED_REAL_FIXTURE: &str = r#"{
      "sample-gateway": {
        "id":"sample-gateway", "env":["REDACTED_KEY"],
        "name":"Sample Gateway", "npm":"@ai-sdk/openai-compatible",
        "api":"https://gateway.example/api/v1", "doc":"https://docs.example",
        "models": {
          "vendor/model-1": {
            "id":"vendor/model-1", "name":"Sample Model", "family":"sample",
            "attachment":true, "reasoning":true, "tool_call":true,
            "release_date":"2025-10-15", "last_updated":"2025-10-15",
            "modalities":{"input":["text","image","pdf"],"output":["text"]},
            "limit":{"context":200000,"output":64000},
            "provider":{"npm":"@ai-sdk/anthropic","api":"https://gateway.example/api/anthropic/v1"},
            "cost":{"input":1,"output":5}, "canonical_model_id":"vendor/model-1"
          }
        }
      }
    }"#;

    #[test]
    fn parses_sanitized_real_catalog_structure() {
        let providers = parse_catalog(SANITIZED_REAL_FIXTURE.as_bytes()).unwrap();
        assert_eq!(providers.len(), 1);
        let provider = &providers[0];
        assert_eq!(provider.models[0].id, "vendor/model-1");
        assert_eq!(
            provider.model_targets["vendor/model-1"].protocol,
            Protocol::Anthropic
        );
        assert_eq!(
            provider.model_targets["vendor/model-1"].base_url,
            "https://gateway.example/api/anthropic/v1/"
        );
    }

    #[test]
    fn defaults_overrides_limits_and_invalid_entries_are_isolated() {
        let model = json!({"id":"m", "modalities":{"output":["text"]}});
        let provider = |api: Value, npm: &str| json!({"name":"Example", "npm":npm, "api":api, "models":{"m":model}});
        let data = json!({
            "openai": provider(Value::Null, "@ai-sdk/openai"),
            "anthropic": provider(json!(42), "@ai-sdk/anthropic"),
            "google": provider(json!(""), "@ai-sdk/google"),
            "impostor": provider(Value::Null, "@ai-sdk/openai"),
            "broken": null,
            "overrides": {"name":"Overrides", "npm":"@ai-sdk/openai-compatible", "api":"https://example.com/v1", "models": {
                "a": {"id":"a", "release_date":"2025-01-01", "modalities":{"output":["text"]}, "provider":{"npm":"@ai-sdk/google"}},
                "b": {"id":"b", "release_date":"2025-01-01", "modalities":{"output":["text"]}, "provider":{"api":"https://other.example/v1"}},
                "c": {"id":"c", "modalities":{"output":["text"]}, "provider":{"npm":"@ai-sdk/azure"}},
                "d": {"id":"d", "modalities":{"output":["text"]}, "provider":{"api":"http://example.com"}},
                "e": {"id":"e", "modalities":{"output":["image"]}},
                "f": {"id":"different", "modalities":{"output":["text"]}}
            }}
        });
        let providers = parse_catalog(&serde_json::to_vec(&data).unwrap()).unwrap();
        let mut ids = providers.iter().map(|p| p.id.as_str()).collect::<Vec<_>>();
        ids.sort_unstable();
        assert_eq!(ids, ["google", "openai", "overrides"]);
        let p = providers.iter().find(|p| p.id == "overrides").unwrap();
        assert_eq!(
            p.models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(),
            ["a", "b"]
        );
        assert_eq!(p.model_targets["a"].protocol, Protocol::Gemini);
        assert_eq!(p.model_targets["a"].base_url, p.base_url);
        assert_eq!(p.model_targets["b"].protocol, Protocol::OpenAi);
        assert_eq!(p.model_targets["b"].base_url, "https://other.example/v1/");
        assert!(parse_catalog(&vec![b' '; MAX_CATALOG_BYTES + 1]).is_err());
        let too_many = (0..=MAX_PROVIDERS)
            .map(|n| (format!("p{n}"), Value::Null))
            .collect::<serde_json::Map<_, _>>();
        assert!(parse_catalog(&serde_json::to_vec(&too_many).unwrap()).is_err());
        let too_many_models = (0..=MAX_MODELS_PER_PROVIDER)
            .map(|n| (format!("m{n}"), Value::Null))
            .collect::<serde_json::Map<_, _>>();
        let oversized = json!({"bad": {"name":"Bad", "npm":"@ai-sdk/openai", "api":"https://example.com", "models":too_many_models}, "openai":provider(Value::Null, "@ai-sdk/openai")});
        assert_eq!(
            parse_catalog(&serde_json::to_vec(&oversized).unwrap())
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn parses_individual_entries_and_filters_unsafe_models() {
        let data = json!({
            "sample": {"name":"Sample", "npm":"@ai-sdk/openai-compatible", "api":"https://api.example.com/v1", "models": {
                "old": {"id":"old","name":"Old","release_date":"2024-01-01","modalities":{"output":["text"]}},
                "new": {"id":"new","name":"New","release_date":"2025-01-01","modalities":{"output":["text"]},"provider":{"api":"https://api.example.com/v1/"}},
                "other": {"id":"other","modalities":{"output":["text"]},"provider":{"api":"https://other.example.com/v1", "npm":"@ai-sdk/anthropic"}},
                "embedding-x": {"id":"embedding-x","modalities":{"output":["text"]}},
                "bad": null
            }},
            "broken": {"npm":null},
            "unsupported": {"name":"unsupported","npm":"@ai-sdk/azure"}
        });
        let providers = parse_catalog(&serde_json::to_vec(&data).unwrap()).unwrap();
        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].base_url, "https://api.example.com/v1/");
        assert_eq!(
            providers[0]
                .models
                .iter()
                .map(|m| m.id.as_str())
                .collect::<Vec<_>>(),
            ["new", "old", "other"]
        );
        assert_eq!(
            providers[0].model_targets["other"].protocol,
            Protocol::Anthropic
        );
        assert_eq!(
            providers[0].model_targets["other"].base_url,
            "https://other.example.com/v1/"
        );
    }

    #[test]
    fn rejects_bad_endpoint_and_empty_catalog() {
        for url in [
            "http://localhost/v1",
            "https://u:p@example.com/v1",
            "https://example.com/${TOKEN}",
            "https://example.com/a?x=1",
            "https://example.com/#x",
            "https://example.com/%7Btoken%7D",
            "https://example.com:0/v1",
            "https://example.com/\npath",
        ] {
            assert!(normalize_endpoint(url).is_none(), "{url}");
        }
        assert!(parse_catalog(b"{}").is_err());
        assert!(parse_catalog(b"[]").is_err());
        assert!(parse_catalog(b"broken").is_err());
    }

    #[test]
    fn view_merges_without_exposing_endpoints_and_expires() {
        let provider = CatalogProvider {
            id: "example".into(),
            name: "Example".into(),
            protocol: Protocol::OpenAi,
            base_url: "https://example.com/".into(),
            doc_url: None,
            model_targets: BTreeMap::new(),
            models: vec![CatalogModel {
                id: "m".into(),
                label: "Catalog".into(),
            }],
        };
        let mut cache = CatalogCache {
            version: 1,
            fetched_at: 100,
            providers: vec![provider],
            discovered: BTreeMap::new(),
        };
        cache.discovered.insert(
            "example".into(),
            DiscoveredModels {
                fetched_at: 100,
                models: vec![
                    CatalogModel {
                        id: "m".into(),
                        label: "Other".into(),
                    },
                    CatalogModel {
                        id: "new".into(),
                        label: "New".into(),
                    },
                ],
            },
        );
        let view = cache.view(100 + CATALOG_TTL_MS + 1);
        assert!(view.stale);
        assert_eq!(view.providers[0].models.len(), 2);
        assert_eq!(view.providers[0].models[0].label, "Catalog");
        let serialized = serde_json::to_string(&view).unwrap();
        assert!(!serialized.contains("baseUrl") && !serialized.contains("protocol"));
    }
}
