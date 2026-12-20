import type { ReactNode } from "react";
import { XIcon } from "lucide-react";
import { Button } from "@/components/ui";

interface SidePanelProps {
  id: string;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

/** A non-modal container whose content and visibility are controlled by its owner. */
export function SidePanel({ id, title, onClose, children }: SidePanelProps) {
  return (
    <aside
      id={id}
      aria-label={title}
      className="flex min-h-0 w-96 max-w-1/2 flex-none flex-col overflow-hidden border-l border-border bg-background"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <h2 className="m-0 min-w-0 truncate text-base font-semibold">{title}</h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="关闭面板"
          onClick={onClose}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </div>
      {children}
    </aside>
  );
}
