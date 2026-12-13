//! 翻译命令:缓存查询与后端翻译(security-permissions)。
//!
//! 前端只提交待翻译文本段;工作区身份键由后端从当前工作区派生,
//! 缓存位置不暴露给前端。翻译成功后可用/保留结果顺手写入缓存,
//! 缓存写入失败不影响本次译文返回。

use crate::commands::persistence::store_for;
use crate::error::{AppError, ErrorCode};
use crate::persistence::{PersistenceStore, TranslationCacheEntry, TranslationCacheKind};
use crate::state::{AppState, now_millis};
use crate::translation::build_cache_key;
use crate::translation::service::{
    ChatTransport, HttpTransport, TranslatedItem, TranslationItemKind, translate_texts,
};
use serde::Serialize;
use tauri::{AppHandle, State};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedTranslation {
    pub kind: TranslationCacheKind,
    pub text: Option<String>,
}

/// 当前工作区身份键;未打开工作区时拒绝(与数据命令同一口径)。
pub fn workspace_key(state: &AppState) -> Result<String, AppError> {
    state
        .current_workspace_key()
        .ok_or_else(|| AppError::new(ErrorCode::NoWorkspace, "尚未打开工作区"))
}

pub fn lookup_impl(
    store: &PersistenceStore,
    key: &str,
    texts: &[String],
) -> Result<Vec<Option<CachedTranslation>>, AppError> {
    let hashes: Vec<String> = texts.iter().map(|text| build_cache_key(text)).collect();
    let entries = store.translation_cache_get_many(key, &hashes)?;
    Ok(entries
        .into_iter()
        .map(|entry| {
            entry.map(|entry| CachedTranslation {
                kind: entry.kind,
                text: entry.text,
            })
        })
        .collect())
}

pub async fn translate_impl<T: ChatTransport + Sync>(
    store: &PersistenceStore,
    key: &str,
    transport: &T,
    texts: &[String],
) -> Result<Vec<TranslatedItem>, AppError> {
    if texts.is_empty() {
        return Ok(Vec::new());
    }
    let items = translate_texts(transport, texts).await?;
    let now = now_millis();
    let mut entries = Vec::new();
    for (index, item) in items.iter().enumerate() {
        let Some(source) = texts.get(index) else {
            continue;
        };
        let hash = build_cache_key(source);
        match item.kind {
            TranslationItemKind::Ok => {
                if let Some(text) = &item.text {
                    entries.push((
                        hash,
                        TranslationCacheEntry {
                            kind: TranslationCacheKind::Translated,
                            text: Some(text.clone()),
                            updated_at: now,
                        },
                    ));
                }
            }
            TranslationItemKind::Preserved => entries.push((
                hash,
                TranslationCacheEntry {
                    kind: TranslationCacheKind::Preserved,
                    text: None,
                    updated_at: now,
                },
            )),
            TranslationItemKind::Failed => {}
        }
    }
    if !entries.is_empty() {
        // 缓存是尽力而为:写入失败静默,不影响本次译文。
        let _ = store.translation_cache_put_many(key, entries);
    }
    Ok(items)
}

#[tauri::command]
pub fn translation_lookup(
    app: AppHandle,
    state: State<'_, AppState>,
    texts: Vec<String>,
) -> Result<Vec<Option<CachedTranslation>>, AppError> {
    let key = workspace_key(state.inner())?;
    lookup_impl(store_for(&app), &key, &texts)
}

#[tauri::command]
pub async fn translation_translate(
    app: AppHandle,
    state: State<'_, AppState>,
    texts: Vec<String>,
) -> Result<Vec<TranslatedItem>, AppError> {
    let key = workspace_key(state.inner())?;
    let store = store_for(&app);
    let transport = HttpTransport::new()?;
    translate_impl(store, &key, &transport, &texts).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::{WorkspaceRoot, WorkspaceStatus};
    use crate::translation::service::{ChatResponse, TranslationItemKind};
    use serde_json::json;
    use std::future::Future;
    use std::path::PathBuf;

    struct StubTransport {
        body: String,
    }

    impl StubTransport {
        fn ok(translations: &[&str]) -> Self {
            let content = serde_json::to_string(translations).expect("content");
            Self {
                body: json!({ "choices": [{ "message": { "content": content } }] }).to_string(),
            }
        }
    }

    impl ChatTransport for StubTransport {
        fn send(
            &self,
            _texts: Vec<String>,
        ) -> impl Future<Output = Result<ChatResponse, String>> + Send {
            std::future::ready(Ok(ChatResponse {
                status: 200,
                content_type: Some("application/json".into()),
                retry_after: None,
                body: self.body.clone(),
            }))
        }
    }

    fn temp_store() -> (tempfile::TempDir, PersistenceStore) {
        let dir = tempfile::tempdir().expect("temp dir");
        let store = PersistenceStore::at(dir.path().to_path_buf());
        (dir, store)
    }

    fn opened_state() -> AppState {
        let state = AppState::default();
        *state.workspace.write().expect("workspace lock") = Some(WorkspaceRoot::Local {
            root_path: PathBuf::from("/tmp/osmr-translation-test"),
            display_path: "/tmp/osmr-translation-test".into(),
            opened_at: 1,
            status: WorkspaceStatus::Ready,
            single_file: None,
        });
        state
    }

    #[test]
    fn workspace_key_requires_an_open_workspace() {
        let state = AppState::default();
        let error = workspace_key(&state).expect_err("no workspace");
        assert_eq!(error.code, ErrorCode::NoWorkspace);
        assert!(workspace_key(&opened_state()).is_ok());
    }

    #[test]
    fn lookup_returns_none_for_missing_and_entries_for_known_text() {
        let (_, store) = temp_store();
        assert_eq!(
            lookup_impl(&store, "k1", &["Hello".into()]).unwrap(),
            vec![None]
        );

        let hash = build_cache_key("Hello");
        store
            .translation_cache_put_many(
                "k1",
                vec![(
                    hash,
                    TranslationCacheEntry {
                        kind: TranslationCacheKind::Translated,
                        text: Some("你好".into()),
                        updated_at: 1,
                    },
                )],
            )
            .unwrap();
        let hits = lookup_impl(&store, "k1", &["Hello".into()]).unwrap();
        let hit = hits[0].as_ref().expect("hit");
        assert_eq!(hit.kind, TranslationCacheKind::Translated);
        assert_eq!(hit.text.as_deref(), Some("你好"));
    }

    #[tokio::test]
    async fn translate_writes_cache_and_returns_per_item_kinds() {
        let (_, store) = temp_store();
        let transport = StubTransport::ok(&["你好"]);
        let items = translate_impl(&store, "k1", &transport, &["Hello".into()])
            .await
            .expect("translation");
        assert_eq!(items[0].kind, TranslationItemKind::Ok);
        assert_eq!(items[0].text.as_deref(), Some("你好"));

        let hits = lookup_impl(&store, "k1", &["Hello".into()]).unwrap();
        assert_eq!(
            hits[0].as_ref().expect("cached").text.as_deref(),
            Some("你好")
        );
    }

    #[tokio::test]
    async fn preserved_items_are_cached_without_text() {
        let (_, store) = temp_store();
        let transport = StubTransport::ok(&["OpenSpec"]);
        let items = translate_impl(&store, "k1", &transport, &["OpenSpec".into()])
            .await
            .expect("translation");
        assert_eq!(items[0].kind, TranslationItemKind::Preserved);

        let hits = lookup_impl(&store, "k1", &["OpenSpec".into()]).unwrap();
        let hit = hits[0].as_ref().expect("cached preserved");
        assert_eq!(hit.kind, TranslationCacheKind::Preserved);
        assert_eq!(hit.text, None);
    }
}
