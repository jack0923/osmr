import { useEffect } from "react";

interface ConflictDialogProps {
  message: string;
  onReload: () => void;
  onCancel: () => void;
}

/**
 * External-modification conflict (FR-020, SC-005). Saving has already been
 * blocked; the user may reload the disk version or cancel the save.
 */
export function ConflictDialog({
  message,
  onReload,
  onCancel,
}: ConflictDialogProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div className="modal-backdrop" role="presentation">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="conflict-title"
      >
        <h2 id="conflict-title">保存冲突</h2>
        <p>{message || "文件已被外部修改，保存被阻止。"}</p>
        <p className="modal-hint">
          磁盘上的外部修改未被覆盖。重新加载会丢弃当前未保存的修改；取消则停留在当前编辑状态。
        </p>
        <div className="modal-actions">
          <button
            type="button"
            className="button primary"
            onClick={onReload}
            autoFocus
          >
            重新加载磁盘版本
          </button>
          <button type="button" className="button" onClick={onCancel}>
            取消保存
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConflictDialog;
