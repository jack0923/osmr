//! 24 小时自动检查门控与应用级状态文件(design D2)。
//!
//! 状态单独存放于应用数据目录下的 `update-state.json`,沿用"原子写 +
//! 损坏退化为空"的持久化模式:文件缺失、损坏或版本不符一律视为"从未检查"。
//! 仅自动检查受门控,手动检查不受限制。

use crate::error::{AppError, ErrorCode};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// 距上次检查(无论成败)满 24 小时才再次自动请求。
pub const CHECK_INTERVAL_MS: u64 = 24 * 60 * 60 * 1000;
/// 应用数据目录下的状态文件名。
pub const STATE_FILE_NAME: &str = "update-state.json";

const STATE_VERSION: u32 = 1;

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateStateFile {
    #[serde(default)]
    version: u32,
    #[serde(default)]
    last_check_at: u64,
}

/// 门控判定:从未检查、或距上次检查已满 24 小时即到期。
pub fn is_due(last_check_at: Option<u64>, now_ms: u64) -> bool {
    match last_check_at {
        None => true,
        Some(last) => now_ms.saturating_sub(last) >= CHECK_INTERVAL_MS,
    }
}

/// 更新状态文件的读取与原子写入;同进程内由单一 Mutex 串行保护。
pub struct UpdateGate {
    path: PathBuf,
    guard: Mutex<()>,
}

impl UpdateGate {
    pub fn at(path: impl Into<PathBuf>) -> Self {
        Self {
            path: path.into(),
            guard: Mutex::new(()),
        }
    }

    /// 上次检查时间(毫秒);文件缺失、损坏或版本不符时为 None。
    pub fn last_check_at(&self) -> Option<u64> {
        let _guard = self.guard.lock().expect("update gate lock poisoned");
        read_state(&self.path).map(|state| state.last_check_at)
    }

    /// 记录一次检查尝试(无论成败),原子写。
    pub fn record_check(&self, now_ms: u64) -> Result<(), AppError> {
        let _guard = self.guard.lock().expect("update gate lock poisoned");
        let mut state = read_state(&self.path).unwrap_or_default();
        state.last_check_at = now_ms;
        write_state(&self.path, &mut state)
    }
}

fn read_state(path: &Path) -> Option<UpdateStateFile> {
    let bytes = fs::read(path).ok()?;
    let state: UpdateStateFile = serde_json::from_slice(&bytes).ok()?;
    (state.version == STATE_VERSION).then_some(state)
}

fn write_state(path: &Path, state: &mut UpdateStateFile) -> Result<(), AppError> {
    state.version = STATE_VERSION;
    let bytes = serde_json::to_vec_pretty(state).expect("update state serializes");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(write_error)?;
    }
    let temp = {
        let mut name = path.file_name().unwrap_or_default().to_os_string();
        name.push(".tmp");
        path.with_file_name(name)
    };
    fs::write(&temp, &bytes).map_err(write_error)?;
    fs::rename(&temp, path).map_err(write_error)?;
    Ok(())
}

fn write_error(err: io::Error) -> AppError {
    AppError::new(
        ErrorCode::StoreWriteFailed,
        format!("更新状态写入失败：{err}"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_gate() -> (tempfile::TempDir, UpdateGate) {
        let dir = tempfile::tempdir().expect("temp dir");
        let gate = UpdateGate::at(dir.path().join(STATE_FILE_NAME));
        (dir, gate)
    }

    #[test]
    fn first_launch_is_due() {
        let (_, gate) = temp_gate();
        assert_eq!(gate.last_check_at(), None);
        assert!(is_due(None, 1_000));
    }

    #[test]
    fn checks_are_gated_for_24_hours() {
        let now = 10 * CHECK_INTERVAL_MS;
        assert!(!is_due(Some(now), now), "same instant");
        assert!(!is_due(Some(now - CHECK_INTERVAL_MS + 1), now), "1ms early");
        assert!(is_due(Some(now - CHECK_INTERVAL_MS), now), "exactly 24h");
        assert!(is_due(Some(now - CHECK_INTERVAL_MS * 2), now), "older");
    }

    #[test]
    fn a_backwards_clock_does_not_trigger_checks() {
        assert!(!is_due(Some(5_000), 1_000));
    }

    #[test]
    fn record_roundtrips_across_reopen() {
        let (dir, gate) = temp_gate();
        gate.record_check(42).expect("record");
        assert_eq!(gate.last_check_at(), Some(42));

        let reopened = UpdateGate::at(dir.path().join(STATE_FILE_NAME));
        assert_eq!(reopened.last_check_at(), Some(42));
    }

    #[test]
    fn corrupt_state_reads_as_never_checked_and_recovers() {
        let (dir, gate) = temp_gate();
        fs::write(dir.path().join(STATE_FILE_NAME), "{not json").expect("write");
        assert_eq!(gate.last_check_at(), None);
        assert!(is_due(gate.last_check_at(), 1_000));

        gate.record_check(7).expect("record recovers");
        assert_eq!(gate.last_check_at(), Some(7));
    }

    #[test]
    fn wrong_version_reads_as_never_checked() {
        let (dir, gate) = temp_gate();
        fs::write(
            dir.path().join(STATE_FILE_NAME),
            serde_json::to_vec(&serde_json::json!({
                "version": 2,
                "lastCheckAt": 99
            }))
            .expect("json"),
        )
        .expect("write");
        assert_eq!(gate.last_check_at(), None);
    }
}
