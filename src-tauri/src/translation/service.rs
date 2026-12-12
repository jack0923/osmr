//! 翻译请求执行:HTTP 传输、重试、解析降级与逐条结果。
//!
//! 传输层以 trait 抽象,单元测试用假实现覆盖重试与二分路径;
//! 真实实现只访问构建期固定的端点(security-permissions)。

use crate::error::{AppError, ErrorCode};
use crate::translation::protocol::{extract_content, parse_translations};
use crate::translation::{
    ENDPOINT, MAX_BATCH_CHARS, MAX_BATCH_ITEMS, REQUEST_TIMEOUT_SECS, USER_AGENT, build_payload,
    is_likely_preserved, is_usable_translation, normalize_text,
};
use serde::Serialize;
use serde_json::Value;
use std::future::Future;
use std::ops::Range;
use std::pin::Pin;
use std::sync::OnceLock;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum TranslationItemKind {
    Ok,
    Preserved,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslatedItem {
    pub kind: TranslationItemKind,
    pub text: Option<String>,
}

impl TranslatedItem {
    fn ok(text: String) -> Self {
        Self {
            kind: TranslationItemKind::Ok,
            text: Some(text),
        }
    }

    fn preserved() -> Self {
        Self {
            kind: TranslationItemKind::Preserved,
            text: None,
        }
    }

    fn failed() -> Self {
        Self {
            kind: TranslationItemKind::Failed,
            text: None,
        }
    }
}

/// 传输层返回的原始响应;状态与响应头由上层判定。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatResponse {
    pub status: u16,
    pub content_type: Option<String>,
    pub retry_after: Option<String>,
    pub body: String,
}

/// 可替换的传输层:发送一批文本,取回原始响应或网络错误描述。
pub trait ChatTransport {
    fn send(&self, texts: Vec<String>)
    -> impl Future<Output = Result<ChatResponse, String>> + Send;
}

type BoxFuture<'a, T> = Pin<Box<dyn Future<Output = T> + Send + 'a>>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct RetryPolicy {
    pub rate_limit_attempts: u8,
    pub gateway_attempts: u8,
    pub base_delay_ms: u64,
    pub max_delay_ms: u64,
}

impl Default for RetryPolicy {
    fn default() -> Self {
        Self {
            rate_limit_attempts: 2,
            gateway_attempts: 1,
            base_delay_ms: 350,
            max_delay_ms: 5000,
        }
    }
}

/// 真实 HTTP 传输:reqwest + 系统/内置 rustls(ring provider)。
pub struct HttpTransport {
    client: reqwest::Client,
}

/// 进程级共享客户端:复用连接池与 TLS 会话,避免每个命令重新握手。
fn shared_client() -> Result<reqwest::Client, AppError> {
    static CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();
    // reqwest 的 rustls-no-provider 不自带 provider;updater 也使用 ring,
    // 这里幂等安装,保证翻译先于更新检查时也能建立 TLS。
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    match CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(REQUEST_TIMEOUT_SECS))
            .user_agent(USER_AGENT)
            .build()
            .map_err(|error| format!("初始化翻译客户端失败：{error}"))
    }) {
        Ok(client) => Ok(client.clone()),
        Err(message) => Err(AppError::new(ErrorCode::TranslationFailed, message.clone())),
    }
}

impl HttpTransport {
    pub fn new() -> Result<Self, AppError> {
        Ok(Self {
            client: shared_client()?,
        })
    }
}

impl ChatTransport for HttpTransport {
    async fn send(&self, texts: Vec<String>) -> Result<ChatResponse, String> {
        let payload = build_payload(&texts);
        let response = self
            .client
            .post(ENDPOINT)
            .json(&payload)
            .send()
            .await
            .map_err(|error| format!("无法连接翻译服务：{error}"))?;
        let status = response.status().as_u16();
        let content_type = response
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let retry_after = response
            .headers()
            .get(reqwest::header::RETRY_AFTER)
            .and_then(|value| value.to_str().ok())
            .map(str::to_string);
        let body = response
            .text()
            .await
            .map_err(|error| format!("读取翻译响应失败：{error}"))?;
        Ok(ChatResponse {
            status,
            content_type,
            retry_after,
            body,
        })
    }
}

/// 把文本按 AI 通道限额切成请求批;单条超限时独占一批。
pub fn request_ranges(texts: &[String]) -> Vec<Range<usize>> {
    let mut ranges = Vec::new();
    let mut start = 0;
    let mut chars = 0;
    for (index, text) in texts.iter().enumerate() {
        let length = text.chars().count();
        let exceeds_items = index - start >= MAX_BATCH_ITEMS;
        let exceeds_chars = index > start && chars + length > MAX_BATCH_CHARS;
        if exceeds_items || exceeds_chars {
            ranges.push(start..index);
            start = index;
            chars = 0;
        }
        chars += length;
    }
    if start < texts.len() {
        ranges.push(start..texts.len());
    }
    ranges
}

/// 默认重试策略的翻译入口。
pub async fn translate_texts<T: ChatTransport + Sync>(
    transport: &T,
    texts: &[String],
) -> Result<Vec<TranslatedItem>, AppError> {
    translate_texts_with_policy(transport, texts, &RetryPolicy::default()).await
}

/// 单个命令内部的请求批并发度:小批量 + 有限并发能显著缩短首屏等待。
const REQUEST_BATCH_CONCURRENCY: usize = 4;

/// 按请求批并发翻译(每批内部按条/字符上限切分);任一批不可恢复错误即上抛。
pub async fn translate_texts_with_policy<T: ChatTransport + Sync>(
    transport: &T,
    texts: &[String],
    policy: &RetryPolicy,
) -> Result<Vec<TranslatedItem>, AppError> {
    let ranges = request_ranges(texts);
    let mut results = Vec::with_capacity(texts.len());
    for chunk in ranges.chunks(REQUEST_BATCH_CONCURRENCY) {
        let batches = futures::future::join_all(
            chunk
                .iter()
                .map(|range| translate_with_fallback(transport, &texts[range.clone()], policy)),
        )
        .await;
        for batch in batches {
            let mut items = batch?;
            results.append(&mut items);
        }
    }
    Ok(results)
}

fn translate_with_fallback<'a, T: ChatTransport + Sync>(
    transport: &'a T,
    texts: &'a [String],
    policy: &'a RetryPolicy,
) -> BoxFuture<'a, Result<Vec<TranslatedItem>, AppError>> {
    Box::pin(async move {
        if texts.is_empty() {
            return Ok(Vec::new());
        }
        let response = send_with_retries(transport, texts, policy).await?;
        let body: Value = match serde_json::from_str(&response.body) {
            Ok(body) => body,
            Err(_) => {
                return recover_or_fail(transport, texts, policy, "翻译接口返回内容不是合法 JSON")
                    .await;
            }
        };
        let content = match extract_content(&body) {
            Ok(content) => content,
            Err(error) => {
                return recover_or_fail(transport, texts, policy, &error.message).await;
            }
        };
        let translations = match parse_translations(&content, texts.len()) {
            Ok(translations) => translations,
            Err(error) => {
                return recover_or_fail(transport, texts, policy, &error.message).await;
            }
        };

        let mut items = Vec::with_capacity(texts.len());
        for (index, translated) in translations.iter().enumerate() {
            let source = &texts[index];
            if is_usable_translation(source, translated) {
                items.push(TranslatedItem::ok(translated.clone()));
                continue;
            }
            if normalize_text(translated) == normalize_text(source) && is_likely_preserved(source) {
                items.push(TranslatedItem::preserved());
                continue;
            }
            if texts.len() > 1 {
                // 可疑条目单条重试一次;重试失败只影响该条,不连坐同批兄弟。
                let single = vec![source.clone()];
                if let Ok(mut retried) = translate_with_fallback(transport, &single, policy).await {
                    match retried.pop() {
                        Some(item) if item.kind != TranslationItemKind::Failed => {
                            items.push(item);
                            continue;
                        }
                        _ => {}
                    }
                }
            }
            items.push(TranslatedItem::failed());
        }
        Ok(items)
    })
}

async fn recover_or_fail<T: ChatTransport + Sync>(
    transport: &T,
    texts: &[String],
    policy: &RetryPolicy,
    _message: &str,
) -> Result<Vec<TranslatedItem>, AppError> {
    if texts.len() <= 1 {
        return Ok(vec![TranslatedItem::failed()]);
    }
    let midpoint = texts.len().div_ceil(2);
    let mut left = translate_with_fallback(transport, &texts[..midpoint], policy).await?;
    let mut right = translate_with_fallback(transport, &texts[midpoint..], policy).await?;
    left.append(&mut right);
    Ok(left)
}

async fn send_with_retries<T: ChatTransport>(
    transport: &T,
    texts: &[String],
    policy: &RetryPolicy,
) -> Result<ChatResponse, AppError> {
    let mut rate_limit_left = policy.rate_limit_attempts;
    let mut gateway_left = policy.gateway_attempts;
    loop {
        let response = match transport.send(texts.to_vec()).await {
            Ok(response) => response,
            Err(message) => {
                if gateway_left > 0 && is_transient_network_error(&message) {
                    gateway_left -= 1;
                    sleep_ms(policy.base_delay_ms).await;
                    continue;
                }
                return Err(AppError::new(
                    ErrorCode::TranslationFailed,
                    format!("翻译失败：{message}"),
                ));
            }
        };

        let status = response.status;
        if status == 412 || looks_like_html(response.content_type.as_deref(), &response.body) {
            return Err(AppError::new(
                ErrorCode::TranslationBlocked,
                "翻译服务暂不可用（请求被上游拦截），请稍后重试。",
            ));
        }
        if status == 429 {
            if rate_limit_left > 0 {
                rate_limit_left -= 1;
                let delay = retry_after_ms(response.retry_after.as_deref(), policy)
                    .unwrap_or(policy.base_delay_ms);
                sleep_ms(delay).await;
                continue;
            }
            return Err(AppError::new(
                ErrorCode::TranslationFailed,
                "翻译请求过于频繁，请稍后重试。",
            ));
        }
        if matches!(status, 502..=504) {
            if gateway_left > 0 {
                gateway_left -= 1;
                sleep_ms(policy.base_delay_ms).await;
                continue;
            }
            return Err(AppError::new(
                ErrorCode::TranslationFailed,
                "翻译服务暂时不可用，请稍后重试。",
            ));
        }
        if !(200..300).contains(&status) {
            let excerpt: String = response.body.chars().take(160).collect();
            return Err(AppError::new(
                ErrorCode::TranslationFailed,
                format!("翻译服务返回异常状态 {status}：{excerpt}"),
            ));
        }
        return Ok(response);
    }
}

/// 连接重置类瞬时错误可重试一次;超时与其他失败直接上抛,避免重复等待。
fn is_transient_network_error(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    [
        "connection reset",
        "reset by peer",
        "connection closed",
        "broken pipe",
        "unexpected eof",
        "econnreset",
    ]
    .iter()
    .any(|needle| lower.contains(needle))
}

fn looks_like_html(content_type: Option<&str>, body: &str) -> bool {
    if content_type
        .map(|value| value.to_ascii_lowercase().contains("text/html"))
        .unwrap_or(false)
    {
        return true;
    }
    let trimmed = body.trim_start().to_ascii_lowercase();
    trimmed.starts_with("<!doctype html")
        || trimmed.starts_with("<html")
        || (trimmed.starts_with('<') && trimmed.contains("<body"))
}

fn retry_after_ms(raw: Option<&str>, policy: &RetryPolicy) -> Option<u64> {
    let seconds = raw?.trim().parse::<f64>().ok()?;
    let millis = (seconds * 1000.0).round() as u64;
    Some(millis.clamp(250, policy.max_delay_ms))
}

async fn sleep_ms(millis: u64) {
    if millis > 0 {
        tokio::time::sleep(Duration::from_millis(millis)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;
    use serde_json::json;
    use std::collections::VecDeque;
    use std::sync::Mutex;

    fn test_policy() -> RetryPolicy {
        RetryPolicy {
            rate_limit_attempts: 2,
            gateway_attempts: 1,
            base_delay_ms: 0,
            max_delay_ms: 5000,
        }
    }

    fn ok_response(translations: &[&str]) -> ChatResponse {
        let content = serde_json::to_string(translations).expect("content");
        ChatResponse {
            status: 200,
            content_type: Some("application/json".into()),
            retry_after: None,
            body: json!({ "choices": [{ "message": { "content": content } }] }).to_string(),
        }
    }

    fn status_response(status: u16, body: &str, content_type: &str) -> ChatResponse {
        ChatResponse {
            status,
            content_type: Some(content_type.into()),
            retry_after: None,
            body: body.into(),
        }
    }

    struct FakeTransport {
        responses: Mutex<VecDeque<Result<ChatResponse, String>>>,
        calls: Mutex<usize>,
    }

    impl FakeTransport {
        fn new(responses: Vec<Result<ChatResponse, String>>) -> Self {
            Self {
                responses: Mutex::new(responses.into()),
                calls: Mutex::new(0),
            }
        }

        fn calls(&self) -> usize {
            *self.calls.lock().expect("calls lock")
        }
    }

    impl ChatTransport for FakeTransport {
        fn send(
            &self,
            _texts: Vec<String>,
        ) -> impl Future<Output = Result<ChatResponse, String>> + Send {
            *self.calls.lock().expect("calls lock") += 1;
            let next = self
                .responses
                .lock()
                .expect("responses lock")
                .pop_front()
                .unwrap_or_else(|| Err("没有预置的假响应".into()));
            std::future::ready(next)
        }
    }

    fn texts(values: &[&str]) -> Vec<String> {
        values.iter().map(|value| (*value).to_string()).collect()
    }

    #[tokio::test]
    async fn retries_rate_limit_then_succeeds() {
        let transport = FakeTransport::new(vec![
            Ok(status_response(429, "", "application/json")),
            Ok(status_response(429, "", "application/json")),
            Ok(ok_response(&["你好"])),
        ]);
        let items = translate_texts_with_policy(&transport, &texts(&["Hello"]), &test_policy())
            .await
            .expect("translation");
        assert_eq!(items[0].kind, TranslationItemKind::Ok);
        assert_eq!(items[0].text.as_deref(), Some("你好"));
        assert_eq!(transport.calls(), 3);
    }

    #[tokio::test]
    async fn retries_gateway_once_then_succeeds() {
        let transport = FakeTransport::new(vec![
            Ok(status_response(503, "busy", "text/plain")),
            Ok(ok_response(&["你好"])),
        ]);
        let items = translate_texts_with_policy(&transport, &texts(&["Hello"]), &test_policy())
            .await
            .expect("translation");
        assert_eq!(items[0].kind, TranslationItemKind::Ok);
        assert_eq!(transport.calls(), 2);
    }

    #[tokio::test]
    async fn network_error_is_retried_once_then_fails() {
        let transport = FakeTransport::new(vec![
            Err("connection reset by peer".into()),
            Err("connection reset by peer".into()),
        ]);
        let error = translate_texts_with_policy(&transport, &texts(&["Hello"]), &test_policy())
            .await
            .expect_err("fails");
        assert_eq!(error.code, ErrorCode::TranslationFailed);
        assert_eq!(transport.calls(), 2);
    }

    #[tokio::test]
    async fn timeout_is_not_retried() {
        let transport = FakeTransport::new(vec![Err("operation timed out".into())]);
        let error = translate_texts_with_policy(&transport, &texts(&["Hello"]), &test_policy())
            .await
            .expect_err("fails");
        assert_eq!(error.code, ErrorCode::TranslationFailed);
        assert_eq!(transport.calls(), 1);
    }

    #[tokio::test]
    async fn blocked_response_is_never_retried() {
        let transport = FakeTransport::new(vec![Ok(status_response(
            412,
            "<html><body>blocked</body></html>",
            "text/html",
        ))]);
        let error = translate_texts_with_policy(&transport, &texts(&["Hello"]), &test_policy())
            .await
            .expect_err("blocked");
        assert_eq!(error.code, ErrorCode::TranslationBlocked);
        assert_eq!(transport.calls(), 1);
    }

    #[tokio::test]
    async fn parse_failures_bisect_the_batch() {
        let transport = FakeTransport::new(vec![
            Ok(status_response(200, "not json", "application/json")),
            Ok(ok_response(&["一"])),
            Ok(ok_response(&["二"])),
        ]);
        let items =
            translate_texts_with_policy(&transport, &texts(&["one", "two"]), &test_policy())
                .await
                .expect("bisected");
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].text.as_deref(), Some("一"));
        assert_eq!(items[1].text.as_deref(), Some("二"));
        assert_eq!(transport.calls(), 3);
    }

    #[tokio::test]
    async fn suspicious_item_gets_one_single_retry() {
        let transport = FakeTransport::new(vec![
            Ok(ok_response(&["Hello world", "美好的一天"])),
            Ok(ok_response(&["你好世界"])),
        ]);
        let items = translate_texts_with_policy(
            &transport,
            &texts(&["Hello world", "Good day"]),
            &test_policy(),
        )
        .await
        .expect("translation");
        assert_eq!(items[0].kind, TranslationItemKind::Ok);
        assert_eq!(items[0].text.as_deref(), Some("你好世界"));
        assert_eq!(items[1].text.as_deref(), Some("美好的一天"));
        assert_eq!(transport.calls(), 2);
    }

    #[tokio::test]
    async fn unchanged_proper_noun_is_marked_preserved() {
        let transport = FakeTransport::new(vec![Ok(ok_response(&["OpenSpec"]))]);
        let items = translate_texts_with_policy(&transport, &texts(&["OpenSpec"]), &test_policy())
            .await
            .expect("translation");
        assert_eq!(items[0].kind, TranslationItemKind::Preserved);
        assert_eq!(transport.calls(), 1);
    }

    #[tokio::test]
    async fn long_inputs_are_split_into_multiple_requests() {
        let values: Vec<String> = (0..9).map(|index| format!("text {index}")).collect();
        let first = (0..4)
            .map(|index| format!("译 {index}"))
            .collect::<Vec<_>>();
        let second = (4..8)
            .map(|index| format!("译 {index}"))
            .collect::<Vec<_>>();
        let first_refs: Vec<&str> = first.iter().map(String::as_str).collect();
        let second_refs: Vec<&str> = second.iter().map(String::as_str).collect();
        let transport = FakeTransport::new(vec![
            Ok(ok_response(&first_refs)),
            Ok(ok_response(&second_refs)),
            Ok(ok_response(&["译 8"])),
        ]);
        let items = translate_texts_with_policy(&transport, &values, &test_policy())
            .await
            .expect("translation");
        assert_eq!(items.len(), 9);
        assert_eq!(items[8].text.as_deref(), Some("译 8"));
        assert_eq!(transport.calls(), 3);
    }
}
