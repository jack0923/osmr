//! 动态模型目录命令；所有携密网络调用由后端确认和限制。
use super::persistence::store_for;
use crate::ai::dynamic_catalog::{CatalogCache, CatalogView};
use crate::ai::{normalize_api_key, normalize_model_id};
use crate::error::{AppError, ErrorCode};
use crate::persistence::{AiConfig, AiEndpointView, PersistenceStore};
use crate::security::secrets::CredentialPersistence;
use crate::state::{AppState, now_millis};
use serde::Serialize;
use tauri::{AppHandle, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiConfigView {
    provider_id: Option<String>,
    model_id: Option<String>,
    configured_providers: Vec<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiKeySaveResult {
    persistence: CredentialPersistence,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AiTestResult {
    latency_ms: u64,
}

fn invalid(message: &str) -> AppError {
    AppError::new(ErrorCode::InvalidAiConfig, message)
}
fn has_provider(store: &PersistenceStore, id: &str) -> bool {
    store
        .read_ai_catalog()
        .is_some_and(|cache| cache.providers.iter().any(|p| p.id == id))
}

#[tauri::command]
pub fn ai_catalog(app: AppHandle) -> CatalogView {
    catalog_impl(store_for(&app))
}

fn catalog_impl(store: &PersistenceStore) -> CatalogView {
    store
        .read_ai_catalog()
        .unwrap_or_default()
        .view(now_millis())
}

#[tauri::command]
pub async fn ai_catalog_refresh(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<CatalogView, AppError> {
    crate::ai::refresh::refresh_catalog(store_for(&app), &state).await
}

#[tauri::command]
pub fn ai_config_get(app: AppHandle, state: State<'_, AppState>) -> AiConfigView {
    config_get_impl(store_for(&app), &state)
}

fn config_get_impl(store: &PersistenceStore, state: &AppState) -> AiConfigView {
    let cache: CatalogCache = store.read_ai_catalog().unwrap_or_default();
    let config = store
        .read_ai_config()
        .filter(|c| cache.providers.iter().any(|p| p.id == c.provider_id));
    let configured_providers = cache
        .providers
        .iter()
        .filter(|p| state.ai_credentials.load(&p.id).is_some())
        .map(|p| p.id.clone())
        .collect();
    AiConfigView {
        provider_id: config.as_ref().map(|c| c.provider_id.clone()),
        model_id: config.map(|c| c.model_id),
        configured_providers,
    }
}

#[tauri::command]
pub fn ai_config_set(
    app: AppHandle,
    provider_id: String,
    model_id: String,
) -> Result<(), AppError> {
    config_set_impl(store_for(&app), provider_id, model_id)
}

fn config_set_impl(
    store: &PersistenceStore,
    provider_id: String,
    model_id: String,
) -> Result<(), AppError> {
    if !has_provider(store, &provider_id) {
        return Err(invalid("未知的服务商，请重新选择。"));
    }
    let model_id =
        normalize_model_id(&model_id).ok_or_else(|| invalid("模型标识不合法，请重新选择。"))?;
    store.write_ai_config(&AiConfig {
        provider_id,
        model_id,
    })
}

#[tauri::command]
pub fn ai_key_set(
    app: AppHandle,
    state: State<'_, AppState>,
    provider_id: String,
    secret: String,
) -> Result<AiKeySaveResult, AppError> {
    key_set_impl(store_for(&app), &state, provider_id, secret)
}

fn key_set_impl(
    store: &PersistenceStore,
    state: &AppState,
    provider_id: String,
    secret: String,
) -> Result<AiKeySaveResult, AppError> {
    if !has_provider(store, &provider_id) {
        return Err(invalid("未知的服务商，请重新选择。"));
    }
    let secret =
        normalize_api_key(&secret).ok_or_else(|| invalid("密钥格式不合法，请检查后重试。"))?;
    Ok(AiKeySaveResult {
        persistence: state.ai_credentials.store(&provider_id, &secret),
    })
}

#[tauri::command]
pub fn ai_key_clear(state: State<'_, AppState>, provider_id: String) {
    state.ai_credentials.forget(&provider_id);
}

#[tauri::command]
pub fn ai_endpoint_get(app: AppHandle, for_model: bool) -> Result<AiEndpointView, AppError> {
    store_for(&app)
        .ai_endpoint(for_model)
        .map(|(view, _)| view)
        .ok_or_else(|| AppError::new(ErrorCode::AiNotConfigured, "尚未完成模型配置。"))
}

#[tauri::command]
pub fn ai_endpoint_confirm(
    app: AppHandle,
    for_model: bool,
    provider_id: String,
    model_id: String,
    endpoint: String,
) -> Result<(), AppError> {
    store_for(&app).confirm_ai_endpoint(for_model, &provider_id, &model_id, &endpoint)
}

#[tauri::command]
pub async fn ai_model_test(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AiTestResult, AppError> {
    model_test_impl(store_for(&app), &state).await
}

async fn model_test_impl(
    store: &PersistenceStore,
    state: &AppState,
) -> Result<AiTestResult, AppError> {
    let (target, protocol) = store
        .ai_endpoint(true)
        .ok_or_else(|| AppError::new(ErrorCode::AiNotConfigured, "尚未完成模型配置。"))?;
    if !target.confirmed {
        return Err(AppError::new(
            ErrorCode::AiRequestFailed,
            "请先确认服务地址。",
        ));
    }
    let key = state
        .ai_credentials
        .load(&target.provider_id)
        .ok_or_else(|| AppError::new(ErrorCode::AiNotConfigured, "尚未保存服务商密钥。"))?;
    let latency_ms = crate::ai::service::run_dynamic_model_test(
        protocol,
        &target.endpoint,
        &target.model_id,
        &key,
    )
    .await?;
    Ok(AiTestResult { latency_ms })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::dynamic_catalog::{CatalogModel, CatalogProvider, ModelTarget, Protocol};
    use crate::security::secrets::{Credentials, SecretBackend};
    use std::collections::BTreeMap;

    struct MemoryOnly;
    impl SecretBackend for MemoryOnly {
        fn set(&self, _: &str, _: &str) -> Result<(), String> {
            Err("unavailable".into())
        }
        fn get(&self, _: &str) -> Result<Option<String>, String> {
            Ok(None)
        }
        fn delete(&self, _: &str) -> Result<(), String> {
            Ok(())
        }
    }

    #[tokio::test]
    async fn commands_work_without_workspace_and_validate_against_cached_catalog() {
        let dir = tempfile::tempdir().unwrap();
        let store = PersistenceStore::at(dir.path().to_path_buf());
        let state = AppState {
            ai_credentials: Credentials::with_backend(Box::new(MemoryOnly)),
            ..AppState::default()
        };
        assert!(state.workspace.read().unwrap().is_none());
        assert!(catalog_impl(&store).stale);
        assert!(catalog_impl(&store).providers.is_empty());
        assert_eq!(
            config_set_impl(&store, "sample".into(), "m".into())
                .unwrap_err()
                .code,
            ErrorCode::InvalidAiConfig
        );
        assert_eq!(
            model_test_impl(&store, &state).await.err().unwrap().code,
            ErrorCode::AiNotConfigured
        );

        let provider = CatalogProvider {
            id: "sample".into(),
            name: "Sample".into(),
            protocol: Protocol::OpenAi,
            base_url: "https://example.com/v1/".into(),
            doc_url: None,
            models: vec![CatalogModel {
                id: "m".into(),
                label: "Model".into(),
            }],
            model_targets: BTreeMap::from([(
                "m".into(),
                ModelTarget {
                    protocol: Protocol::Anthropic,
                    base_url: "https://other.example/v1/".into(),
                },
            )]),
        };
        store
            .write_ai_catalog(&CatalogCache {
                version: 1,
                fetched_at: now_millis(),
                providers: vec![provider],
                discovered: BTreeMap::new(),
            })
            .unwrap();
        let view = catalog_impl(&store);
        assert_eq!(view.providers.len(), 1);
        assert!(!serde_json::to_string(&view).unwrap().contains("baseUrl"));
        config_set_impl(&store, "sample".into(), " m ".into()).unwrap();
        assert_eq!(
            config_get_impl(&store, &state).model_id.as_deref(),
            Some("m")
        );
        assert_eq!(
            config_set_impl(&store, "sample".into(), "bad model".into())
                .unwrap_err()
                .code,
            ErrorCode::InvalidAiConfig
        );
        assert_eq!(store.read_ai_config().unwrap().model_id, "m");
        assert_eq!(
            key_set_impl(&store, &state, "missing".into(), "secret".into())
                .err()
                .unwrap()
                .code,
            ErrorCode::InvalidAiConfig
        );
        assert_eq!(
            key_set_impl(&store, &state, "sample".into(), "  secret  ".into())
                .unwrap()
                .persistence,
            CredentialPersistence::SessionOnly
        );
        assert_eq!(
            state.ai_credentials.load("sample").as_deref(),
            Some("secret")
        );
        assert_eq!(
            config_get_impl(&store, &state).configured_providers,
            ["sample"]
        );
        let (target, protocol) = store.ai_endpoint(true).unwrap();
        assert_eq!(target.endpoint, "https://other.example/v1/");
        assert_eq!(protocol, Protocol::Anthropic);
        assert_eq!(
            model_test_impl(&store, &state).await.err().unwrap().code,
            ErrorCode::AiRequestFailed
        );
        state.ai_credentials.forget("sample");
        assert!(
            config_get_impl(&store, &state)
                .configured_providers
                .is_empty()
        );
        store
            .write_ai_catalog(&CatalogCache {
                version: 1,
                fetched_at: now_millis(),
                providers: vec![],
                discovered: BTreeMap::new(),
            })
            .unwrap();
        assert!(config_get_impl(&store, &state).provider_id.is_none());
        assert!(state.workspace.read().unwrap().is_none());
    }
}
