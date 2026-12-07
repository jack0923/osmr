import { useRef } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { TreeRow, TreeNode } from "../lib/tree";

interface WorkspaceTreeProps {
  rows: TreeRow[];
  activeId: string | null;
  onToggle: (id: string) => void;
  onSelect: (node: TreeNode) => void;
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
          const isDirectory = row.node.kind === "directory";
          const isActive = row.node.id === activeId;
          return (
            <div
              key={row.node.id}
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
                height: virtualRow.size,
                transform: `translateY(${virtualRow.start}px)`,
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
          );
        })}
      </div>
    </div>
  );
}

export default WorkspaceTree;
