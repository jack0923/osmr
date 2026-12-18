/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";
import { toggleVariants } from "./toggle";

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants> & {
    layout?: "default" | "segment";
  }
>({
  variant: "default",
  size: "default",
  layout: "default",
});

const toggleGroupVariants = cva("inline-flex w-fit items-center", {
  variants: {
    layout: {
      default: "gap-1",
      segment: "rounded-full border border-line bg-secondary p-0.5",
    },
  },
  defaultVariants: {
    layout: "default",
  },
});

function ToggleGroup({
  className,
  variant,
  size,
  layout = "default",
  children,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> &
  VariantProps<typeof toggleVariants> &
  VariantProps<typeof toggleGroupVariants>) {
  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      data-variant={variant ?? "default"}
      data-size={size ?? "default"}
      data-layout={layout}
      className={cn(toggleGroupVariants({ layout }), className)}
      {...props}
    >
      <ToggleGroupContext.Provider
        value={{
          variant: variant ?? "default",
          size: size ?? "default",
          layout: layout ?? "default",
        }}
      >
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive.Root>
  );
}

function ToggleGroupItem({
  className,
  children,
  variant,
  size,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> &
  VariantProps<typeof toggleVariants>) {
  const context = React.useContext(ToggleGroupContext);
  const resolvedVariant = variant ?? context.variant;
  const resolvedSize = size ?? context.size;
  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      data-variant={resolvedVariant}
      data-size={resolvedSize}
      data-layout={context.layout}
      className={cn(
        toggleVariants({ variant: resolvedVariant, size: resolvedSize }),
        context.layout === "segment" &&
          "h-auto min-w-0 rounded-full px-2.5 py-0.5 text-label leading-menu font-normal shadow-none hover:bg-transparent data-[state=on]:bg-card data-[state=on]:text-text data-[state=on]:shadow-xs",
        className,
      )}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive.Item>
  );
}

export { ToggleGroup, ToggleGroupItem, toggleGroupVariants };
