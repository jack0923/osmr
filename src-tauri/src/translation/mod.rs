//! 正文翻译:构建期固定的 Index-Translate 公共端点、请求构造与缓存键。
//!
//! 所有网络访问都发生在本模块与 `service` 中(security-permissions);
//! 前端只提交待翻译文本段,不提交路径或工作区身份。

pub mod protocol;
pub mod service;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::fmt::Write as _;

/// 构建期固定的翻译端点;运行时不可配置。
pub const ENDPOINT: &str = "https://index-translate.bilibili.com/v1/chat/completions";
/// 固定模型;与 `PROMPT_VERSION` 一起构成缓存签名。
pub const MODEL: &str = "Index-Translate-35B-A3B";
/// 与官方桥接脚本一致的客户端身份,降低被 WAF 拦截的概率。
pub const USER_AGENT: &str = "Index-Translate-Client/1.0";
pub const TARGET_LANGUAGE: &str = "简体中文";
/// 提示词或模型变化时递增,使旧译文缓存整体失效。
pub const PROMPT_VERSION: &str = "1";
/// AI 通道单请求的条数与字符上限(参考官方插件,并为低延迟调小):
/// 更小的请求生成更少的 token,首批译文更快返回;批间并发由 service 控制。
pub const MAX_BATCH_ITEMS: usize = 4;
pub const MAX_BATCH_CHARS: usize = 1600;
/// 官方脚本口径的单次请求超时。
pub const REQUEST_TIMEOUT_SECS: u64 = 120;
pub const MAX_OUTPUT_TOKENS: u32 = 4096;

pub const SYSTEM_PROMPT: &str = "你是一个 Markdown 文档翻译引擎。\n请把输入数组中的英文文本翻译为简体中文，并严格遵守：\n1. 保留 Markdown 语义，不要改动链接、URL、占位符、变量名、文件路径。\n2. 代码片段、命令、配置键名和版本号保持不变。\n3. 不要新增解释，不要总结，不要添加前后缀。\n4. 返回 JSON 数组，长度与输入一致，顺序一致。";

/// 归一化文本:折叠空白并去首尾,作为去重与缓存键的输入。
pub fn normalize_text(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut pending_space = false;
    for ch in text.chars() {
        if ch.is_whitespace() || ch == '\u{a0}' {
            pending_space = true;
            continue;
        }
        if pending_space && !out.is_empty() {
            out.push(' ');
        }
        pending_space = false;
        out.push(ch);
    }
    out
}

/// 缓存键:`sha256("v1|语言|模型|提示词版本|归一化文本")` 的小写十六进制。
pub fn build_cache_key(text: &str) -> String {
    build_cache_key_for(TARGET_LANGUAGE, MODEL, PROMPT_VERSION, text)
}

/// 缓存键的显式参数版本,供测试验证各要素的敏感性。
pub fn build_cache_key_for(language: &str, model: &str, version: &str, text: &str) -> String {
    let material = format!("v1|{language}|{model}|{version}|{}", normalize_text(text));
    let digest = Sha256::digest(material.as_bytes());
    let mut key = String::with_capacity(64);
    for byte in digest {
        write!(&mut key, "{byte:02x}").expect("writing into a String cannot fail");
    }
    key
}

/// 构造 OpenAI 兼容的 chat/completions 请求体。
pub fn build_payload(texts: &[String]) -> Value {
    let user_content = json!({
        "target_language": TARGET_LANGUAGE,
        "texts": texts,
    });
    json!({
        "model": MODEL,
        "temperature": 0,
        "stream": false,
        "max_tokens": MAX_OUTPUT_TOKENS,
        "chat_template_kwargs": { "enable_thinking": false },
        "messages": [
            { "role": "system", "content": SYSTEM_PROMPT },
            {
                "role": "user",
                "content": serde_json::to_string(&user_content)
                    .expect("json serialization cannot fail"),
            }
        ]
    })
}

/// 可用译文:非空、不是 `[object Object]`、与原文归一化后不同。
pub fn is_usable_translation(source: &str, translated: &str) -> bool {
    let translated = translated.trim();
    !translated.is_empty()
        && !translated.to_ascii_lowercase().contains("[object object]")
        && normalize_text(translated) != normalize_text(source)
}

const PROSE_WORDS: &[&str] = &[
    "a",
    "an",
    "the",
    "is",
    "are",
    "was",
    "were",
    "be",
    "been",
    "will",
    "would",
    "should",
    "could",
    "can",
    "may",
    "might",
    "must",
    "have",
    "has",
    "had",
    "do",
    "does",
    "did",
    "to",
    "of",
    "in",
    "on",
    "at",
    "by",
    "with",
    "from",
    "as",
    "if",
    "when",
    "where",
    "why",
    "how",
    "that",
    "this",
    "these",
    "those",
    "it",
    "its",
    "you",
    "your",
    "we",
    "our",
    "please",
    "click",
    "run",
    "install",
    "see",
    "read",
    "use",
    "using",
    "support",
    "supports",
    "allow",
    "allows",
    "require",
    "requires",
    "provide",
    "provides",
    "return",
    "returns",
    "fail",
    "fails",
    "more",
    "less",
    "about",
    "only",
    "also",
    "here",
    "there",
    "now",
    "then",
    "fast",
    "simple",
    "easy",
    "reliable",
    "flexible",
    "powerful",
    "lightweight",
    "getting",
    "started",
    "quick",
    "overview",
    "features",
    "license",
    "roadmap",
    "changelog",
    "contributing",
    "documentation",
    "download",
    "downloads",
    "troubleshooting",
];

/// 判断「模型原样返回」是否属于无需翻译的专名/缩写/版本号(精简启发式)。
pub fn is_likely_preserved(text: &str) -> bool {
    let input = text.trim();
    if input.is_empty() || input.chars().count() > 64 {
        return false;
    }
    if input.chars().any(|ch| {
        matches!(
            ch,
            ',' | ';' | ':' | '!' | '?' | '，' | '；' | '：' | '！' | '？'
        )
    }) {
        return false;
    }
    if input.contains('.') {
        let version_like = input.split_whitespace().all(|word| {
            let word = word.trim_matches(|ch: char| {
                matches!(ch, '(' | ')' | '[' | ']' | '{' | '}' | ',' | ';')
            });
            !word.is_empty()
                && word
                    .chars()
                    .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '+' | '-' | '_'))
                && word.chars().any(|ch| ch.is_ascii_digit())
        });
        if !version_like {
            return false;
        }
    }

    let words: Vec<&str> = input.split_whitespace().collect();
    if words.is_empty() || words.len() > 5 {
        return false;
    }
    let lowered: Vec<String> = words
        .iter()
        .map(|word| {
            word.trim_matches(|ch: char| {
                ch.is_ascii_punctuation() && !matches!(ch, '.' | '+' | '-' | '_')
            })
            .to_ascii_lowercase()
        })
        .collect();
    if lowered
        .iter()
        .any(|word| PROSE_WORDS.contains(&word.as_str()))
    {
        return false;
    }

    // 所有词都必须是专名样 token 或连接符,避免把「Hello world」这类
    // 仅仅首词大写的普通句子误判为无需翻译。
    words
        .iter()
        .all(|word| looks_like_token(word) || is_connector_token(word))
}

fn is_connector_token(word: &str) -> bool {
    matches!(
        word.to_ascii_lowercase().as_str(),
        "+" | "&" | "/" | "|" | "·" | "•" | "–" | "—" | "×" | "-" | "vs" | "vs."
    )
}

fn looks_like_token(word: &str) -> bool {
    word.split(['/', '·', '•']).any(|segment| {
        let cleaned = segment.trim_matches(|ch: char| {
            matches!(
                ch,
                '(' | ')' | '[' | ']' | '{' | '}' | ',' | ';' | ':' | '!' | '?' | '"' | '\''
            )
        });
        if cleaned.is_empty() {
            return false;
        }
        if cleaned.len() >= 2
            && cleaned.chars().all(|ch| {
                ch.is_ascii_uppercase()
                    || ch.is_ascii_digit()
                    || matches!(ch, '.' | '-' | '_' | '+')
            })
        {
            return true;
        }
        if cleaned.chars().any(|ch| ch.is_ascii_digit())
            && cleaned
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_' | '+'))
        {
            return true;
        }
        let has_upper = cleaned.chars().any(|ch| ch.is_ascii_uppercase());
        let has_lower = cleaned.chars().any(|ch| ch.is_ascii_lowercase());
        if has_upper
            && has_lower
            && cleaned
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '-' | '_' | '.' | '+'))
        {
            return true;
        }
        matches!(
            cleaned.to_ascii_lowercase().as_str(),
            "cli"
                | "api"
                | "sdk"
                | "ui"
                | "ai"
                | "ml"
                | "db"
                | "os"
                | "io"
                | "js"
                | "ts"
                | "py"
                | "go"
                | "rs"
                | "faq"
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_collapses_whitespace_and_nbsp() {
        assert_eq!(normalize_text("  a\u{a0}\n b\t c  "), "a b c");
        assert_eq!(normalize_text(""), "");
    }

    #[test]
    fn payload_has_expected_shape() {
        let texts = vec!["Hello".to_string(), "World".to_string()];
        let payload = build_payload(&texts);
        assert_eq!(payload["model"], MODEL);
        assert_eq!(payload["temperature"], 0);
        assert_eq!(payload["stream"], false);
        assert_eq!(payload["max_tokens"], MAX_OUTPUT_TOKENS);
        assert_eq!(payload["chat_template_kwargs"]["enable_thinking"], false);
        assert_eq!(payload["messages"][0]["role"], "system");
        assert_eq!(payload["messages"][0]["content"], SYSTEM_PROMPT);

        let user: Value = serde_json::from_str(
            payload["messages"][1]["content"]
                .as_str()
                .expect("user content is a JSON string"),
        )
        .expect("user content parses");
        assert_eq!(user["target_language"], TARGET_LANGUAGE);
        assert_eq!(user["texts"], json!(["Hello", "World"]));
    }

    #[test]
    fn cache_key_is_stable_and_sensitive_to_every_ingredient() {
        let base = build_cache_key_for("简体中文", "m", "1", " hello  world ");
        assert_eq!(
            base,
            build_cache_key_for("简体中文", "m", "1", "hello world")
        );
        assert_eq!(base.len(), 64);
        assert_ne!(
            base,
            build_cache_key_for("English", "m", "1", "hello world")
        );
        assert_ne!(
            base,
            build_cache_key_for("简体中文", "m2", "1", "hello world")
        );
        assert_ne!(
            base,
            build_cache_key_for("简体中文", "m", "2", "hello world")
        );
        assert_ne!(
            base,
            build_cache_key_for("简体中文", "m", "1", "hello other")
        );
    }

    #[test]
    fn usable_translation_rejects_empty_same_and_artifacts() {
        assert!(is_usable_translation("Hello", "你好"));
        assert!(!is_usable_translation("Hello", ""));
        assert!(!is_usable_translation("Hello", "Hello"));
        assert!(!is_usable_translation("Hello", "  Hello  "));
        assert!(!is_usable_translation("Hello", "[object Object]"));
    }

    #[test]
    fn preserved_heuristic_recognizes_names_acronyms_and_versions() {
        assert!(is_likely_preserved("OpenSpec"));
        assert!(is_likely_preserved("README"));
        assert!(is_likely_preserved("Index-Translate-35B-A3B"));
        assert!(is_likely_preserved("v1.2.3"));
        assert!(is_likely_preserved("Tauri 2"));
        assert!(is_likely_preserved("HTTP Server"));
        assert!(!is_likely_preserved("Getting Started"));
        assert!(!is_likely_preserved("Hello world"));
        assert!(!is_likely_preserved("This is a sentence."));
        assert!(!is_likely_preserved("Use the API to fetch data"));
        assert!(!is_likely_preserved(""));
    }
}
