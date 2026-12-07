import { useEffect, useState } from "react";
import * as Toast from "@radix-ui/react-toast";
import { dismissToast, useToastMessage } from "../lib/toast";

const TOAST_DURATION = 2000;

/** 全局 toast 宿主:单例挂在 App 根,所有瞬态反馈经 `notify()` 进入。 */
export function ToastHost() {
  const message = useToastMessage();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(message !== null);
  }, [message]);

  return (
    <Toast.Provider duration={TOAST_DURATION}>
      {message ? (
        <Toast.Root
          key={message.id}
          type="background"
          open={open}
          className={`toast toast-${message.kind}`}
          onOpenChange={(next) => {
            if (!next) dismissToast();
          }}
        >
          <Toast.Description className="toast-message">
            {message.message}
          </Toast.Description>
        </Toast.Root>
      ) : null}
      <Toast.Viewport className="toast-viewport" aria-label="通知" />
    </Toast.Provider>
  );
}

export default ToastHost;