/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center gap-1.5 control-transition control-kbd disabled:opacity-45 disabled:cursor-default",
  {
    variants: {
      variant: {
        default:
          "rounded-control border border-input bg-card text-text type-control font-medium hover:bg-secondary hover:border-text-muted",
        primary:
          "rounded-control border border-primary bg-primary text-primary-foreground type-control font-medium hover:bg-primary-strong hover:border-primary-strong",
        danger:
          "rounded-control border border-destructive bg-transparent text-destructive type-control font-medium hover:bg-destructive-soft",
        ghost:
          "rounded-control border border-transparent bg-transparent text-text-soft type-control font-medium hover:bg-secondary hover:border-border",
        link:
          "border-0 bg-transparent text-primary type-label font-normal underline underline-offset-2 hover:text-primary-strong",
        path:
          "border-0 bg-transparent font-mono type-path font-normal text-text-muted hover:bg-transparent hover:text-text-soft hover:underline underline-offset-2",
        trigger:
          "rounded-control border border-input bg-card text-text font-normal hover:border-primary",
        row:
          "flex-1 min-w-0 justify-start gap-2.5 rounded-control border-0 bg-transparent text-left type-form font-normal text-text hover:border-transparent hover:bg-secondary",
      },
      size: {
        default: "control-height control-padding",
        inline: "p-0",
        icon: "icon-button-size icon-button-radius p-0 type-icon leading-none disabled:opacity-35",
        path:
          "block max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-left p-0 mt-0.5",
        trigger:
          "trigger-padding flex w-full items-center gap-2 text-left type-trigger",
        row: "row-button-focus h-auto p-2",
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
