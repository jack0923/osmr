//! 模型调用服务：连接测试与文档问答共用配置解析、协议映射、安全客户端与错误映射。

use std::time::Instant;

use genai::adapter::AdapterKind;
use genai::chat::{ChatMessage, ChatOptions, ChatRequest, ReasoningEffort};
use genai::resolver::{AuthData, Endpoint};
use genai::{Client, ModelIden, ServiceTarget};
use serde::Serialize;

use crate::ai::dynamic_catalog::Protocol;
use crate::error::{AppError, ErrorCode};
use crate::persistence::PersistenceStore;
use crate::state::AppState;

const PING_TEXT: &str = "ping";
const PING_MAX_TOKENS: u32 = 1024;
const CHAT_MAX_TOKENS: u32 = 2048;
/// 文档问答送入模型的正文上下文预算（字符数）；超出按确定性策略裁剪。
pub const MAX_CHAT_CONTEXT_CHARS: usize = 12_000;
/// 裁剪时优先保留的文档开头长度（标题与结构）。
const CHAT_HEAD_CHARS: usize = 4_000;
/// 裁剪时选中段两侧各保留的邻域长度。
const CHAT_SELECTION_PAD_CHARS: usize = 3_000;

const CHAT_SYSTEM_PROMPT: &str = "你是专注 OpenSpec/SDD 文档审阅的助手。请仅依据用户提供的当前文档内容回答用户问题；文档未涉及的内容请明确说明，不要编造。";

/// 已就绪的模型目标：配置、端点确认与密钥齐备；不含任何本地路径或工作区身份。
#[derive(Debug, Clone)]
pub struct ReadyModel {
    pub protocol: Protocol,
    pub endpoint: String,
    pub model_id: String,
    pub api_key: String,
}

/// 对话历史的一轮角色。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChatTurnRole {
    User,
    Assistant,
}

/// 对话历史的一轮消息（只含角色与文本）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ChatTurn {
    pub role: ChatTurnRole,
    pub content: String,
}

/// 问答结果：助手文本与是否裁剪过上下文。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatAnswer {
    pub text: String,
    pub truncated: bool,
}

/// 解析当前生效配置 → 已确认端点/协议 → 系统凭据密钥。
/// 连接测试与文档问答共用同一口径；未就绪分别返回稳定错误码。
pub fn resolve_ready_model(
    store: &PersistenceStore,
    state: &AppState,
) -> Result<ReadyModel, AppError> {
    let (target, protocol) = store
        .ai_endpoint(true)
        .ok_or_else(|| AppError::new(ErrorCode::AiNotConfigured, "尚未完成模型配置。"))?;
    if !target.confirmed {
        return Err(AppError::new(
            ErrorCode::AiRequestFailed,
            "请先确认服务地址。",
        ));
    }
    let api_key = state
        .ai_credentials
        .load(&target.provider_id)
        .ok_or_else(|| AppError::new(ErrorCode::AiNotConfigured, "尚未保存服务商密钥。"))?;
    let model_id = crate::ai::normalize_model_id(&target.model_id)
        .ok_or_else(|| AppError::new(ErrorCode::InvalidAiConfig, "模型标识不合法，请重新选择。"))?;
    Ok(ReadyModel {
        protocol,
        endpoint: target.endpoint,
        model_id,
        api_key,
    })
}

/// 连接测试：使用已解析目标发起一次固定问候。
pub async fn run_model_test(ready: &ReadyModel) -> Result<u64, AppError> {
    let client = crate::ai::network::credential_client(&ready.endpoint).await?;
    run_with_client(ready, client).await
}

/// 文档问答：将正文上下文、可选选中段与对话历史发往已确认端点。
/// 只接收文本与历史，不接收任何路径、工作区或连接身份。
pub async fn answer_document_question(
    ready: &ReadyModel,
    question: &str,
    context: &str,
    selection: Option<&str>,
    history: &[ChatTurn],
) -> Result<ChatAnswer, AppError> {
    let client = crate::ai::network::credential_client(&ready.endpoint).await?;
    answer_with_client(client, ready, question, context, selection, history).await
}

fn build_genai_client(client: reqwest::Client) -> Result<Client, AppError> {
    Client::builder()
        .with_reqwest(client)
        .build()
        .map_err(|_| AppError::new(ErrorCode::AiRequestFailed, "无法创建模型客户端。"))
}

/// 官方 DeepSeek 端点使用专用适配器，才能下发原生 `thinking: disabled`。
fn is_deepseek_endpoint(endpoint: &str) -> bool {
    reqwest::Url::parse(endpoint)
        .ok()
        .and_then(|url| url.host_str().map(str::to_ascii_lowercase))
        .is_some_and(|host| host == "api.deepseek.com" || host.ends_with(".deepseek.com"))
}

fn service_target(
    protocol: Protocol,
    endpoint: &str,
    model_id: &str,
    api_key: &str,
) -> Result<ServiceTarget, AppError> {
    let model_id = crate::ai::normalize_model_id(model_id)
        .ok_or_else(|| AppError::new(ErrorCode::InvalidAiConfig, "模型标识不合法，请重新选择。"))?;
    let adapter = match protocol {
        Protocol::OpenAi if is_deepseek_endpoint(endpoint) => AdapterKind::DeepSeek,
        Protocol::OpenAi => AdapterKind::OpenAI,
        Protocol::Anthropic => AdapterKind::Anthropic,
        Protocol::Gemini => AdapterKind::Gemini,
    };
    Ok(ServiceTarget {
        endpoint: Endpoint::from_owned(endpoint.to_string()),
        auth: AuthData::from_single(api_key.to_string()),
        model: ModelIden::new(adapter, model_id),
    })
}

fn chat_error(error: genai::Error) -> AppError {
    let code = match error.status().map(|status| status.as_u16()) {
        Some(401 | 403) => ErrorCode::AiAuthFailed,
        Some(400 | 404 | 422) => ErrorCode::AiModelRejected,
        _ => ErrorCode::AiRequestFailed,
    };
    // 不返回未经信任的上游响应，避免密钥或片段泄漏。
    AppError::new(
        code,
        match code {
            ErrorCode::AiAuthFailed => "密钥无效或已过期，请检查后重试。",
            ErrorCode::AiModelRejected => "该模型不可用，请更换模型后重试。",
            _ => "无法连接到所选服务商，请检查网络后重试。",
        },
    )
}

async fn exec_chat(
    client: reqwest::Client,
    ready: &ReadyModel,
    request: ChatRequest,
    max_tokens: u32,
) -> Result<String, AppError> {
    let target = service_target(
        ready.protocol,
        &ready.endpoint,
        &ready.model_id,
        &ready.api_key,
    )?;
    let client = build_genai_client(client)?;
    // 固定关闭思考模式：连接测试与问答都只需要最终答复，避免等待推理与占用输出额度。
    let options = ChatOptions::default()
        .with_max_tokens(max_tokens)
        .with_reasoning_effort(ReasoningEffort::Zero);
    let response = client
        .exec_chat(target, request, Some(&options))
        .await
        .map_err(chat_error)?;
    let text = response.texts().join("");
    if text.trim().is_empty() {
        return Err(AppError::new(
            ErrorCode::AiRequestFailed,
            "模型未返回内容，请重试。",
        ));
    }
    Ok(text)
}

async fn run_with_client(ready: &ReadyModel, client: reqwest::Client) -> Result<u64, AppError> {
    let started = Instant::now();
    exec_chat(
        client,
        ready,
        ChatRequest::from_user(PING_TEXT),
        PING_MAX_TOKENS,
    )
    .await?;
    Ok(started.elapsed().as_millis() as u64)
}

/// 将选区文本在文档中的位置展开为字符窗口；未找到逐字匹配时返回 None。
fn find_selection_range(context: &str, selection: &str) -> Option<(usize, usize)> {
    let byte_start = context.find(selection)?;
    let start = context[..byte_start].chars().count();
    let length = selection.chars().count();
    Some((start, start + length))
}

fn slice_chars(text: &str, start: usize, end: usize) -> String {
    text.chars()
        .skip(start)
        .take(end.saturating_sub(start))
        .collect()
}

/// 上下文预算裁剪：保留文档开头的结构/标题，优先保留选中段及其邻域，保持原序。
/// 返回裁剪后的文本与是否发生裁剪；未超预算时原样返回。
pub fn prepare_context(context: &str, selection: Option<&str>) -> (String, bool) {
    let total = context.chars().count();
    if total <= MAX_CHAT_CONTEXT_CHARS {
        return (context.to_string(), false);
    }
    let head_end = CHAT_HEAD_CHARS.min(total);
    let remaining = MAX_CHAT_CONTEXT_CHARS.saturating_sub(head_end);
    let mut ranges: Vec<(usize, usize)> = vec![(0, head_end)];
    if let Some(selection) = selection.map(str::trim).filter(|text| !text.is_empty())
        && let Some((selection_start, selection_end)) = find_selection_range(context, selection)
    {
        let selection_len = selection_end.saturating_sub(selection_start);
        let window = if selection_len <= remaining {
            let pad = ((remaining - selection_len) / 2).min(CHAT_SELECTION_PAD_CHARS);
            (
                selection_start.saturating_sub(pad),
                (selection_end + pad).min(total),
            )
        } else {
            (selection_start, (selection_start + remaining).min(total))
        };
        if window.0 < window.1 {
            ranges.push(window);
        }
    }
    ranges.sort_by_key(|range| range.0);
    let mut merged: Vec<(usize, usize)> = Vec::new();
    for range in ranges {
        if range.0 >= range.1 {
            continue;
        }
        if let Some(last) = merged.last_mut()
            && range.0 <= last.1
        {
            last.1 = last.1.max(range.1);
            continue;
        }
        merged.push(range);
    }
    let mut output = String::new();
    for (index, (start, end)) in merged.iter().enumerate() {
        if index > 0 {
            output.push_str("\n…\n");
        }
        output.push_str(&slice_chars(context, *start, *end));
    }
    (output, true)
}

fn build_chat_request(
    question: &str,
    context: &str,
    selection: Option<&str>,
    history: &[ChatTurn],
) -> ChatRequest {
    let system =
        format!("{CHAT_SYSTEM_PROMPT}\n\n--- 当前文档正文 ---\n{context}\n--- 文档正文结束 ---");
    let mut messages: Vec<ChatMessage> = Vec::with_capacity(history.len() + 1);
    for turn in history {
        match turn.role {
            ChatTurnRole::User => messages.push(ChatMessage::user(turn.content.clone())),
            ChatTurnRole::Assistant => messages.push(ChatMessage::assistant(turn.content.clone())),
        }
    }
    let asked = question.trim();
    let content = match selection.map(str::trim).filter(|text| !text.is_empty()) {
        Some(selection) => format!("【选中段落（重点）】\n{selection}\n\n【问题】\n{asked}"),
        None => asked.to_string(),
    };
    messages.push(ChatMessage::user(content));
    ChatRequest::from_messages(messages).with_system(system)
}

async fn answer_with_client(
    client: reqwest::Client,
    ready: &ReadyModel,
    question: &str,
    context: &str,
    selection: Option<&str>,
    history: &[ChatTurn],
) -> Result<ChatAnswer, AppError> {
    let asked = question.trim();
    if asked.is_empty() {
        return Err(AppError::new(ErrorCode::InvalidAiConfig, "请输入问题。"));
    }
    let (prepared, truncated) = prepare_context(context, selection);
    let request = build_chat_request(asked, &prepared, selection, history);
    let text = exec_chat(client, ready, request, CHAT_MAX_TOKENS).await?;
    Ok(ChatAnswer { text, truncated })
}

#[cfg(test)]
mod mock {
    //! 本地最小 TCP mock server:按预置序列接受请求,记录请求行/头/体,并
    //! 按预置状态与响应体回包;验证真实 genai 路径的请求形状与错误映射。

    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::thread;
    use std::time::Duration;

    #[derive(Debug, Clone)]
    pub struct Recorded {
        pub request_line: String,
        pub headers: Vec<(String, String)>,
        pub body: String,
    }

    impl Recorded {
        pub fn header(&self, name: &str) -> Option<&str> {
            self.headers
                .iter()
                .find(|(key, _)| key.eq_ignore_ascii_case(name))
                .map(|(_, value)| value.as_str())
        }
    }

    fn find_subsequence(haystack: &[u8], needle: &[u8]) -> Option<usize> {
        haystack
            .windows(needle.len())
            .position(|window| window == needle)
    }

    /// 启动 mock server:`responses` 为 (状态码, 响应体) 序列;返回端口与
    /// 已接收请求的记录(占位,填充于请求到达时)。
    pub fn start(responses: Vec<(u16, String)>) -> (u16, Arc<Mutex<Vec<Recorded>>>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind mock server");
        let port = listener.local_addr().expect("local addr").port();
        let recorded = Arc::new(Mutex::new(Vec::<Recorded>::new()));
        let record_sink = Arc::clone(&recorded);

        thread::spawn(move || {
            for (status, response_body) in responses {
                let (mut stream, _) = listener.accept().expect("accept");
                stream.set_read_timeout(Some(Duration::from_secs(5))).ok();

                let mut buf = Vec::new();
                let mut chunk = [0u8; 2048];
                let header_end = loop {
                    let read = stream.read(&mut chunk).expect("read headers");
                    if read == 0 {
                        break buf.len();
                    }
                    buf.extend_from_slice(&chunk[..read]);
                    if let Some(pos) = find_subsequence(&buf, b"\r\n\r\n") {
                        break pos + 4;
                    }
                };

                let head = String::from_utf8_lossy(&buf[..header_end]).to_string();
                let mut lines = head.split("\r\n");
                let request_line = lines.next().unwrap_or_default().to_string();
                let mut headers = Vec::new();
                let mut content_length = 0usize;
                for line in lines {
                    if line.is_empty() {
                        break;
                    }
                    if let Some((key, value)) = line.split_once(':') {
                        let key = key.trim().to_string();
                        let value = value.trim().to_string();
                        if key.eq_ignore_ascii_case("content-length") {
                            content_length = value.parse().unwrap_or(0);
                        }
                        headers.push((key, value));
                    }
                }
                while buf.len() < header_end + content_length {
                    let read = stream.read(&mut chunk).expect("read body");
                    if read == 0 {
                        break;
                    }
                    buf.extend_from_slice(&chunk[..read]);
                }
                let request_body = String::from_utf8_lossy(&buf[header_end..]).to_string();
                record_sink.lock().expect("record lock").push(Recorded {
                    request_line,
                    headers,
                    body: request_body,
                });

                let reason = match status {
                    200 => "OK",
                    401 => "Unauthorized",
                    403 => "Forbidden",
                    404 => "Not Found",
                    _ => "Error",
                };
                let response = format!(
                    "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{response_body}",
                    response_body.len()
                );
                stream
                    .write_all(response.as_bytes())
                    .expect("write response");
                stream.flush().ok();
            }
        });

        (port, recorded)
    }

    pub fn endpoint(port: u16, path: &str) -> String {
        format!("http://127.0.0.1:{port}/{path}/")
    }
}

#[cfg(test)]
mod tests {
    use super::mock::{endpoint, start};
    use super::*;
    use crate::ai::dynamic_catalog::Protocol;
    use std::time::Duration;

    fn openai_ok_body() -> String {
        r#"{"id":"chatcmpl-1","object":"chat.completion","created":1,"model":"m","choices":[{"index":0,"message":{"role":"assistant","content":"pong"},"finish_reason":"stop"}],"usage":{"prompt_tokens":1,"completion_tokens":1,"total_tokens":2}}"#.into()
    }

    fn anthropic_ok_body() -> String {
        r#"{"id":"msg_1","type":"message","role":"assistant","model":"claude-opus-5-5","content":[{"type":"text","text":"pong"}],"stop_reason":"end_turn","stop_sequence":null,"usage":{"input_tokens":1,"output_tokens":1}}"#.into()
    }

    fn gemini_ok_body() -> String {
        r#"{"candidates":[{"content":{"role":"model","parts":[{"text":"pong"}]},"finishReason":"STOP"}],"usageMetadata":{"promptTokenCount":1,"candidatesTokenCount":1,"totalTokenCount":2}}"#.into()
    }

    async fn ping(protocol: Protocol, port: u16, model: &str, key: &str) -> Result<u64, AppError> {
        let path = if matches!(protocol, Protocol::Gemini) {
            "v1beta"
        } else {
            "v1"
        };
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(10))
            .build()
            .expect("reqwest client");
        let ready = ReadyModel {
            protocol,
            endpoint: endpoint(port, path),
            model_id: model.to_string(),
            api_key: key.to_string(),
        };
        run_with_client(&ready, client).await
    }

    #[tokio::test]
    async fn openai_compatible_adapter_sends_expected_request() {
        let (port, recorded) = start(vec![(200, openai_ok_body())]);
        let protocol = Protocol::OpenAi;
        ping(protocol, port, "ep-custom-1", "sk-test")
            .await
            .expect("chat succeeds");

        let recorded = recorded.lock().expect("record lock");
        assert_eq!(recorded.len(), 1);
        assert!(
            recorded[0]
                .request_line
                .starts_with("POST /v1/chat/completions"),
            "OpenAI 兼容路径: {}",
            recorded[0].request_line
        );
        assert_eq!(recorded[0].header("authorization"), Some("Bearer sk-test"));
        let body = &recorded[0].body;
        assert!(
            body.contains(r#""model":"ep-custom-1""#),
            "自定义模型 ID 原样进入请求体: {body}"
        );
        assert!(body.contains(r#""max_tokens":1024"#), "{body}");
        assert!(
            body.contains(r#""reasoning_effort":"none""#),
            "关闭思考: {body}"
        );
        assert!(body.contains("ping"), "固定问候语进入请求体");
    }

    #[test]
    fn deepseek_endpoint_selects_native_adapter_for_thinking_control() {
        let deepseek = service_target(
            Protocol::OpenAi,
            "https://api.deepseek.com/",
            "deepseek-flash",
            "sk-test",
        )
        .expect("deepseek target");
        assert_eq!(deepseek.model.adapter_kind, AdapterKind::DeepSeek);

        let generic = service_target(
            Protocol::OpenAi,
            "https://api.example.com/v1/",
            "ep-custom-1",
            "sk-test",
        )
        .expect("generic target");
        assert_eq!(generic.model.adapter_kind, AdapterKind::OpenAI);

        assert!(is_deepseek_endpoint("https://api.deepseek.com/v1/"));
        assert!(!is_deepseek_endpoint("https://api.deepseek.com.evil.test/"));
        assert!(!is_deepseek_endpoint("http://127.0.0.1:1234/v1/"));
    }

    #[tokio::test]
    async fn anthropic_adapter_sends_native_request() {
        let (port, recorded) = start(vec![(200, anthropic_ok_body())]);
        let protocol = Protocol::Anthropic;
        ping(protocol, port, "claude-opus-5-5", "sk-ant-test")
            .await
            .expect("chat succeeds");

        let recorded = recorded.lock().expect("record lock");
        assert_eq!(recorded.len(), 1);
        assert!(
            recorded[0].request_line.starts_with("POST /v1/messages"),
            "Anthropic 路径: {}",
            recorded[0].request_line
        );
        assert_eq!(
            recorded[0].header("x-api-key"),
            Some("sk-ant-test"),
            "Anthropic 使用 x-api-key 头"
        );
        assert_eq!(
            recorded[0].header("anthropic-version"),
            Some("2023-06-01"),
            "genai 0.7.7 固定版本头"
        );
        let body = &recorded[0].body;
        assert!(body.contains(r#""model":"claude-opus-5-5""#), "{body}");
        assert!(body.contains(r#""max_tokens":1024"#), "{body}");
    }

    #[tokio::test]
    async fn gemini_adapter_sends_native_request() {
        let (port, recorded) = start(vec![(200, gemini_ok_body())]);
        let protocol = Protocol::Gemini;
        ping(protocol, port, "gemini-2.5-flash", "gemini-key")
            .await
            .expect("chat succeeds");

        let recorded = recorded.lock().expect("record lock");
        assert_eq!(recorded.len(), 1);
        assert!(
            recorded[0]
                .request_line
                .contains("/v1beta/models/gemini-2.5-flash:generateContent"),
            "Gemini 原生路径: {}",
            recorded[0].request_line
        );
        assert_eq!(
            recorded[0].header("x-goog-api-key"),
            Some("gemini-key"),
            "Gemini 使用 x-goog-api-key 头"
        );
        let body = &recorded[0].body;
        assert!(body.contains(r#""contents""#), "{body}");
        assert!(body.contains(r#""generationConfig""#), "{body}");
        assert!(body.contains(r#""maxOutputTokens":1024"#), "{body}");
    }

    #[tokio::test]
    async fn service_target_ignores_environment_variables() {
        // 伪造环境:ServiceTarget 必须只使用注入的密钥。
        unsafe {
            std::env::set_var("OPENAI_API_KEY", "env-key-must-not-be-used");
            std::env::set_var("ANTHROPIC_API_KEY", "env-key-must-not-be-used");
            std::env::set_var("GEMINI_API_KEY", "env-key-must-not-be-used");
        }

        let (port, recorded) = start(vec![(200, openai_ok_body())]);
        let protocol = Protocol::OpenAi;
        ping(protocol, port, "gpt-5", "injected-key")
            .await
            .expect("chat succeeds");

        let recorded = recorded.lock().expect("record lock");
        assert_eq!(recorded.len(), 1);
        assert_eq!(
            recorded[0].header("authorization"),
            Some("Bearer injected-key"),
            "env keys must not replace the injected key"
        );

        unsafe {
            std::env::remove_var("OPENAI_API_KEY");
            std::env::remove_var("ANTHROPIC_API_KEY");
            std::env::remove_var("GEMINI_API_KEY");
        }
    }

    #[tokio::test]
    async fn auth_failure_maps_to_ai_auth_failed_without_leaking_the_key() {
        // 响应体回显密钥:错误文本必须已脱敏。
        let (port, recorded) = start(vec![(
            401,
            r#"{"error":{"message":"invalid key sk-leaked-secret"}}"#.into(),
        )]);
        let protocol = Protocol::OpenAi;
        let error = ping(protocol, port, "gpt-5", "sk-leaked-secret")
            .await
            .expect_err("401 must fail");

        assert_eq!(error.code, ErrorCode::AiAuthFailed);
        assert!(
            !error.message.contains("sk-leaked-secret"),
            "错误文本泄漏密钥: {}",
            error.message
        );
        drop(recorded);
    }

    #[tokio::test]
    async fn model_rejections_map_to_ai_model_rejected() {
        for status in [400, 404, 422] {
            let (port, _) = start(vec![(
                status,
                r#"{"error":{"message":"model not found"}}"#.into(),
            )]);
            let protocol = Protocol::OpenAi;
            let error = ping(protocol, port, "no-such-model", "sk-test")
                .await
                .expect_err("rejected");
            assert_eq!(error.code, ErrorCode::AiModelRejected, "status {status}");
        }
    }

    #[tokio::test]
    async fn server_and_network_failures_map_to_ai_request_failed() {
        for status in [429, 500, 503] {
            let (port, _) = start(vec![(status, r#"{"error":"boom"}"#.into())]);
            let protocol = Protocol::OpenAi;
            let error = ping(protocol, port, "gpt-5", "sk-test")
                .await
                .expect_err("server failure");
            assert_eq!(error.code, ErrorCode::AiRequestFailed, "status {status}");
        }

        // 无状态:连接被拒(端口监听器已 drop)模拟网络不可达。
        let dead_port = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind");
            let port = listener.local_addr().expect("addr").port();
            drop(listener);
            port
        };
        let protocol = Protocol::OpenAi;
        let port = dead_port;
        let error = ping(protocol, port, "gpt-5", "sk-test")
            .await
            .expect_err("network failure");
        assert_eq!(error.code, ErrorCode::AiRequestFailed);
    }

    #[tokio::test]
    async fn dynamic_test_reports_latency_and_rejects_bad_models() {
        let (port, _) = start(vec![(200, openai_ok_body())]);
        let latency = ping(Protocol::OpenAi, port, "generic-model", "sk-test")
            .await
            .expect("succeeds");
        assert!(latency < 1000, "latency is wall-clock millis");
        let error = ping(Protocol::OpenAi, port, "bad model", "sk-test")
            .await
            .expect_err("invalid model");
        assert_eq!(error.code, ErrorCode::InvalidAiConfig);
    }

    async fn ask(
        protocol: Protocol,
        port: u16,
        question: &str,
        context: &str,
        selection: Option<&str>,
        history: &[ChatTurn],
    ) -> Result<ChatAnswer, AppError> {
        let path = if matches!(protocol, Protocol::Gemini) {
            "v1beta"
        } else {
            "v1"
        };
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
        let client = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(10))
            .build()
            .expect("reqwest client");
        let ready = ReadyModel {
            protocol,
            endpoint: endpoint(port, path),
            model_id: "gpt-5".into(),
            api_key: "sk-chat-secret".into(),
        };
        answer_with_client(client, &ready, question, context, selection, history).await
    }

    #[test]
    fn prepare_context_leaves_short_documents_intact() {
        let text = "# 标题\n正文约束。";
        let (prepared, truncated) = prepare_context(text, Some("正文约束"));
        assert!(!truncated);
        assert_eq!(prepared, text);
    }

    #[test]
    fn prepare_context_trims_long_documents_and_keeps_selection_neighborhood() {
        let mut doc = String::from("# 结构\n");
        doc.push_str(&"前".repeat(9_000));
        let selection = "选中段落的唯一标记";
        doc.push_str(selection);
        doc.push_str(&"后".repeat(9_000));
        doc.push_str("TAIL_SENTINEL");
        assert!(doc.chars().count() > MAX_CHAT_CONTEXT_CHARS);

        let (with_selection, truncated) = prepare_context(&doc, Some(selection));
        assert!(truncated);
        assert!(with_selection.starts_with("# 结构\n"), "保留开头结构");
        assert!(with_selection.contains(selection), "选中段必须保留");
        assert!(!with_selection.contains("TAIL_SENTINEL"), "远端尾部被裁剪");
        assert!(
            with_selection.chars().count() <= MAX_CHAT_CONTEXT_CHARS + 8,
            "裁剪后长度受预算约束: {}",
            with_selection.chars().count()
        );
        let head_at = with_selection.find("结构").expect("head");
        let selection_at = with_selection.find(selection).expect("selection");
        assert!(head_at < selection_at, "裁剪保持原文顺序");

        let (without_selection, truncated) = prepare_context(&doc, None);
        assert!(truncated);
        assert!(without_selection.starts_with("# 结构\n"));
        assert!(!without_selection.contains(selection));
        assert!(without_selection.chars().count() <= CHAT_HEAD_CHARS);
    }

    #[test]
    fn build_chat_request_orders_history_and_marks_selection() {
        let history = [
            ChatTurn {
                role: ChatTurnRole::User,
                content: "第一问".into(),
            },
            ChatTurn {
                role: ChatTurnRole::Assistant,
                content: "第一答".into(),
            },
        ];
        let request = build_chat_request("第二问", "正文内容", Some("选中段"), &history);
        let system = request.system.as_deref().expect("system prompt");
        assert!(system.contains("正文内容"));
        assert!(!system.contains("C:\\"));
        assert_eq!(request.messages.len(), 3);
        assert_eq!(request.messages[0].content.first_text(), Some("第一问"));
        assert_eq!(request.messages[1].content.first_text(), Some("第一答"));
        let final_text = request.messages[2]
            .content
            .first_text()
            .expect("final user turn");
        assert!(final_text.contains("选中段"));
        assert!(final_text.contains("第二问"));

        let plain = build_chat_request(" 只问问题 ", "正文", None, &[]);
        assert_eq!(plain.messages.len(), 1);
        assert_eq!(plain.messages[0].content.first_text(), Some("只问问题"));
    }

    #[tokio::test]
    async fn document_question_sends_context_and_question_for_all_protocols() {
        let cases = [
            (
                Protocol::OpenAi,
                openai_ok_body(),
                "POST /v1/chat/completions",
            ),
            (
                Protocol::Anthropic,
                anthropic_ok_body(),
                "POST /v1/messages",
            ),
            (
                Protocol::Gemini,
                gemini_ok_body(),
                "POST /v1beta/models/gpt-5:generateContent",
            ),
        ];
        let history = [
            ChatTurn {
                role: ChatTurnRole::User,
                content: "上一问".into(),
            },
            ChatTurn {
                role: ChatTurnRole::Assistant,
                content: "上一答".into(),
            },
        ];
        for (protocol, body, expected_line) in cases {
            let (port, recorded) = start(vec![(200, body)]);
            let answer = ask(
                protocol,
                port,
                "这个约束是什么意思？",
                "文档正文：约束条目。",
                Some("约束条目"),
                &history,
            )
            .await
            .expect("chat succeeds");
            assert_eq!(answer.text, "pong");
            assert!(!answer.truncated);

            let recorded = recorded.lock().expect("record lock");
            assert_eq!(recorded.len(), 1);
            assert!(
                recorded[0].request_line.starts_with(expected_line),
                "{protocol:?} 路径: {}",
                recorded[0].request_line
            );
            let request_body = &recorded[0].body;
            for expected in [
                "文档正文：约束条目。",
                "这个约束是什么意思？",
                "约束条目",
                "上一问",
                "上一答",
            ] {
                assert!(
                    request_body.contains(expected),
                    "{protocol:?} 请求体缺少 {expected}: {request_body}"
                );
            }
            assert!(
                request_body.contains("2048"),
                "{protocol:?} 使用问答输出上限: {request_body}"
            );
            assert!(
                !request_body.contains("sk-chat-secret"),
                "{protocol:?} 请求体不得回显密钥"
            );
        }
    }

    #[tokio::test]
    async fn document_question_trims_long_context_and_marks_truncated() {
        let mut context = String::from("# 标题\n");
        context.push_str(&"甲".repeat(12_000));
        context.push_str("KEEP_ME_SELECTION");
        context.push_str(&"乙".repeat(12_000));
        context.push_str("TAIL_SENTINEL");
        let (port, recorded) = start(vec![(200, openai_ok_body())]);
        let answer = ask(
            Protocol::OpenAi,
            port,
            "总结一下",
            &context,
            Some("KEEP_ME_SELECTION"),
            &[],
        )
        .await
        .expect("chat succeeds");
        assert!(answer.truncated);
        let recorded = recorded.lock().expect("record lock");
        let body = &recorded[0].body;
        assert!(body.contains("# 标题"));
        assert!(body.contains("KEEP_ME_SELECTION"));
        assert!(!body.contains("TAIL_SENTINEL"));
    }

    #[tokio::test]
    async fn document_question_errors_map_without_leaking_key_or_upstream_body() {
        let (port, _) = start(vec![(
            401,
            r#"{"error":{"message":"invalid key sk-chat-secret"}}"#.into(),
        )]);
        let error = ask(Protocol::OpenAi, port, "问题", "正文", None, &[])
            .await
            .expect_err("401 must fail");
        assert_eq!(error.code, ErrorCode::AiAuthFailed);
        assert!(!error.message.contains("sk-chat-secret"));
        assert!(!error.message.contains("invalid key"));

        for status in [400, 404, 422] {
            let (port, _) = start(vec![(
                status,
                r#"{"error":{"message":"model not found"}}"#.into(),
            )]);
            let error = ask(Protocol::OpenAi, port, "问题", "正文", None, &[])
                .await
                .expect_err("rejected");
            assert_eq!(error.code, ErrorCode::AiModelRejected, "status {status}");
        }

        for status in [429, 500, 503] {
            let (port, _) = start(vec![(status, r#"{"error":"boom"}"#.into())]);
            let error = ask(Protocol::OpenAi, port, "问题", "正文", None, &[])
                .await
                .expect_err("server failure");
            assert_eq!(error.code, ErrorCode::AiRequestFailed, "status {status}");
        }
    }

    #[tokio::test]
    async fn document_question_rejects_empty_question_before_any_request() {
        let (port, recorded) = start(vec![]);
        let error = ask(Protocol::OpenAi, port, "   ", "正文", None, &[])
            .await
            .expect_err("empty question");
        assert_eq!(error.code, ErrorCode::InvalidAiConfig);
        assert!(recorded.lock().expect("record lock").is_empty());
    }
}
