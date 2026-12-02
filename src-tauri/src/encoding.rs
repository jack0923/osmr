//! UTF-8 / BOM / line-ending handling.
//!
//! Documents are only ever decoded as UTF-8 (optionally with a BOM). When
//! reading we normalise line endings to LF and remember the original BOM and
//! EOL style so a later save can restore them byte-faithfully.

use crate::error::{AppError, ErrorCode};
use serde::Serialize;
use sha2::{Digest, Sha256};

/// Maximum document size accepted by `read_document` / `begin_edit`.
pub const MAX_DOCUMENT_BYTES: u64 = 64 * 1024 * 1024;

/// Line-ending style detected on disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Eol {
    Lf,
    Crlf,
}

/// A decoded document plus the metadata needed to write it back unchanged.
#[derive(Debug, Clone)]
pub struct DecodedDocument {
    /// Text with the BOM stripped and all line endings normalised to LF.
    pub content: String,
    pub eol: Eol,
    pub had_bom: bool,
    /// SHA-256 of the *raw* bytes as read from disk.
    pub hash: String,
}

/// Lowercase hexadecimal SHA-256 digest.
pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for byte in digest {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

/// Enforce a byte-size limit, returning `FILE_TOO_LARGE` when exceeded.
pub fn ensure_size_limit(size: u64, max: u64) -> Result<(), AppError> {
    if size > max {
        return Err(AppError::new(
            ErrorCode::FileTooLarge,
            format!("文件大小为 {size} 字节，超过上限 {max} 字节"),
        ));
    }
    Ok(())
}

/// Detect BOM, decode UTF-8 and normalise line endings.
pub fn decode_bytes(bytes: &[u8]) -> Result<DecodedDocument, AppError> {
    let (had_bom, body) = match bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        Some(rest) => (true, rest),
        None => (false, bytes),
    };

    let text = std::str::from_utf8(body).map_err(|_| {
        AppError::new(
            ErrorCode::DecodeError,
            "文件不是有效的 UTF-8 文本，无法按预期编码解码",
        )
    })?;

    let eol = detect_eol(text);
    let content = normalise_to_lf(text);

    Ok(DecodedDocument {
        content,
        eol,
        had_bom,
        hash: sha256_hex(bytes),
    })
}

/// First line ending encountered decides the file style.
fn detect_eol(text: &str) -> Eol {
    let bytes = text.as_bytes();
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'\r' => {
                if bytes.get(index + 1) == Some(&b'\n') {
                    return Eol::Crlf;
                }
                return Eol::Lf;
            }
            b'\n' => return Eol::Lf,
            _ => index += 1,
        }
    }
    Eol::Lf
}

fn normalise_to_lf(text: &str) -> String {
    if !text.contains('\r') {
        return text.to_string();
    }
    text.replace("\r\n", "\n").replace('\r', "\n")
}

/// Encode text for disk, restoring the original BOM and line-ending style.
pub fn encode_text(content: &str, eol: Eol, had_bom: bool) -> Vec<u8> {
    let normalised = normalise_to_lf(content);
    let body = match eol {
        Eol::Lf => normalised,
        Eol::Crlf => normalised.replace('\n', "\r\n"),
    };
    let mut bytes = Vec::with_capacity(body.len() + 3);
    if had_bom {
        bytes.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    }
    bytes.extend_from_slice(body.as_bytes());
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_bom_and_reports_it() {
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(b"# hi\n");
        let doc = decode_bytes(&bytes).unwrap();
        assert!(doc.had_bom);
        assert_eq!(doc.content, "# hi\n");
        assert_eq!(doc.eol, Eol::Lf);
    }

    #[test]
    fn detects_crlf_first() {
        let doc = decode_bytes(b"a\r\nb\n").unwrap();
        assert_eq!(doc.eol, Eol::Crlf);
        assert_eq!(doc.content, "a\nb\n");
    }

    #[test]
    fn rejects_invalid_utf8() {
        let err = decode_bytes(&[0xFF, 0xFE, 0x00]).unwrap_err();
        assert_eq!(err.code, ErrorCode::DecodeError);
    }

    #[test]
    fn encodes_bom_and_crlf() {
        let bytes = encode_text("a\nb\n", Eol::Crlf, true);
        assert_eq!(&bytes[..3], &[0xEF, 0xBB, 0xBF]);
        assert_eq!(&bytes[3..], b"a\r\nb\r\n");
    }
}
