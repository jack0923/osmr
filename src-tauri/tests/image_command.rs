mod common;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD as BASE64;
use common::Fixture;
use mdreader_lib::commands::image::{MAX_IMAGE_BYTES, read_image_relative};
use mdreader_lib::error::ErrorCode;
use std::fs;

const PNG_BYTES: &[u8] = b"\x89PNG\r\n\x1a\nfake-image-bytes";

#[test]
fn returns_mime_and_base64_for_a_valid_image() {
    let fixture = Fixture::new();
    fixture.write("assets/pic.png", PNG_BYTES);
    let image = read_image_relative(&fixture.root(), "assets/pic.png").unwrap();
    assert_eq!(image.mime, "image/png");
    assert_eq!(image.size_bytes, PNG_BYTES.len() as u64);
    assert_eq!(BASE64.decode(&image.data_base64).unwrap(), PNG_BYTES);
}

#[test]
fn maps_all_whitelisted_extensions() {
    let fixture = Fixture::new();
    let cases = [
        ("a.PNG", "image/png"),
        ("a.jpg", "image/jpeg"),
        ("a.jpeg", "image/jpeg"),
        ("a.gif", "image/gif"),
        ("a.webp", "image/webp"),
        ("a.bmp", "image/bmp"),
        ("a.ico", "image/x-icon"),
        ("a.avif", "image/avif"),
        ("a.svg", "image/svg+xml"),
    ];
    for (name, expected) in cases {
        fixture.write(name, b"x");
        let image = read_image_relative(&fixture.root(), name).unwrap();
        assert_eq!(image.mime, expected, "case {name}");
    }
}

#[test]
fn rejects_absolute_paths_and_parent_traversal() {
    let fixture = Fixture::new();
    fixture.write("assets/pic.png", PNG_BYTES);
    assert_eq!(
        read_image_relative(&fixture.root(), r"C:\Windows\win.ini")
            .unwrap_err()
            .code,
        ErrorCode::InvalidPath
    );
    assert_eq!(
        read_image_relative(&fixture.root(), "assets/../../escape.png")
            .unwrap_err()
            .code,
        ErrorCode::InvalidPath
    );
    assert_eq!(
        read_image_relative(&fixture.root(), "/assets/pic.png")
            .unwrap_err()
            .code,
        ErrorCode::InvalidPath
    );
}

#[test]
fn rejects_non_image_extensions_and_missing_files() {
    let fixture = Fixture::new();
    fixture.write("notes.txt", b"text");
    assert_eq!(
        read_image_relative(&fixture.root(), "notes.txt")
            .unwrap_err()
            .code,
        ErrorCode::UnsupportedMediaType
    );
    assert_eq!(
        read_image_relative(&fixture.root(), "missing.png")
            .unwrap_err()
            .code,
        ErrorCode::NotFound
    );
}

#[test]
fn rejects_images_over_32_mib() {
    let fixture = Fixture::new();
    let path = fixture.path().join("huge.png");
    fs::write(&path, b"").unwrap();
    let file = fs::OpenOptions::new().write(true).open(&path).unwrap();
    file.set_len(MAX_IMAGE_BYTES + 1).unwrap();
    drop(file);

    let error = read_image_relative(&fixture.root(), "huge.png").unwrap_err();
    assert_eq!(error.code, ErrorCode::FileTooLarge);
}

#[test]
fn rejects_directories() {
    let fixture = Fixture::new();
    fixture.mkdir("assets.png");
    assert_eq!(
        read_image_relative(&fixture.root(), "assets.png")
            .unwrap_err()
            .code,
        ErrorCode::NotAFile
    );
}

#[cfg(windows)]
#[test]
fn rejects_symlinked_images() {
    use std::os::windows::fs::symlink_file;

    let fixture = Fixture::new();
    let outside = Fixture::new();
    fixture.mkdir("assets");
    let target = outside.write("outside.png", PNG_BYTES);
    let link = fixture.path().join("assets").join("link.png");
    if symlink_file(&target, &link).is_err() {
        eprintln!("skipping: cannot create symlink in this environment");
        return;
    }
    let error = read_image_relative(&fixture.root(), "assets/link.png").unwrap_err();
    assert!(
        error.code == ErrorCode::OutsideWorkspace || error.code == ErrorCode::NotAFile,
        "unexpected error: {error}"
    );
}

#[cfg(windows)]
#[test]
fn rejects_symlinks_pointing_inside_the_workspace() {
    use std::os::windows::fs::symlink_file;

    let fixture = Fixture::new();
    fixture.write("assets/real.png", PNG_BYTES);
    let target = fixture.path().join("assets").join("real.png");
    let link = fixture.path().join("assets").join("alias.png");
    if symlink_file(&target, &link).is_err() {
        eprintln!("skipping: cannot create symlink in this environment");
        return;
    }
    assert_eq!(
        read_image_relative(&fixture.root(), "assets/alias.png")
            .unwrap_err()
            .code,
        ErrorCode::NotAFile
    );
}
