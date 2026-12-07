//! Integration tests for content-kind handling in `read_document` and the
//! Markdown-only edit boundary.

mod common;

use common::Fixture;
use mdreader_lib::commands::document::{begin_edit_impl, read_document_impl};
use mdreader_lib::commands::workspace::open_workspace_impl;
use mdreader_lib::error::ErrorCode;
use mdreader_lib::state::AppState;

fn setup(relative: &str, contents: &str) -> (Fixture, AppState) {
    let fixture = Fixture::new();
    fixture.write_str(relative, contents);
    let state = AppState::default();
    open_workspace_impl(&state, common::shared_store(), fixture.root_string()).unwrap();
    (fixture, state)
}

#[test]
fn read_yaml_returns_kind_yaml() {
    let (fixture, state) = setup("openspec/config.yaml", "schema: spec-driven\n");
    let document = read_document_impl(
        &state,
        fixture
            .canonical("openspec/config.yaml")
            .to_string_lossy()
            .to_string(),
    )
    .unwrap();
    assert_eq!(document.kind, "yaml");
    assert_eq!(document.content, "schema: spec-driven\n");
}

#[test]
fn read_markdown_returns_kind_markdown() {
    let (fixture, state) = setup("doc.md", "# hello\n");
    let document = read_document_impl(
        &state,
        fixture.canonical("doc.md").to_string_lossy().to_string(),
    )
    .unwrap();
    assert_eq!(document.kind, "markdown");
    assert_eq!(document.content, "# hello\n");
}

#[test]
fn read_unsupported_extension_is_rejected() {
    let (fixture, state) = setup("page.txt", "hello");
    let error = read_document_impl(
        &state,
        fixture.canonical("page.txt").to_string_lossy().to_string(),
    )
    .unwrap_err();
    assert_eq!(error.code, ErrorCode::UnsupportedMediaType);
}

#[test]
fn begin_edit_is_rejected_for_yaml() {
    let (fixture, state) = setup("config.yml", "key: value\n");
    let document = read_document_impl(
        &state,
        fixture
            .canonical("config.yml")
            .to_string_lossy()
            .to_string(),
    )
    .unwrap();
    let error = begin_edit_impl(&state, document.path, document.hash).unwrap_err();
    assert_eq!(error.code, ErrorCode::UnsupportedMediaType);
}

#[test]
fn begin_edit_remains_available_for_markdown() {
    let (fixture, state) = setup("doc.md", "# hello\n");
    let document = read_document_impl(
        &state,
        fixture.canonical("doc.md").to_string_lossy().to_string(),
    )
    .unwrap();
    let session = begin_edit_impl(&state, document.path, document.hash).unwrap();
    assert!(!session.session_id.is_empty());
}
