//! Window lifecycle helpers.
//!
//! Closing is intercepted by the frontend so it can prompt before discarding
//! unsaved edits. Tauri prevents the native close whenever a JS listener for
//! `tauri://close-requested` exists, and only the frontend can finish the
//! close. If the WebView2 process dies or hangs, that acknowledgement never
//! arrives and the window would be impossible to close. The watchdog below
//! detects that case and destroys the window from Rust instead.

use std::sync::atomic::{AtomicU64, Ordering};

/// Sequence of close requests/acknowledgements. A watchdog only force-closes
/// while the counter still equals the token it armed with.
pub struct CloseWatchdog {
    seq: AtomicU64,
}

impl CloseWatchdog {
    pub const fn new() -> Self {
        Self {
            seq: AtomicU64::new(0),
        }
    }

    /// Registers a new close request and returns the token for its watchdog.
    pub fn arm(&self) -> u64 {
        self.seq.fetch_add(1, Ordering::SeqCst).wrapping_add(1)
    }

    /// True when no frontend acknowledgement has arrived for `token`.
    pub fn is_pending(&self, token: u64) -> bool {
        self.seq.load(Ordering::SeqCst) == token
    }

    /// Called by the frontend as soon as it handles `tauri://close-requested`,
    /// proving the webview is alive. Invalidates any armed watchdog.
    pub fn acknowledge(&self) {
        self.seq.fetch_add(1, Ordering::SeqCst);
    }
}

impl Default for CloseWatchdog {
    fn default() -> Self {
        Self::new()
    }
}

/// Process-wide watchdog shared by the window event handler and the command.
pub static CLOSE_WATCHDOG: CloseWatchdog = CloseWatchdog::new();

#[tauri::command]
pub fn acknowledge_close_request() {
    CLOSE_WATCHDOG.acknowledge();
}

#[cfg(test)]
mod tests {
    use super::CloseWatchdog;

    #[test]
    fn armed_watchdog_pends_until_acknowledged() {
        let watchdog = CloseWatchdog::new();
        let token = watchdog.arm();
        assert!(watchdog.is_pending(token));
        watchdog.acknowledge();
        assert!(!watchdog.is_pending(token));
    }

    #[test]
    fn newer_request_invalidates_older_tokens() {
        let watchdog = CloseWatchdog::new();
        let first = watchdog.arm();
        let second = watchdog.arm();
        assert!(!watchdog.is_pending(first));
        assert!(watchdog.is_pending(second));
        watchdog.acknowledge();
        assert!(!watchdog.is_pending(second));
    }
}
