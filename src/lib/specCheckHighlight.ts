import type { SpecCheckResult } from "./specChecks";

export interface SpecCheckHighlight {
  relativePath: string;
  anchor: NonNullable<SpecCheckResult["anchor"]>;
}

/** Only map complete rendered blocks when source and rendered occurrence counts agree. */
export function findSpecCheckTarget(
  container: HTMLElement,
  source: string,
  anchor: SpecCheckHighlight["anchor"],
): HTMLElement | null {
  if (source !== anchor.source) return null;
  const lines = source.split(/\r?\n/);
  if (anchor.line < 0 || anchor.line >= lines.length) return null;
  const normalize = (line: string) =>
    line
      .replace(/^#{1,6}\s+/, "")
      .replace(/\s+#+\s*$/, "")
      .replace(/^\s*(?:[-*+]\s+|\d+\.\s+)?(?:\[[xX ]\]\s+)?/, "")
      .replace(/\*\*|__|`/g, "")
      .trim();
  const text = normalize(lines[anchor.line]);
  if (!text) return null;
  let inFence = false;
  const matchingLines: number[] = [];
  lines.forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (!inFence && normalize(line) === text) matchingLines.push(index);
  });
  const index = matchingLines.indexOf(anchor.line);
  if (index < 0) return null;
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6,p,li,td,th"),
  )
    .filter(
      (element) =>
        !element.closest("pre, code") && element.textContent?.trim() === text,
    )
    .filter(
      (element, _, all) =>
        !all.some((other) => other !== element && element.contains(other)),
    );
  return candidates.length === matchingLines.length
    ? (candidates[index] ?? null)
    : null;
}
