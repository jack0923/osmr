/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

function Tabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn(className)}
      {...props}
    />
  );
}

const tabsListVariants = cva("", {
  variants: {
    variant: {
      default: "sticky top-0 flex flex-col gap-0.5 py-0.5",
      bookmark: "reading-tablist",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

const tabsTriggerVariants = cva("", {
  variants: {
    variant: {
      default:
        "flex items-center gap-2 rounded-icon border-0 bg-transparent px-2.5 control-height text-tab text-left whitespace-nowrap text-text-soft cursor-pointer hover:bg-surface-raised data-[state=active]:bg-primary-soft data-[state=active]:text-primary-strong data-[state=active]:font-semibold data-[state=active]:shadow-tab-active",
      bookmark:
        "bookmark-size justify-center rounded-full border-0 bg-transparent cursor-pointer font-normal text-text-muted hover:bg-transparent hover:text-text data-[state=active]:bg-secondary data-[state=active]:text-text",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

const tabsContentVariants = cva("min-w-0");

function TabsList({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger> &
  VariantProps<typeof tabsTriggerVariants>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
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
