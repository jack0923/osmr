import { useCallback, useRef, useState } from "react";

/** Keep panel visibility and content independent of any particular feature. */
export function useSidePanel<Content extends string>() {
  const [open, setOpen] = useState(false);
  const [content, setContent] = useState<Content | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  const show = useCallback((next: Content, trigger: HTMLElement) => {
    triggerRef.current = trigger;
    setContent(next);
    setOpen(true);
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus();
  }, []);

  return { open, content, show, close };
}
