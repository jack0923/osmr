#![allow(dead_code)]

use std::fs;
use std::path::{Path, PathBuf};
use tempfile::TempDir;

/// A throwaway workspace directory for integration tests.
pub struct Fixture {
    dir: TempDir,
}

impl Default for Fixture {
    fn default() -> Self {
        Self::new()
    }
}

impl Fixture {
    pub fn new() -> Self {
        let dir = tempfile::Builder::new()
            .prefix("mdreader-ws")
            .tempdir()
            .expect("create temp workspace");
        Self { dir }
    }

    pub fn path(&self) -> &Path {
        self.dir.path()
    }

    /// Canonicalized root, matching what the backend stores.
    pub fn root(&self) -> PathBuf {
        fs::canonicalize(self.dir.path()).expect("canonicalize workspace root")
    }

    pub fn root_string(&self) -> String {
        self.root().to_string_lossy().to_string()
    }

    pub fn write(&self, relative: &str, bytes: impl AsRef<[u8]>) -> PathBuf {
        let path = self.dir.path().join(relative);
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("create parent directory");
        }
        fs::write(&path, bytes).expect("write fixture file");
        path
    }

    pub fn write_str(&self, relative: &str, text: &str) -> PathBuf {
        self.write(relative, text.as_bytes())
    }

    pub fn mkdir(&self, relative: &str) -> PathBuf {
        let path = self.dir.path().join(relative);
        fs::create_dir_all(&path).expect("create fixture directory");
        path
    }

    pub fn canonical(&self, relative: &str) -> PathBuf {
        fs::canonicalize(self.dir.path().join(relative)).expect("canonicalize fixture path")
    }
}
