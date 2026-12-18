/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-full",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground",
        secondary: "bg-secondary text-secondary-foreground",
        destructive: "bg-destructive text-destructive-foreground",
        outline: "border border-line text-text",
        primary: "bg-primary-soft text-primary-strong",
        "primary-outline":
          "border badge-primary-border bg-primary-soft text-primary-strong",
        notice: "bg-notice-soft text-notice",
        "notice-outline": "border badge-notice-border bg-notice-soft text-notice",
        warning: "bg-notice-soft text-notice",
      },
      size: {
        default: "badge-size-default",
        sm: "badge-size-sm",
        xs: "badge-size-xs",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Badge({
  className,
  variant,
  size,
  dot = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & {
    dot?: boolean;
  }) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant, size }), dot && "badge-dot", className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
