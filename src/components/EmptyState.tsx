import type { ReactNode } from "react";
import {
  ChevronRight,
  Circle,
  CircleAlert,
  Files,
  LoaderCircle,
} from "lucide-react";

export type EmptyStateKind = "welcome" | "scanning" | "empty" | "error" | "loading" | "prompt";

interface EmptyStateProps {
  kind: EmptyStateKind;
  title: string;
  description?: string;
  action?: ReactNode;
}

const GLYPHS: Record<EmptyStateKind, ReactNode> = {
  welcome: <Circle size={36} strokeWidth={1.5} />,
  scanning: <LoaderCircle size={36} strokeWidth={1.5} />,
  empty: <Files size={36} strokeWidth={1.5} />,
  error: <CircleAlert size={36} strokeWidth={1.5} />,
  loading: <LoaderCircle size={36} strokeWidth={1.5} />,
  prompt: <ChevronRight size={36} strokeWidth={1.5} />,
};

/** Shared empty / status surface for the content area. */
export function EmptyState({ kind, title, description, action }: EmptyStateProps) {
  return (
    <div className={`empty-state empty-${kind}`} role="status">
      <div className="empty-glyph" aria-hidden="true">
        {GLYPHS[kind]}
      </div>
      <h2 className="empty-title">{title}</h2>
      {description ? <p className="empty-description">{description}</p> : null}
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

export default EmptyState;