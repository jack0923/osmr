import { useEffect, useState } from "react";

/**
 * Becomes true only after `active` has stayed true for `delayMs`.
 * Keeps transient feedback out of operations that finish quickly, avoiding
 * loading-state flicker while still giving slow work a visible status.
 */
export function useDelayedBusy(active: boolean, delayMs = 180): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!active) {
      setVisible(false);
      return;
    }
    const timer = setTimeout(() => setVisible(true), delayMs);
    return () => clearTimeout(timer);
  }, [active, delayMs]);

  return visible;
}