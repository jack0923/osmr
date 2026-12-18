/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { Collapsible as CollapsiblePrimitive } from "radix-ui";
import { ChevronDownIcon } from "lucide-react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

function Collapsible({
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Root>) {
  return <CollapsiblePrimitive.Root data-slot="collapsible" {...props} />;
}

const collapsibleTriggerVariants = cva(
  "flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent p-0 text-left",
  {
    variants: {
      variant: {
        default: "font-normal",
        strong: "font-semibold",
      },
      tone: {
        inherit: "",
        primary: "text-primary-strong",
      },
    },
    defaultVariants: {
      variant: "default",
      tone: "inherit",
    },
  },
);

function CollapsibleTrigger({
  className,
  variant,
  tone,
  children,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Trigger> &
  VariantProps<typeof collapsibleTriggerVariants>) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="collapsible-trigger"
      type="button"
      className={cn(collapsibleTriggerVariants({ variant, tone }), className)}
      {...props}
    >
      {children}
      <ChevronDownIcon
        data-slot="collapsible-chevron"
        className="size-4 shrink-0 transition-transform"
        aria-hidden="true"
      />
    </CollapsiblePrimitive.Trigger>
  );
}

function CollapsibleContent({
  className,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Content>) {
  return (
    <CollapsiblePrimitive.Content
      data-slot="collapsible-content"
      className={cn(className)}
      {...props}
    />
  );
}

export {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
  collapsibleTriggerVariants,
};
