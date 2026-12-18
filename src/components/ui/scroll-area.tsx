import * as React from "react";
import { ScrollArea as ScrollAreaPrimitive } from "radix-ui";
import { cn } from "@/lib/utils";

type ScrollAreaProps = React.ComponentProps<typeof ScrollAreaPrimitive.Root> & {
  viewportRef?: React.Ref<HTMLDivElement>;
  viewportClassName?: string;
  viewportProps?: Omit<
    React.ComponentProps<typeof ScrollAreaPrimitive.Viewport>,
    "className" | "children"
  > & { "data-slot"?: string };
  scrollbarClassName?: string;
};

function ScrollBar({
  className,
  orientation = "vertical",
  ...props
}: React.ComponentProps<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>) {
  return (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      data-slot="scroll-area-scrollbar"
      orientation={orientation}
      className={cn(
        "flex touch-none p-px transition-colors select-none",
        orientation === "vertical" && "h-full w-2 border-l border-l-transparent",
        orientation === "horizontal" &&
          "h-2 flex-col border-t border-t-transparent",
        className,
      )}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb
        data-slot="scroll-area-thumb"
        className="relative flex-1 rounded-full bg-border"
      />
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  );
}

/**
 * 官方 ScrollArea 封装：ref 指向真实滚动 viewport，便于读取/恢复 scrollTop。
 * Viewport 内部包裹层的布局修正在 ui-theme.css 中统一声明。
 */
const ScrollArea = React.forwardRef<HTMLDivElement, ScrollAreaProps>(
  function ScrollArea(
    {
      className,
      children,
      type = "auto",
      viewportRef,
      viewportClassName,
      viewportProps,
      scrollbarClassName,
      ...props
    },
    ref,
  ) {
    return (
      <ScrollAreaPrimitive.Root
        data-slot="scroll-area"
        type={type}
        className={cn("relative overflow-hidden", className)}
        {...props}
      >
        <ScrollAreaPrimitive.Viewport
          data-slot="scroll-area-viewport"
          ref={viewportRef ?? ref}
          className={cn(
            "size-full outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            viewportClassName,
          )}
          {...viewportProps}
        >
          {children}
        </ScrollAreaPrimitive.Viewport>
        <ScrollBar className={scrollbarClassName} />
        <ScrollBar orientation="horizontal" className={scrollbarClassName} />
        <ScrollAreaPrimitive.Corner />
      </ScrollAreaPrimitive.Root>
    );
  },
);

export { ScrollArea, ScrollBar };
export type { ScrollAreaProps };
