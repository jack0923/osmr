import { useEffect } from "react";

interface UnsavedChangesDialogProps {
  busy?: boolean;
  message?: string;
  error?: string | null;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}

/**
 * Confirmation before leaving a dirty document (FR-021). Offers save,
 * discard, or cancel; nothing is discarded silently.
 */
export function UnsavedChangesDialog({
  busy = false,
  message = "当前文档有未保存的修改。不要丢失这些修改吗？",
  error = null,
  onSave,
  onDiscard,
  onCancel,
}: UnsavedChangesDialogProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel]);

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsaved-title"
      >
        <h2 id="unsaved-title">未保存的修改</h2>
        <p>{message}</p>
        {error ? <p className="modal-error">{error}</p> : null}
        <div className="modal-actions">
          <button
            type="button"
            className="button primary"
            onClick={onSave}
            disabled={busy}
            autoFocus
          >
            保存
          </button>
          <button
            type="button"
            className="button danger"
            onClick={onDiscard}
            disabled={busy}
          >
            放弃修改
          </button>
          <button
            type="button"
            className="button"
            onClick={onCancel}
            disabled={busy}
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

export default UnsavedChangesDialog;
