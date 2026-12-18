import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
} from "@/components/ui";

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
  return (
    <AlertDialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>保存冲突</AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogDescription>
          {message || "文件已被外部修改，保存被阻止。"}
        </AlertDialogDescription>
        <p className="m-0 mb-2.5 text-dialog-hint text-text-muted">
          磁盘上的外部修改未被覆盖。重新加载会丢弃当前未保存的修改；取消则停留在当前编辑状态。
        </p>
        <AlertDialogFooter>
          <Button variant="default" onClick={onReload} autoFocus>
            重新加载磁盘版本
          </Button>
          <Button variant="outline" onClick={onCancel}>
            取消保存
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default ConflictDialog;
