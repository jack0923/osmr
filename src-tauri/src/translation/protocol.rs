//! Index-Translate(OpenAI 兼容)响应解析。
//!
//! 模型偶发输出 think 块、Markdown 围栏或包装对象;这里按参考实现的
//! 口径逐层容忍,但对长度与条目类型保持严格,避免把错位结果写回正文。

use regex::Regex;
use serde_json::Value;
use std::sync::OnceLock;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProtocolError {
    pub message: String,
}

impl ProtocolError {
    pub fn new(message: impl Into<String>) -> Self {
        Self {
            message: message.into(),
        }
    }
}

/// 从完整响应体中取出 `choices[0]` 的文本内容。
pub fn extract_content(body: &Value) -> Result<String, ProtocolError> {
    let choice = body
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|choices| choices.first())
        .ok_or_else(|| ProtocolError::new("翻译接口响应缺少 choices"))?;
    let message = choice.get("message");
    let content = message
        .and_then(|message| message.get("content"))
        .or_else(|| message.and_then(|message| message.get("text")))
        .or_else(|| choice.get("text"))
        .ok_or_else(|| ProtocolError::new("翻译接口响应缺少文本内容"))?;
    content_to_string(content)
        .map(|text| text.trim().to_string())
        .ok_or_else(|| ProtocolError::new("翻译接口响应内容不是文本"))
}

fn content_to_string(value: &Value) -> Option<String> {
    match value {
        Value::String(text) => Some(text.clone()),
        Value::Array(items) => {
            let mut out = String::new();
            for item in items {
                let part_type = item
                    .get("type")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_ascii_lowercase();
                if matches!(
                    part_type.as_str(),
                    "thinking" | "reasoning" | "reasoning_content"
                ) {
                    continue;
                }
                if let Some(text) = item.get("text").and_then(Value::as_str) {
                    out.push_str(text);
                } else if let Some(text) = item.as_str() {
                    out.push_str(text);
                }
            }
            Some(out)
        }
        Value::Number(number) => Some(number.to_string()),
        Value::Bool(flag) => Some(flag.to_string()),
        _ => None,
    }
}

/// 把模型输出的译文字符串解析为与输入等长的文本数组。
pub fn parse_translations(raw: &str, expected: usize) -> Result<Vec<String>, ProtocolError> {
    let text = strip_reasoning_blocks(raw).trim().to_string();
    if text.is_empty() {
        return Err(ProtocolError::new("翻译接口返回内容为空"));
    }
    let value = parse_json_candidate(&text)
        .ok_or_else(|| ProtocolError::new("翻译接口返回内容不是合法 JSON"))?;
    let array = match value {
        Value::Array(items) => items,
        Value::Object(map) => ["translations", "data", "results", "texts"]
            .iter()
            .find_map(|key| map.get(*key).and_then(Value::as_array).cloned())
            .ok_or_else(|| ProtocolError::new("翻译接口返回内容不是数组"))?,
        _ => return Err(ProtocolError::new("翻译接口返回内容不是数组")),
    };
    if array.len() != expected {
        return Err(ProtocolError::new(format!(
            "翻译结果数量不匹配，期望 {expected}，实际 {}",
            array.len()
        )));
    }
    array
        .iter()
        .map(|item| match item {
            Value::String(text) => Ok(text.trim().to_string()),
            Value::Number(number) => Ok(number.to_string()),
            Value::Bool(flag) => Ok(flag.to_string()),
            Value::Null => Ok(String::new()),
            _ => Err(ProtocolError::new("翻译结果包含无法解析的条目")),
        })
        .collect()
}

fn parse_json_candidate(text: &str) -> Option<Value> {
    if let Ok(value) = serde_json::from_str::<Value>(text) {
        return Some(value);
    }
    if let Some(body) = fenced_regex()
        .captures(text)
        .and_then(|captures| captures.get(1))
        && let Ok(value) = serde_json::from_str::<Value>(body.as_str().trim())
    {
        return Some(value);
    }
    let unfenced = strip_fences(text);
    if let Ok(value) = serde_json::from_str::<Value>(&unfenced) {
        return Some(value);
    }
    if let (Some(start), Some(end)) = (unfenced.find('['), unfenced.rfind(']'))
        && end > start
        && let Ok(value) = serde_json::from_str::<Value>(&unfenced[start..=end])
    {
        return Some(value);
    }
    None
}

fn strip_fences(text: &str) -> String {
    let trimmed = text.trim();
    let mut body = trimmed.strip_prefix("```").unwrap_or(trimmed);
    let lower = body.get(..4).map(str::to_ascii_lowercase);
    if lower.as_deref() == Some("json") {
        body = &body[4..];
    }
    let body = body.trim_start();
    body.strip_suffix("```").unwrap_or(body).trim().to_string()
}

fn fenced_regex() -> &'static Regex {
    static RE: OnceLock<Regex> = OnceLock::new();
    RE.get_or_init(|| Regex::new(r"(?is)```(?:json)?\s*([\s\S]*?)```").expect("valid regex"))
}

fn strip_reasoning_blocks(text: &str) -> String {
    static RE: OnceLock<Regex> = OnceLock::new();
    let regex = RE.get_or_init(|| {
        Regex::new(r"(?is)<(?:think|thinking|thought|reasoning)>[\s\S]*?</(?:think|thinking|thought|reasoning)>")
            .expect("valid regex")
    });
    regex.replace_all(text, "").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn chat_body(content: &str) -> Value {
        json!({
            "choices": [{ "message": { "role": "assistant", "content": content } }]
        })
    }

    #[test]
    fn extracts_and_parses_a_plain_array() {
        let content = r#"["你好","世界"]"#;
        let text = extract_content(&chat_body(content)).expect("content");
        assert_eq!(
            parse_translations(&text, 2).expect("translations"),
            vec!["你好", "世界"]
        );
    }

    #[test]
    fn tolerates_fences_and_surrounding_prose() {
        assert_eq!(
            parse_translations("```json\n[\"你好\"]\n```", 1).expect("fenced"),
            vec!["你好"]
        );
        assert_eq!(
            parse_translations("```\n[\"你好\"]\n```", 1).expect("untyped fence"),
            vec!["你好"]
        );
        assert_eq!(
            parse_translations("Here you go: [\"你好\"] done", 1).expect("wrapped prose"),
            vec!["你好"]
        );
    }

    #[test]
    fn accepts_wrapper_objects_and_strips_think_blocks() {
        assert_eq!(
            parse_translations(r#"{"translations":["你好"]}"#, 1).expect("wrapper"),
            vec!["你好"]
        );
        assert_eq!(
            parse_translations(" <thinking>内部推理</thinking>\n[\"你好\"]", 1).expect("think"),
            vec!["你好"]
        );
    }

    #[test]
    fn rejects_length_mismatch_empty_and_invalid_items() {
        assert!(parse_translations(r#"["only"]"#, 2).is_err());
        assert!(parse_translations("   ", 1).is_err());
        assert!(parse_translations(r#"["你好", {"text":"世界"}]"#, 2).is_err());
        assert!(parse_translations("not json at all", 1).is_err());
    }

    #[test]
    fn reports_missing_choices_or_content() {
        assert!(extract_content(&json!({})).is_err());
        assert!(extract_content(&json!({"choices": []})).is_err());
        assert!(extract_content(&json!({"choices": [{"message": {}}]})).is_err());
    }

    #[test]
    fn supports_message_text_and_choice_text_fallbacks() {
        let message_text = json!({"choices": [{"message": {"text": "[\"你好\"]"}}]});
        assert_eq!(
            extract_content(&message_text).expect("message text"),
            "[\"你好\"]"
        );
        let choice_text = json!({"choices": [{"text": "[\"世界\"]"}]});
        assert_eq!(
            extract_content(&choice_text).expect("choice text"),
            "[\"世界\"]"
        );
    }
}
