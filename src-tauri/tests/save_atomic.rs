mod common;

use common::Fixture;
use mdreader_lib::commands::document::{
    DocumentContent, begin_edit_impl, read_document_impl, save_document_impl,
};
use mdreader_lib::commands::workspace::open_workspace_impl;
use mdreader_lib::encoding::sha256_hex;
use mdreader_lib::error::ErrorCode;
use mdreader_lib::state::AppState;
use std::fs;
use std::path::Path;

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

fn temporary_files(directory: &Path) -> Vec<String> {
    fs::read_dir(directory)
        .unwrap()
        .filter_map(|entry| {
            let name = entry.ok()?.file_name().to_string_lossy().to_string();
            name.starts_with(".mdreader-save-").then_some(name)
        })
        .collect()
}

#[test]
fn saves_content_atomically_and_updates_the_baseline_hash() {
    let (fixture, state, document) = setup(b"hello\n");
    let session = begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap();

    let saved = save_document_impl(
        &state,
        session.session_id.clone(),
        "hello world\n".to_string(),
    )
    .unwrap();

    assert_eq!(
        fs::read(fixture.path().join("doc.md")).unwrap(),
        b"hello world\n"
    );
    assert_eq!(saved.hash, sha256_hex(b"hello world\n"));
    assert_eq!(saved.size_bytes, 12);
    assert!(temporary_files(fixture.path()).is_empty());

    let stored = state.edit_session.lock().unwrap().clone().unwrap();
    assert_eq!(stored.base_hash, saved.hash);

    // The session remains usable for the next explicit save.
    save_document_impl(&state, session.session_id, "again\n".to_string()).unwrap();
    assert_eq!(fs::read(fixture.path().join("doc.md")).unwrap(), b"again\n");
}

#[test]
fn restores_bom_and_crlf_on_save() {
    let mut contents = vec![0xEF, 0xBB, 0xBF];
    contents.extend_from_slice(b"a\r\nb\r\n");
    let (fixture, state, document) = setup(&contents);
    assert_eq!(document.content, "a\nb\n");
    assert!(document.had_bom);
    assert_eq!(document.eol, mdreader_lib::encoding::Eol::Crlf);

    let session = begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap();
    save_document_impl(&state, session.session_id, "a\nc\n".to_string()).unwrap();

    let mut expected = vec![0xEF, 0xBB, 0xBF];
    expected.extend_from_slice(b"a\r\nc\r\n");
    assert_eq!(fs::read(fixture.path().join("doc.md")).unwrap(), expected);
}

#[test]
fn external_changes_block_the_save_and_leave_the_file_intact() {
    let (fixture, state, document) = setup(b"original\n");
    let session = begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap();

    fixture.write("doc.md", b"external change\n");
    let error = save_document_impl(&state, session.session_id.clone(), "my edit\n".to_string())
        .unwrap_err();

    assert_eq!(error.code, ErrorCode::Conflict);
    assert_eq!(
        fs::read(fixture.path().join("doc.md")).unwrap(),
        b"external change\n"
    );
    assert!(state.edit_session.lock().unwrap().is_some());
    assert!(temporary_files(fixture.path()).is_empty());
}

#[test]
fn a_deleted_file_fails_the_save_without_creating_a_stray_file() {
    let (fixture, state, document) = setup(b"original\n");
    let session = begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap();
    fs::remove_file(fixture.path().join("doc.md")).unwrap();

    let error =
        save_document_impl(&state, session.session_id, "my edit\n".to_string()).unwrap_err();
    assert_eq!(error.code, ErrorCode::NotFound);
    assert!(!fixture.path().join("doc.md").exists());
    assert!(temporary_files(fixture.path()).is_empty());
}

#[cfg(windows)]
#[test]
#[allow(clippy::permissions_set_readonly_false)] // Windows-only fixture cleanup.
fn a_locked_readonly_file_keeps_its_original_content() {
    let (fixture, state, document) = setup(b"original\n");
    let session = begin_edit_impl(&state, document.path.clone(), document.hash.clone()).unwrap();

    let path = fixture.path().join("doc.md");
    let mut permissions = fs::metadata(&path).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&path, permissions).unwrap();

    let result = save_document_impl(&state, session.session_id, "my edit\n".to_string());

    let mut cleanup_permissions = fs::metadata(&path).unwrap().permissions();
    cleanup_permissions.set_readonly(false);
    fs::set_permissions(&path, cleanup_permissions).unwrap();

    assert_eq!(result.unwrap_err().code, ErrorCode::IoError);
    assert_eq!(fs::read(&path).unwrap(), b"original\n");
    assert!(temporary_files(fixture.path()).is_empty());
}
