import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "@/components/ui";
import { ChevronDown, ChevronRight } from "lucide-react";
import { copyText } from "../lib/clipboard";
import {
  TREE_INDENT_BASE,
  TREE_INDENT_STEP,
  TREE_ROW_HEIGHT,
} from "../lib/layout";
import { notify } from "../lib/toast";
import type { TreeRow, TreeNode } from "../lib/tree";

interface WorkspaceTreeProps {
  rows: TreeRow[];
  activeId: string | null;
  onToggle: (id: string) => void;
  onSelect: (node: TreeNode) => void;
}

async function copyRowName(node: TreeNode): Promise<void> {
  const copied = await copyText(node.name);
  notify({
    kind: copied ? "success" : "danger",
    message: copied ? "已复制" : "复制失败",
  });
}

interface TreeRowItemProps {
  row: TreeRow;
  activeId: string | null;
  size: number;
  start: number;
  onToggle: (id: string) => void;
  onSelect: (node: TreeNode) => void;
}

function TreeRowItem({
  row,
  activeId,
  size,
  start,
  onToggle,
  onSelect,
}: TreeRowItemProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const isDirectory = row.node.kind === "directory";
  const isActive = row.node.id === activeId;

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          ref={rowRef}
          role="treeitem"
          aria-level={row.depth + 1}
          aria-expanded={isDirectory ? row.expanded : undefined}
          aria-selected={isActive}
          tabIndex={0}
          className={[
            "flex h-7 cursor-pointer items-center gap-1.5 rounded-icon pr-2.5 text-control whitespace-nowrap select-none hover:bg-surface-raised",
            isDirectory ? "font-semibold text-text" : "text-text-soft",
            isActive
              ? "bg-primary-soft text-primary-strong shadow-tab-active hover:bg-primary-soft"
              : "",
          ]
            .filter(Boolean)
            .join(" ")}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: size,
            transform: `translateY(${start}px)`,
            paddingLeft: TREE_INDENT_BASE + row.depth * TREE_INDENT_STEP,
          }}
          onClick={() =>
            isDirectory ? onToggle(row.node.id) : onSelect(row.node)
          }
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              if (isDirectory) onToggle(row.node.id);
              else onSelect(row.node);
            }
          }}
        >
          <span
            className="flex w-3.5 flex-none items-center justify-center font-mono text-xs text-text-muted"
            aria-hidden="true"
          >
            {isDirectory ? (
              row.expanded ? (
                <ChevronDown className="size-3" />
              ) : (
                <ChevronRight className="size-3" />
              )
            ) : (
              "·"
            )}
          </span>
          <span
            className="overflow-hidden text-ellipsis"
            title={row.node.relativePath}
          >
            {row.node.name}
          </span>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent
        onCloseAutoFocus={(event) => {
          // 键盘打开或 Escape 关闭时,焦点回到被右键的行。
          event.preventDefault();
          rowRef.current?.focus();
        }}
      >
        <ContextMenuItem onSelect={() => void copyRowName(row.node)}>
          {isDirectory ? "复制目录名" : "复制文件名"}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** Virtualized, collapsible directory tree (10k-entry budget, FR-003/FR-006). */
export function WorkspaceTree({
  rows,
  activeId,
  onToggle,
  onSelect,
}: WorkspaceTreeProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => TREE_ROW_HEIGHT,
    overscan: 14,
  });

  return (
    <div
      ref={scrollRef}
      className="min-h-0 flex-1 overflow-auto px-2 pt-0.5 pb-4"
      role="tree"
      aria-label="Markdown 文件树"
    >
      <div
        className="w-full"
        style={{ height: virtualizer.getTotalSize(), position: "relative" }}
      >
        {virtualizer.getVirtualItems().map((virtualRow) => {
          const row = rows[virtualRow.index];
          if (!row) return null;
          return (
            <TreeRowItem
              key={row.node.id}
              row={row}
              activeId={activeId}
              size={virtualRow.size}
              start={virtualRow.start}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          );
        })}
      </div>
    </div>
  );
}

export default WorkspaceTree;
