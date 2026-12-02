mod common;

use common::Fixture;
use mdreader_lib::error::ErrorCode;
use mdreader_lib::security::path_guard::{
    display_path, ensure_markdown_extension, has_parent_dir, is_within, resolve_file_in_workspace,
};
use std::fs;
use std::path::Path;

#[test]
fn accepts_a_regular_document_inside_the_workspace() {
    let fixture = Fixture::new();
    let root = fixture.root();
    let document = fixture.write_str("guide/intro.md", "# 你好");
    let resolved = resolve_file_in_workspace(&root, &document.to_string_lossy()).unwrap();
    assert_eq!(resolved, fixture.canonical("guide/intro.md"));
    assert!(ensure_markdown_extension(&resolved).is_ok());
}

#[test]
fn rejects_parent_dir_components_even_inside_the_workspace() {
    let fixture = Fixture::new();
    let root = fixture.root();
    fixture.write_str("ok.md", "# ok");
    // Build the traversal path as display text (as the frontend would send it):
    // verbatim Windows paths treat `/` as a filename character, so using the
    // stripped display root is also the realistic input shape.
    let attack = format!("{}/sub/../ok.md", display_path(&root));
    let error = resolve_file_in_workspace(&root, &attack).unwrap_err();
    assert_eq!(error.code, ErrorCode::InvalidPath);
}

#[test]
fn rejects_relative_and_empty_paths() {
    let fixture = Fixture::new();
    let root = fixture.root();
    assert_eq!(
        resolve_file_in_workspace(&root, "").unwrap_err().code,
        ErrorCode::InvalidPath
    );
    assert_eq!(
        resolve_file_in_workspace(&root, "guide/intro.md")
            .unwrap_err()
            .code,
        ErrorCode::InvalidPath
    );
}

#[test]
fn rejects_paths_outside_the_workspace() {
    let inside = Fixture::new();
    let outside = Fixture::new();
    let outside_document = outside.write_str("secret.md", "# secret");
    let error =
        resolve_file_in_workspace(&inside.root(), &outside_document.to_string_lossy()).unwrap_err();
    assert_eq!(error.code, ErrorCode::OutsideWorkspace);
}

#[test]
fn rejects_sibling_directories_sharing_a_textual_prefix() {
    let base = Fixture::new();
    let workspace = base.mkdir("ws");
    let sibling = base.mkdir("ws-evil");
    fs::write(workspace.join("ok.md"), b"# ok").unwrap();
    let sibling_file = sibling.join("evil.md");
    fs::write(&sibling_file, b"# evil").unwrap();

    let root = fs::canonicalize(&workspace).unwrap();
    let error = resolve_file_in_workspace(&root, &sibling_file.to_string_lossy()).unwrap_err();
    assert_eq!(error.code, ErrorCode::OutsideWorkspace);
}

#[test]
fn rejects_directories_and_missing_targets() {
    let fixture = Fixture::new();
    let root = fixture.root();
    let directory = fixture.mkdir("notes");
    assert_eq!(
        resolve_file_in_workspace(&root, &directory.to_string_lossy())
            .unwrap_err()
            .code,
        ErrorCode::NotAFile
    );

    let missing = root.join("missing.md");
    assert_eq!(
        resolve_file_in_workspace(&root, &missing.to_string_lossy())
            .unwrap_err()
            .code,
        ErrorCode::NotFound
    );
}

#[test]
fn rejects_non_markdown_extensions() {
    let fixture = Fixture::new();
    let root = fixture.root();
    let html = fixture.write_str("page.html", "<h1>hi</h1>");
    let resolved = resolve_file_in_workspace(&root, &html.to_string_lossy()).unwrap();
    assert_eq!(
        ensure_markdown_extension(&resolved).unwrap_err().code,
        ErrorCode::UnsupportedMediaType
    );
    let upper = fixture.write_str("UPPER.MD", "# ok");
    let resolved = resolve_file_in_workspace(&root, &upper.to_string_lossy()).unwrap();
    assert!(ensure_markdown_extension(&resolved).is_ok());
}

#[cfg(windows)]
#[test]
fn rejects_symlinked_documents() {
    use std::os::windows::fs::symlink_file;

    let fixture = Fixture::new();
    let outside = Fixture::new();
    let root = fixture.root();
    let target = outside.write_str("target.md", "# target");
    let link_path = fixture.path().join("link.md");
    if symlink_file(&target, &link_path).is_err() {
        // Symbolic link creation requires developer mode or privileges.
        eprintln!("skipping: cannot create symlink in this environment");
        return;
    }
    let error = resolve_file_in_workspace(&root, &link_path.to_string_lossy()).unwrap_err();
    assert_eq!(error.code, ErrorCode::NotAFile);
}

#[test]
fn component_wise_containment_is_not_textual_prefixing() {
    let root = Path::new("workspace").join("notes");
    let inside = Path::new("workspace").join("notes").join("a.md");
    let sibling = Path::new("workspace").join("notes-evil").join("a.md");
    assert!(is_within(&root, &inside));
    assert!(!is_within(&root, &sibling));
    assert!(is_within(&root, &root));
}

#[test]
fn detects_parent_components() {
    assert!(has_parent_dir(Path::new("a/../b")));
    assert!(!has_parent_dir(Path::new("a/b/..hidden")));
}
