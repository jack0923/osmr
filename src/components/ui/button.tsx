/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center gap-1.5 control-transition disabled:opacity-45 disabled:cursor-default",
  {
    variants: {
      variant: {
        default:
          "rounded-control border border-input bg-card text-text text-control font-medium hover:bg-secondary hover:border-text-muted",
        primary:
          "rounded-control border border-primary bg-primary text-primary-foreground text-control font-medium hover:bg-primary-strong hover:border-primary-strong",
        danger:
          "rounded-control border border-destructive bg-transparent text-destructive text-control font-medium hover:bg-destructive-soft",
        ghost:
          "rounded-control border border-transparent bg-transparent text-text-soft text-control font-medium hover:bg-secondary hover:border-border",
        link:
          "border-0 bg-transparent text-primary text-label font-normal underline underline-offset-2 hover:text-primary-strong",
      },
      size: {
        default: "control-height control-padding",
        inline: "p-0",
        icon: "icon-button-size icon-button-radius p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
