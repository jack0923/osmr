/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const textareaVariants = cva(
  "w-full border border-input text-text placeholder:text-text-muted focus-visible:border-line-strong disabled:bg-secondary disabled:text-text-muted disabled:cursor-default",
  {
    variants: {
      size: {
        default:
          "textarea-min-height rounded-control bg-card px-2 py-1.5 type-form",
        chat: "textarea-chat rounded-control bg-background",
      },
    },
    defaultVariants: {
      size: "default",
    },
  },
);

function Textarea({
  className,
  size,
  ...props
}: React.ComponentProps<"textarea"> & VariantProps<typeof textareaVariants>) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(textareaVariants({ size }), className)}
      {...props}
    />
  );
}

export { Textarea, textareaVariants };
