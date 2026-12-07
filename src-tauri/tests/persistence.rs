//! Workspace persistence integration tests: the real store on a temp app
//! data directory plus the real `open_workspace_impl` lifecycle.

mod common;

use common::Fixture;
use mdreader_lib::commands::persistence::{
    workspace_data_get_impl, workspace_data_set_impl, workspace_registry_impl,
    workspace_registry_remove_impl,
};
use mdreader_lib::commands::workspace::open_workspace_impl;
use mdreader_lib::error::ErrorCode;
use mdreader_lib::persistence::{PersistenceStore, SCAN_EXCLUDE_NAMESPACE};
use mdreader_lib::state::AppState;
use serde_json::json;

fn open(state: &AppState, store: &PersistenceStore, path: String) {
    open_workspace_impl(state, store, path).expect("open workspace");
}

#[test]
fn opening_a_workspace_registers_it_at_the_front() {
    let (_, store) = common::temp_store();
    let fixture_a = Fixture::new();
    let fixture_b = Fixture::new();
    let state = AppState::default();

    open(&state, &store, fixture_a.root_string());
    open(&state, &store, fixture_b.root_string());

    let entries = store.read_registry();
    assert_eq!(entries[0].display_path, fixture_b.root_string());
    assert_eq!(entries[1].display_path, fixture_a.root_string());
    assert_eq!(
        entries[0].key,
        PersistenceStore::derive_key(&fixture_b.root())
    );
}

#[test]
fn a_failed_open_leaves_the_registry_untouched() {
    let (_, store) = common::temp_store();
    let fixture = Fixture::new();
    let state = AppState::default();
    open(&state, &store, fixture.root_string());
    let before = store.read_registry();

    let err = open_workspace_impl(
        &state,
        &store,
        fixture
            .path()
            .join("missing-subdir")
            .to_string_lossy()
            .to_string(),
    )
    .unwrap_err();
    assert_eq!(err.code, ErrorCode::NotADirectory);
    assert_eq!(store.read_registry(), before);
}

#[test]
fn registry_and_data_survive_a_restart_simulated_by_a_reopened_store() {
    let (dir, store) = common::temp_store();
    let fixture = Fixture::new();
    let state = AppState::default();
    open(&state, &store, fixture.root_string());
    workspace_data_set_impl(&state, &store, "note".into(), json!({"v": 1})).unwrap();

    // "重启":全新的状态与存储实例,指向同一个数据目录。
    let reopened = PersistenceStore::at(dir.path().to_path_buf());
    let fresh_state = AppState::default();
    assert_eq!(reopened.read_registry().len(), 1);
    open(&fresh_state, &reopened, fixture.root_string());
    assert_eq!(
        workspace_data_get_impl(&fresh_state, &reopened, "note".into()).unwrap(),
        Some(json!({"v": 1}))
    );
}

#[test]
fn data_reads_and_writes_are_isolated_per_workspace() {
    let (_, store) = common::temp_store();
    let fixture_a = Fixture::new();
    let fixture_b = Fixture::new();
    let state = AppState::default();

    open(&state, &store, fixture_a.root_string());
    workspace_data_set_impl(&state, &store, "note".into(), json!("from-a")).unwrap();

    open(&state, &store, fixture_b.root_string());
    assert_eq!(
        workspace_data_get_impl(&state, &store, "note".into()).unwrap(),
        None
    );
    workspace_data_set_impl(&state, &store, "note".into(), json!("from-b")).unwrap();

    open(&state, &store, fixture_a.root_string());
    assert_eq!(
        workspace_data_get_impl(&state, &store, "note".into()).unwrap(),
        Some(json!("from-a"))
    );
}

#[test]
fn data_commands_require_an_open_workspace() {
    let (_, store) = common::temp_store();
    let state = AppState::default();

    let err = workspace_data_get_impl(&state, &store, "note".into()).unwrap_err();
    assert_eq!(err.code, ErrorCode::NoWorkspace);
    let err = workspace_data_set_impl(&state, &store, "note".into(), json!("x")).unwrap_err();
    assert_eq!(err.code, ErrorCode::NoWorkspace);
}

#[test]
fn removing_an_entry_deletes_registry_row_and_data_file() {
    let (dir, store) = common::temp_store();
    let fixture = Fixture::new();
    let state = AppState::default();
    open(&state, &store, fixture.root_string());
    workspace_data_set_impl(&state, &store, "note".into(), json!("x")).unwrap();
    let key = PersistenceStore::derive_key(&fixture.root());

    workspace_registry_remove_impl(&store, key.clone()).unwrap();

    assert!(store.read_registry().is_empty());
    assert!(
        !dir.path()
            .join("workspaces")
            .join(&key)
            .join("data.json")
            .exists()
    );
}

#[test]
fn registry_marks_entries_whose_path_is_gone() {
    let (_, store) = common::temp_store();
    let fixture = Fixture::new();
    let state = AppState::default();
    open(&state, &store, fixture.root_string());
    assert!(workspace_registry_impl(&store).entries[0].available);

    std::fs::remove_dir_all(fixture.path()).expect("remove workspace dir");
    assert!(!workspace_registry_impl(&store).entries[0].available);
}

#[test]
fn scan_exclude_resolution_uses_record_else_presets() {
    let (_, store) = common::temp_store();
    let fixture = Fixture::new();
    let state = AppState::default();

    open(&state, &store, fixture.root_string());
    let presets = state
        .scan_exclude
        .lock()
        .expect("scan exclude lock")
        .clone();
    assert_eq!(presets.len(), 5);

    // 另一工作区先写好项目级记录,再打开。
    let fixture_record = Fixture::new();
    let key = PersistenceStore::derive_key(&fixture_record.root());
    store
        .workspace_data_set(
            &key,
            SCAN_EXCLUDE_NAMESPACE,
            json!({"version": 1, "patterns": ["(^|/)target(/|$)"]}),
        )
        .unwrap();
    open(&state, &store, fixture_record.root_string());
    assert_eq!(
        *state.scan_exclude.lock().expect("scan exclude lock"),
        vec!["(^|/)target(/|$)"]
    );
}
