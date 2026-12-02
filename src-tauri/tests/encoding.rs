mod common;

use mdreader_lib::encoding::{
    Eol, MAX_DOCUMENT_BYTES, decode_bytes, encode_text, ensure_size_limit, sha256_hex,
};
use mdreader_lib::error::ErrorCode;

#[test]
fn strips_bom_and_reports_it() {
    let mut bytes = vec![0xEF, 0xBB, 0xBF];
    bytes.extend_from_slice("你好\n".as_bytes());
    let decoded = decode_bytes(&bytes).unwrap();
    assert!(decoded.had_bom);
    assert_eq!(decoded.content, "你好\n");
    assert_eq!(decoded.hash, sha256_hex(&bytes));
}

#[test]
fn detects_crlf_and_normalises_to_lf() {
    let decoded = decode_bytes(b"line1\r\nline2\nline3").unwrap();
    assert_eq!(decoded.eol, Eol::Crlf);
    assert_eq!(decoded.content, "line1\nline2\nline3");
}

#[test]
fn detects_lf_for_files_without_carriage_returns() {
    let decoded = decode_bytes(b"a\nb\n").unwrap();
    assert_eq!(decoded.eol, Eol::Lf);
}

#[test]
fn rejects_invalid_utf8() {
    let error = decode_bytes(&[0xFF, 0xFE, 0x00, 0x81]).unwrap_err();
    assert_eq!(error.code, ErrorCode::DecodeError);
}

#[test]
fn restores_bom_and_crlf_on_encode() {
    let bytes = encode_text("a\nb\n", Eol::Crlf, true);
    assert_eq!(&bytes[..3], &[0xEF, 0xBB, 0xBF]);
    assert_eq!(&bytes[3..], b"a\r\nb\r\n");
}

#[test]
fn normalises_mixed_line_endings_before_encoding() {
    let bytes = encode_text("a\r\nb\rc\n", Eol::Crlf, false);
    assert_eq!(bytes, b"a\r\nb\r\nc\r\n");
    let bytes = encode_text("a\r\nb\rc\n", Eol::Lf, false);
    assert_eq!(bytes, b"a\nb\nc\n");
}

#[test]
fn enforces_the_64_mib_document_limit() {
    assert!(ensure_size_limit(MAX_DOCUMENT_BYTES, MAX_DOCUMENT_BYTES).is_ok());
    let error = ensure_size_limit(MAX_DOCUMENT_BYTES + 1, MAX_DOCUMENT_BYTES).unwrap_err();
    assert_eq!(error.code, ErrorCode::FileTooLarge);
}

#[test]
fn hashes_bytes_deterministically() {
    assert_eq!(
        sha256_hex(b"abc"),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
}
