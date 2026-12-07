import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { ChevronDown, ChevronRight } from "lucide-react";
import { copyText } from "../lib/clipboard";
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
    <ContextMenu.Root>
      <ContextMenu.Trigger asChild>
        <div
          ref={rowRef}
          role="treeitem"
          aria-level={row.depth + 1}
          aria-expanded={isDirectory ? row.expanded : undefined}
          aria-selected={isActive}
          tabIndex={0}
          className={[
            "tree-row",
            isDirectory ? "tree-directory" : "tree-file",
            isActive ? "tree-row-active" : "",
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
            paddingLeft: 10 + row.depth * 16,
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
          <span className="tree-glyph" aria-hidden="true">
            {isDirectory ? (
              row.expanded ? (
                <ChevronDown size={12} strokeWidth={1.5} aria-hidden="true" />
              ) : (
                <ChevronRight size={12} strokeWidth={1.5} aria-hidden="true" />
              )
            ) : (
              "·"
            )}
          </span>
          <span className="tree-label" title={row.node.relativePath}>
            {row.node.name}
          </span>
        </div>
      </ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content
          className="menu-content"
          onCloseAutoFocus={(event) => {
            // 键盘打开或 Escape 关闭时,焦点回到被右键的行。
            event.preventDefault();
            rowRef.current?.focus();
          }}
        >
          <ContextMenu.Item
            className="menu-item"
            onSelect={() => void copyRowName(row.node)}
          >
            {isDirectory ? "复制目录名" : "复制文件名"}
          </ContextMenu.Item>
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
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
    estimateSize: () => 28,
    overscan: 14,
  });

  return (
    <div
      ref={scrollRef}
      className="tree-scroll"
      role="tree"
      aria-label="Markdown 文件树"
    >
      <div
        className="tree-inner"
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