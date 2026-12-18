/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import { Tabs as TabsPrimitive } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

function Tabs({
  className,
  orientation = "horizontal",
  layout = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root> & {
  layout?: "default" | "split";
}) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      data-orientation={orientation}
      data-layout={layout === "split" ? "split" : undefined}
      orientation={orientation}
      className={cn(
        "group/tabs flex flex-col gap-2 data-[orientation=horizontal]:flex-col",
        className,
      )}
      {...props}
    />
  );
}

const tabsListVariants = cva(
  "inline-flex w-fit items-center justify-center text-text-muted",
  {
    variants: {
      variant: {
        default: "sticky top-0 flex flex-col gap-0.5 py-0.5",
        bookmark:
          "mb-4 flex flex-none items-center justify-start gap-2 max-[980px]:mb-3 max-[980px]:gap-1.5",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

const tabsTriggerVariants = cva(
  "relative flex items-center gap-2 border-0 bg-transparent whitespace-nowrap cursor-pointer transition-colors outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "h-8 rounded-icon px-2.5 text-tab text-left text-text-soft hover:bg-surface-raised data-[state=active]:bg-primary-soft data-[state=active]:font-semibold data-[state=active]:text-primary-strong data-[state=active]:shadow-tab-active",
        bookmark:
          "h-9 min-w-18 justify-center rounded-full px-4 text-label leading-none font-normal tracking-wide text-text-muted hover:bg-transparent hover:text-text data-[state=active]:bg-secondary data-[state=active]:text-text max-[980px]:h-9 max-[980px]:min-w-17 max-[980px]:px-3.5",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

const tabsContentVariants = cva("min-w-0 outline-none");

function TabsList({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> &
  VariantProps<typeof tabsTriggerVariants>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      data-variant={variant}
      className={cn(tabsTriggerVariants({ variant }), className)}
      {...props}
    />
  );
}

function TabsContent({
  className,
  tabIndex = -1,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      tabIndex={tabIndex}
      className={cn(tabsContentVariants(), className)}
      {...props}
    />
  );
}

export {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  tabsListVariants,
  tabsTriggerVariants,
  tabsContentVariants,
};
