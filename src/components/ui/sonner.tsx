/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import {
  Toaster as SonnerToaster,
  toast as sonnerToast,
  type ToasterProps,
} from "sonner";
import { cva } from "class-variance-authority";
import { buttonVariants } from "./button";

const toastBaseClass =
  "toast flex items-center gap-2 rounded-toast border border-line-strong bg-surface-raised text-text text-toast leading-toast shadow-panel toast-padding pointer-events-auto";

export const toastVariants = cva(toastBaseClass, {
  variants: {
    kind: {
      success: "toast-success",
      danger: "toast-danger toast-danger-border text-destructive",
    },
  },
  defaultVariants: {
    kind: "success",
  },
});

export const toast = sonnerToast;

function Toaster({
  style,
  toastOptions,
  icons,
  ...props
}: ToasterProps) {
  const mergedStyle = {
    "--width": "var(--toast-width)",
    "--gap": "var(--toast-gap)",
    ...style,
  } as React.CSSProperties;

  const mergedToastOptions = {
    unstyled: true,
    ...toastOptions,
    classNames: {
      toast: toastBaseClass,
      content: "flex items-center gap-2",
      title: "font-normal",
      actionButton: buttonVariants({ variant: "link", size: "inline" }),
      ...toastOptions?.classNames,
    },
  };

  return (
    <SonnerToaster
      theme="system"
      position="top-center"
      offset={{ top: "var(--toast-offset)" }}
      duration={2000}
      containerAriaLabel="通知"
      customAriaLabel="通知"
      icons={{ success: null, error: null, ...icons }}
      {...props}
      style={mergedStyle}
      toastOptions={mergedToastOptions}
    />
  );
}

export { Toaster };
