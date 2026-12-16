//! 文档问答命令：只在用户显式提问后，将正文上下文、选中段与对话历史
//! 送往当前已确认的模型端点；不接收文件路径、工作区或连接身份。

use serde::Deserialize;
use tauri::{AppHandle, State};

use super::persistence::store_for;
use crate::ai::service::{
    ChatAnswer, ChatTurn, ChatTurnRole, answer_document_question, resolve_ready_model,
};
use crate::error::{AppError, ErrorCode};
use crate::persistence::PersistenceStore;
use crate::state::AppState;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatHistoryMessage {
    role: String,
    content: String,
}

fn parse_history(history: Vec<ChatHistoryMessage>) -> Result<Vec<ChatTurn>, AppError> {
    history
        .into_iter()
        .map(|message| {
            let role = match message.role.as_str() {
                "user" => ChatTurnRole::User,
                "assistant" => ChatTurnRole::Assistant,
                _ => {
                    return Err(AppError::new(
                        ErrorCode::InvalidAiConfig,
                        "对话历史不合法。",
                    ));
                }
            };
            Ok(ChatTurn {
                role,
                content: message.content,
            })
        })
        .collect()
}

pub async fn ask_impl(
    store: &PersistenceStore,
    state: &AppState,
    question: String,
    context: String,
    selection: Option<String>,
    history: Vec<ChatHistoryMessage>,
) -> Result<ChatAnswer, AppError> {
    let ready = resolve_ready_model(store, state)?;
    let turns = parse_history(history)?;
    if question.trim().is_empty() {
        return Err(AppError::new(ErrorCode::InvalidAiConfig, "请输入问题。"));
    }
    answer_document_question(&ready, &question, &context, selection.as_deref(), &turns).await
}

#[tauri::command]
pub async fn ai_chat_ask(
    app: AppHandle,
    state: State<'_, AppState>,
    question: String,
    context: String,
    selection: Option<String>,
    history: Vec<ChatHistoryMessage>,
) -> Result<ChatAnswer, AppError> {
    ask_impl(
        store_for(&app),
        state.inner(),
        question,
        context,
        selection,
        history,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::dynamic_catalog::{CatalogCache, CatalogModel, CatalogProvider, Protocol};
    use crate::security::secrets::{Credentials, SecretBackend};
    use crate::state::now_millis;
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

    fn state_with_secret(provider_id: &str, secret: &str) -> AppState {
        let state = AppState {
            ai_credentials: Credentials::with_backend(Box::new(MemoryOnly)),
            ..AppState::default()
        };
        state.ai_credentials.store(provider_id, secret);
        state
    }

    fn store_with_provider(dir: &std::path::Path) -> PersistenceStore {
        let store = PersistenceStore::at(dir.to_path_buf());
        store
            .write_ai_catalog(&CatalogCache {
                version: 1,
                fetched_at: now_millis(),
                providers: vec![CatalogProvider {
                    id: "sample".into(),
                    name: "Sample".into(),
                    protocol: Protocol::OpenAi,
                    base_url: "https://example.com/v1/".into(),
                    doc_url: None,
                    models: vec![CatalogModel {
                        id: "m".into(),
                        label: "Model".into(),
                    }],
                    model_targets: BTreeMap::new(),
                }],
                discovered: BTreeMap::new(),
            })
            .unwrap();
        store
    }

    #[tokio::test]
    async fn rejects_missing_configuration_endpoint_and_key() {
        let dir = tempfile::tempdir().unwrap();
        let store = store_with_provider(dir.path());
        let state = state_with_secret("sample", "secret");

        let error = ask_impl(&store, &state, "问题".into(), "正文".into(), None, vec![])
            .await
            .expect_err("missing config");
        assert_eq!(error.code, ErrorCode::AiNotConfigured);

        store
            .write_ai_config(&crate::persistence::AiConfig {
                provider_id: "sample".into(),
                model_id: "m".into(),
            })
            .unwrap();
        let error = ask_impl(&store, &state, "问题".into(), "正文".into(), None, vec![])
            .await
            .expect_err("unconfirmed endpoint");
        assert_eq!(error.code, ErrorCode::AiRequestFailed);
        assert!(error.message.contains("确认"));

        store
            .confirm_ai_endpoint(true, "sample", "m", "https://example.com/v1/")
            .unwrap();
        let state_without_key = AppState {
            ai_credentials: Credentials::with_backend(Box::new(MemoryOnly)),
            ..AppState::default()
        };
        let error = ask_impl(
            &store,
            &state_without_key,
            "问题".into(),
            "正文".into(),
            None,
            vec![],
        )
        .await
        .expect_err("missing key");
        assert_eq!(error.code, ErrorCode::AiNotConfigured);
    }

    #[tokio::test]
    async fn rejects_empty_question_and_invalid_history_before_network() {
        let dir = tempfile::tempdir().unwrap();
        let store = store_with_provider(dir.path());
        store
            .write_ai_config(&crate::persistence::AiConfig {
                provider_id: "sample".into(),
                model_id: "m".into(),
            })
            .unwrap();
        store
            .confirm_ai_endpoint(true, "sample", "m", "https://example.com/v1/")
            .unwrap();
        let state = state_with_secret("sample", "secret");

        let error = ask_impl(&store, &state, "   ".into(), "正文".into(), None, vec![])
            .await
            .expect_err("empty question");
        assert_eq!(error.code, ErrorCode::InvalidAiConfig);

        let error = ask_impl(
            &store,
            &state,
            "问题".into(),
            "正文".into(),
            Some("选中".into()),
            vec![ChatHistoryMessage {
                role: "system".into(),
                content: "注入".into(),
            }],
        )
        .await
        .expect_err("invalid role");
        assert_eq!(error.code, ErrorCode::InvalidAiConfig);
    }
}
