//! AI 动态目录、网络请求与配置校验。

pub mod dynamic_catalog;
pub mod network;
pub mod refresh;
pub mod service;

/// 模型 ID 长度上限(去首尾空白后,字符数)。
pub const MAX_MODEL_ID_LEN: usize = 200;
/// API Key 长度上限(去首尾空白后,字符数)。
pub const MAX_API_KEY_LEN: usize = 512;

/// 模型 ID 校验与归一化:去首尾空白后长度 1–200,不含空白与控制字符;
/// 允许字母数字与 `/`、`.`、`-`、`_`、`:`、`@`(覆盖接入点 ID 与
/// 目录化模型名)。非法返回 None。
pub fn normalize_model_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_MODEL_ID_LEN {
        return None;
    }
    if trimmed
        .chars()
        .any(|ch| !ch.is_ascii_alphanumeric() && !matches!(ch, '/' | '.' | '-' | '_' | ':' | '@'))
    {
        return None;
    }
    Some(trimmed.to_string())
}

/// API Key 校验与归一化:去首尾空白后非空、≤512 字符、无控制字符。
/// 非法返回 None;错误与日志绝不携带密钥内容。
pub fn normalize_api_key(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_API_KEY_LEN {
        return None;
    }
    if trimmed.chars().any(char::is_control) {
        return None;
    }
    Some(trimmed.to_string())
}

#[cfg(test)]
mod validation_tests {
    use super::*;

    #[test]
    fn model_ids_accept_documented_shapes() {
        for valid in [
            "deepseek-chat".to_string(),
            "ep-20240620123456-abcde".to_string(),
            "deepseek-ai/DeepSeek-V3".to_string(),
            "Qwen/Qwen2.5-72B-Instruct".to_string(),
            "accounts/fireworks/models/llama-v3p1-405b".to_string(),
            "Claude-Opus.5:latest@v1".to_string(),
            "a".to_string(),
            "m".repeat(MAX_MODEL_ID_LEN),
        ] {
            assert_eq!(
                normalize_model_id(&valid).as_deref(),
                Some(valid.as_str()),
                "{valid}"
            );
        }
        // 首尾空白被去除。
        assert_eq!(normalize_model_id("  gpt-5 \t").as_deref(), Some("gpt-5"));
    }

    #[test]
    fn model_ids_reject_invalid_shapes() {
        for invalid in [
            "",
            "   ",
            "\t \n",
            "gpt 5",
            "line\nbreak",
            "tab\tinside",
            "gpt\u{7f}",
            &"m".repeat(MAX_MODEL_ID_LEN + 1),
            "模型",
            "gpt&5",
            "gpt?5",
        ] {
            assert_eq!(normalize_model_id(invalid), None, "{invalid:?}");
        }
    }

    #[test]
    fn api_keys_accept_and_reject_expected_shapes() {
        for valid in [
            "sk-abc123",
            "  key with spaces inside  ",
            &"k".repeat(MAX_API_KEY_LEN),
        ] {
            assert!(normalize_api_key(valid).is_some(), "{valid:?}");
        }
        // 首尾空白被去除;内部控制字符被拒绝。
        assert_eq!(
            normalize_api_key("  key with trailing \r\n").as_deref(),
            Some("key with trailing")
        );
        for invalid in [
            "",
            "   ",
            "ke\ny",
            "ke\u{7f}y",
            &"k".repeat(MAX_API_KEY_LEN + 1),
        ] {
            assert_eq!(normalize_api_key(invalid), None, "{invalid:?}");
        }
    }
}
