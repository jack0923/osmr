/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const alertVariants = cva("flex items-center justify-between gap-2.5", {
  variants: {
    variant: {
      default: "border border-line bg-card text-text",
      destructive: "border-destructive bg-destructive-soft text-destructive",
      notice: "border-notice bg-notice-soft text-notice",
      status: "text-text-muted",
    },
    size: {
      default: "alert-block",
      banner: "alert-banner gap-3",
      inline: "alert-inline bg-transparent",
      plain: "alert-plain bg-transparent",
      code: "alert-code",
      scan: "alert-scan justify-start gap-1.5 mx-3 mb-2 rounded-control",
    },
  },
  compoundVariants: [
    {
      variant: "status",
      size: "scan",
      className: "bg-primary-soft text-primary-strong",
    },
  ],
  defaultVariants: {
    variant: "default",
    size: "default",
  },
});

function Alert({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"div"> &
  VariantProps<typeof alertVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "div";
  return (
    <Comp
      data-slot="alert"
      className={cn(alertVariants({ variant, size }), className)}
      {...props}
    />
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn("font-semibold type-form", className)}
      {...props}
    />
  );
}

function AlertDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn("type-alert text-text-soft", className)}
      {...props}
    />
  );
}

export { Alert, alertVariants, AlertTitle, AlertDescription };
