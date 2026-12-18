/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const inputVariants = cva(
  "w-full border border-input bg-card type-form text-text placeholder:text-text-muted focus-visible:border-line-strong focus-visible:outline-none disabled:bg-secondary disabled:text-text-muted disabled:cursor-default",
  {
    variants: {
      size: {
        default: "rounded-control control-height px-2",
        compact: "rounded-control control-height px-2",
        find: "rounded-control control-height px-2.5 focus-visible:border-primary",
        picker: "field-control rounded-control h-auto border-line",
        search: "input-search-box w-auto self-stretch rounded-icon border-line",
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
}: Omit<React.ComponentProps<"input">, "size"> &
  VariantProps<typeof inputVariants>) {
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
