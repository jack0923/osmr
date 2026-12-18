import {
  Alert,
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
        {error ? (
          <Alert variant="destructive" role="alert" className="mb-2.5">
            {error}
          </Alert>
        ) : null}
        <AlertDialogFooter>
          <Button
            variant="default"
            onClick={onSave}
            disabled={busy}
            autoFocus
          >
            保存
          </Button>
          <Button variant="destructive" onClick={onDiscard} disabled={busy}>
            放弃修改
          </Button>
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            取消
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default UnsavedChangesDialog;
