import type { ReactNode } from "react";
import {
  ChevronRight,
  Circle,
  CircleAlert,
  Files,
} from "lucide-react";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Spinner,
} from "@/components/ui";

export type EmptyStateKind =
  | "welcome"
  | "scanning"
  | "empty"
  | "error"
  | "loading"
  | "prompt";

interface EmptyStateProps {
  kind: EmptyStateKind;
  title: string;
  description?: string;
  action?: ReactNode;
}

function glyphFor(kind: EmptyStateKind): ReactNode {
  switch (kind) {
    case "welcome":
      return <Circle />;
    case "scanning":
    case "loading":
      return <Spinner aria-hidden="true" />;
    case "empty":
      return <Files />;
    case "error":
      return <CircleAlert />;
    case "prompt":
      return <ChevronRight />;
  }
}

/** Shared empty / status surface for the content area. */
export function EmptyState({ kind, title, description, action }: EmptyStateProps) {
  return (
    <Empty role="status" data-kind={kind} className="min-h-0">
      <EmptyHeader>
        <EmptyMedia
          variant="icon"
          className={
            kind === "error"
              ? "text-destructive"
              : "bg-secondary text-primary"
          }
        >
          {glyphFor(kind)}
        </EmptyMedia>
        <EmptyTitle role="heading" aria-level={2}>
          {title}
        </EmptyTitle>
        {description ? (
          <EmptyDescription>{description}</EmptyDescription>
        ) : null}
      </EmptyHeader>
      {action ? <EmptyContent>{action}</EmptyContent> : null}
    </Empty>
  );
}

export default EmptyState;
