import type { ReactNode } from "react";

export type EmptyStateKind = "welcome" | "scanning" | "empty" | "error" | "loading" | "prompt";

interface EmptyStateProps {
  kind: EmptyStateKind;
  title: string;
  description?: string;
  action?: ReactNode;
}

const GLYPHS: Record<EmptyStateKind, string> = {
  welcome: "◍",
  scanning: "◌",
  empty: "∅",
  error: "!",
  loading: "◌",
  prompt: "▸",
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
