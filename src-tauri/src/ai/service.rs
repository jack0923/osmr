//! 动态目录连接测试：通过安全网络客户端发送最小请求。

use std::time::Instant;

use genai::chat::{ChatOptions, ChatRequest};
use genai::resolver::{AuthData, Endpoint};
use genai::{Client, ModelIden, ServiceTarget};

use crate::error::{AppError, ErrorCode};

const PING_TEXT: &str = "ping";
const PING_MAX_TOKENS: u32 = 1024;

/// 动态目录连接测试：调用方必须先确认目标；实际连接独立验证并固定 DNS。
pub async fn run_dynamic_model_test(
    protocol: crate::ai::dynamic_catalog::Protocol,
    endpoint: &str,
    model_id: &str,
    api_key: &str,
) -> Result<u64, AppError> {
    let model_id = crate::ai::normalize_model_id(model_id)
        .ok_or_else(|| AppError::new(ErrorCode::InvalidAiConfig, "模型标识不合法，请重新选择。"))?;
    let client = crate::ai::network::credential_client(endpoint).await?;
    run_with_client(protocol, endpoint, &model_id, api_key, client).await
}

async fn run_with_client(
    protocol: crate::ai::dynamic_catalog::Protocol,
    endpoint: &str,
    model_id: &str,
    api_key: &str,
    client: reqwest::Client,
) -> Result<u64, AppError> {
    use crate::ai::dynamic_catalog::Protocol;
    let model_id = crate::ai::normalize_model_id(model_id)
        .ok_or_else(|| AppError::new(ErrorCode::InvalidAiConfig, "模型标识不合法，请重新选择。"))?;
    let client = Client::builder()
        .with_reqwest(client)
        .build()
        .map_err(|_| AppError::new(ErrorCode::AiRequestFailed, "无法创建模型客户端。"))?;
    let adapter = match protocol {
        Protocol::OpenAi => genai::adapter::AdapterKind::OpenAI,
        Protocol::Anthropic => genai::adapter::AdapterKind::Anthropic,
        Protocol::Gemini => genai::adapter::AdapterKind::Gemini,
    };
    let target = ServiceTarget {
        endpoint: Endpoint::from_owned(endpoint.to_string()),
        auth: AuthData::from_single(api_key.to_string()),
        model: ModelIden::new(adapter, model_id),
    };
    let started = Instant::now();
    client
        .exec_chat(
            target,
            ChatRequest::from_user(PING_TEXT),
            Some(&ChatOptions::default().with_max_tokens(PING_MAX_TOKENS)),
        )
        .await
        .map_err(|error| {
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
        })?;
    Ok(started.elapsed().as_millis() as u64)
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
        run_with_client(protocol, &endpoint(port, path), model, key, client).await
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
        assert!(body.contains("ping"), "固定问候语进入请求体");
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
}
