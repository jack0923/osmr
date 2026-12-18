import { Badge } from "@/components/ui";
import type { DocumentMode } from "../features/document/useDocument";

interface ModeBadgeProps {
  mode: DocumentMode;
}

/** Explicit readonly / editing indicator (FR-010, FR-014). */
export function ModeBadge({ mode }: ModeBadgeProps) {
  return (
    <Badge
      variant={mode === "editing" ? "notice-outline" : "primary-outline"}
      size="default"
      dot
      role="status"
      aria-label={mode === "editing" ? "当前处于编辑模式" : "当前处于只读模式"}
    >
      {mode === "editing" ? "编辑中" : "只读"}
    </Badge>
  );
}

export default ModeBadge;
