/* eslint-disable react-refresh/only-export-components */
import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cva } from "class-variance-authority";
import { cn } from "@/lib/utils";

const Tabs = TabsPrimitive.Root;

const tabsListVariants = cva(
  "sticky top-0 flex flex-col gap-0.5 py-0.5",
);

const tabsTriggerVariants = cva(
  "flex items-center gap-2 rounded-icon border-0 bg-transparent px-2.5 control-height text-tab text-left whitespace-nowrap text-text-soft cursor-pointer hover:bg-surface-raised data-[state=active]:bg-primary-soft data-[state=active]:text-primary-strong data-[state=active]:font-semibold data-[state=active]:shadow-tab-active",
);

const tabsContentVariants = cva("min-w-0");

function TabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      className={cn(tabsListVariants(), className)}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(tabsTriggerVariants(), className)}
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
