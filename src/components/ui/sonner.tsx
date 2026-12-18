/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import {
  Toaster as SonnerToaster,
  toast as sonnerToast,
  type ToasterProps,
} from "sonner";
import { cva } from "class-variance-authority";
import { buttonVariants } from "./button";

export const toastVariants = cva("toast", {
  variants: {
    kind: {
      success: "toast-success",
      danger: "toast-danger",
    },
  },
  defaultVariants: {
    kind: "success",
  },
});

export const toast = sonnerToast;

function Toaster({ style, toastOptions, ...props }: ToasterProps) {
  const mergedStyle = {
    "--width":
      "min(var(--toast-max-width), calc(100vw - var(--toast-viewport-inset)))",
    "--gap": "var(--toast-gap)",
    ...style,
  } as React.CSSProperties;

  const mergedToastOptions = {
    ...toastOptions,
    classNames: {
      toast: "toast",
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
      {...props}
      style={mergedStyle}
      toastOptions={mergedToastOptions}
    />
  );
}

export { Toaster };
