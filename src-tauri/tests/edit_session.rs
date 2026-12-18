mod common;

use common::Fixture;
use osmr_lib::commands::document::{
    DocumentContent, begin_edit_impl, end_edit_impl, read_document_impl, save_document_impl,
};
use osmr_lib::commands::workspace::open_workspace_impl;
use osmr_lib::encoding::Eol;
use osmr_lib::error::ErrorCode;
use osmr_lib::state::AppState;

fn setup(contents: &[u8]) -> (Fixture, AppState, DocumentContent) {
    let fixture = Fixture::new();
    fixture.write("doc.md", contents);
    let state = AppState::default();
    open_workspace_impl(&state, common::shared_store(), fixture.root_string()).unwrap();
    let document = read_document_impl(
        &state,
        fixture.canonical("doc.md").to_string_lossy().to_string(),
    )
    .unwrap();
    (fixture, state, document)
}

#[test]
fn begin_edit_requires_an_open_workspace() {
    let state = AppState::default();
    let error =
        begin_edit_impl(&state, "D:\\notes\\doc.md".to_string(), "hash".to_string()).unwrap_err();
    assert_eq!(error.code, ErrorCode::NoWorkspace);
}

#[test]
fn begin_edit_records_encoding_and_creates_one_session() {
    let mut bytes = vec![0xEF, 0xBB, 0xBF];
    bytes.extend_from_slice(b"# hi\r\n");
    let (fixture, state, document) = setup(&bytes);

    let session = begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap();
    assert_eq!(session.eol, Eol::Crlf);
    assert!(session.had_bom);
    assert!(!session.session_id.is_empty());

    let stored = state.edit_session.lock().unwrap().clone().unwrap();
    assert_eq!(stored.document_path, fixture.canonical("doc.md"));
    assert_eq!(stored.base_hash, document.hash);
    assert!(stored.created_at > 0);
}

#[test]
fn begin_edit_detects_disk_changes_before_granting_a_session() {
    let (fixture, state, document) = setup(b"# hi\n");
    fixture.write("doc.md", b"# changed externally\n");

    let error = begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap_err();
    assert_eq!(error.code, ErrorCode::Conflict);
    assert!(state.edit_session.lock().unwrap().is_none());
}

#[test]
fn only_one_document_can_be_edited_at_a_time() {
    let fixture = Fixture::new();
    fixture.write("a.md", b"# a\n");
    fixture.write("b.md", b"# b\n");
    let state = AppState::default();
    open_workspace_impl(&state, common::shared_store(), fixture.root_string()).unwrap();
    let a = read_document_impl(
        &state,
        fixture.canonical("a.md").to_string_lossy().to_string(),
    )
    .unwrap();
    let b = read_document_impl(
        &state,
        fixture.canonical("b.md").to_string_lossy().to_string(),
    )
    .unwrap();

    begin_edit_impl(&state, a.path.clone(), a.hash.clone()).unwrap();
    let error = begin_edit_impl(&state, b.path.clone(), b.hash.clone()).unwrap_err();
    assert_eq!(error.code, ErrorCode::EditSessionActive);
}

#[test]
fn active_session_takes_precedence_over_hash_conflict() {
    let (fixture, state, a) = setup(b"# a\n");
    fixture.write("b.md", b"# b\n");
    let b = read_document_impl(
        &state,
        fixture.canonical("b.md").to_string_lossy().to_string(),
    )
    .unwrap();

    let session = begin_edit_impl(&state, a.path.clone(), a.hash.clone()).unwrap();
    let error = begin_edit_impl(&state, b.path.clone(), "stale-hash".into()).unwrap_err();
    assert_eq!(error.code, ErrorCode::EditSessionActive);
    let stored = state.edit_session.lock().unwrap().clone().unwrap();
    assert_eq!(stored.session_id, session.session_id);
    assert_eq!(stored.document_path, fixture.canonical("doc.md"));
}

#[test]
fn save_without_a_session_is_rejected() {
    let (_fixture, state, _document) = setup(b"# hi\n");
    let error = save_document_impl(&state, "unknown".to_string(), "text".to_string()).unwrap_err();
    assert_eq!(error.code, ErrorCode::NoEditSession);
}

#[test]
fn save_with_a_mismatched_session_id_is_rejected() {
    let (_fixture, state, document) = setup(b"# hi\n");
    begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap();
    let error =
        save_document_impl(&state, "wrong-session".to_string(), "text".to_string()).unwrap_err();
    assert_eq!(error.code, ErrorCode::EditSessionMismatch);
}

#[test]
fn end_edit_is_idempotent_and_closes_write_access() {
    let (_fixture, state, document) = setup(b"# hi\n");
    end_edit_impl(&state, "unknown".to_string()).unwrap();

    let session = begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap();
    end_edit_impl(&state, session.session_id.clone()).unwrap();
    assert!(state.edit_session.lock().unwrap().is_none());
    end_edit_impl(&state, session.session_id.clone()).unwrap();

    let error =
        save_document_impl(&state, session.session_id, "# changed\n".to_string()).unwrap_err();
    assert_eq!(error.code, ErrorCode::NoEditSession);
}

#[test]
fn opening_a_new_workspace_clears_the_active_session() {
    let (fixture, state, document) = setup(b"# hi\n");
    begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap();
    assert!(state.edit_session.lock().unwrap().is_some());

    let other = Fixture::new();
    open_workspace_impl(&state, common::shared_store(), other.root_string()).unwrap();
    assert!(state.edit_session.lock().unwrap().is_none());
    assert!(fixture.path().exists());
}
