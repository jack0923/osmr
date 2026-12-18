import { useEffect } from "react";
import { Toaster, toast, toastVariants } from "@/components/ui";
import { dismissToast, useToastMessage } from "@/lib/toast";

const TOAST_DURATION = 2000;

/** 全局 toast 宿主:单例挂在 App 根,所有瞬态反馈经 `notify()` 进入。 */
export function ToastHost() {
  const message = useToastMessage();

  useEffect(() => {
    return () => {
      toast.dismiss("osmr-toast");
    };
  }, []);

  useEffect(() => {
    if (!message) {
      toast.dismiss("osmr-toast");
      return;
    }
    const action = message.action;
    const options = {
      id: "osmr-toast",
      duration: message.durationMs ?? TOAST_DURATION,
      classNames: { toast: toastVariants({ kind: message.kind }) },
      action: action
        ? {
            label: action.label,
            onClick: () => {
              dismissToast();
              action.onClick();
            },
          }
        : undefined,
      onAutoClose: () => dismissToast(),
      onDismiss: () => dismissToast(),
    };
    if (message.kind === "danger") {
      toast.error(message.message, options);
    } else {
      toast.success(message.message, options);
    }
  }, [message]);

  return <Toaster />;
}

export default ToastHost;
