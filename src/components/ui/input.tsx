/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const inputVariants = cva(
  "w-full control-height px-2 rounded-control border border-input bg-card text-text text-form placeholder:text-text-muted focus-visible:border-line-strong focus-visible:outline-none disabled:bg-secondary disabled:text-text-muted disabled:cursor-default",
  {
    variants: {
      size: {
        default: "",
        compact: "px-2",
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
);

function Input({
  className,
  type = "text",
  size,
  ...props
}: React.ComponentProps<"input"> & VariantProps<typeof inputVariants>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(inputVariants({ size }), className)}
      {...props}
    />
  );
}

export { Input, inputVariants };
