import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from "@/components/ui";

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
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>未保存的修改</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogDescription>{message}</AlertDialogDescription>
        {error ? <p className="dialog-error">{error}</p> : null}
        <AlertDialogFooter>
          <Button
            variant="primary"
            onClick={onSave}
            disabled={busy}
            autoFocus
          >
            保存
          </Button>
          <Button variant="danger" onClick={onDiscard} disabled={busy}>
            放弃修改
          </Button>
          <Button onClick={onCancel} disabled={busy}>
            取消
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default UnsavedChangesDialog;
