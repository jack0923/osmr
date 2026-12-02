// In-document find engine.
//
// Matching is case-insensitive and literal (special regex characters are
// escaped). The full match set is used for counting and previous/next
// navigation; at most 5,000 matches receive static highlights, while the
// active match is always highlighted even beyond that cap.

export const MAX_STATIC_HIGHLIGHTS = 5000;

export interface MatchRange {
  start: number;
  end: number;
}

export interface FindResult {
  matches: MatchRange[];
  matchCount: number;
  highlightedCount: number;
}

const EMPTY_RESULT: FindResult = {
  matches: [],
  matchCount: 0,
  highlightedCount: 0,
};

function literalPattern(query: string): string {
  return query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function findMatches(text: string, query: string): FindResult {
  const needle = query.trim();
  if (needle.length === 0 || text.length === 0) return EMPTY_RESULT;

  let expression: RegExp;
  try {
    expression = new RegExp(literalPattern(needle), "gi");
  } catch {
    return EMPTY_RESULT;
  }

  const matches: MatchRange[] = [];
  for (const match of text.matchAll(expression)) {
    const start = match.index ?? 0;
    if (match[0].length === 0) continue;
    matches.push({ start, end: start + match[0].length });
  }

  return {
    matches,
    matchCount: matches.length,
    highlightedCount: Math.min(matches.length, MAX_STATIC_HIGHLIGHTS),
  };
}

export interface TextNodeMatch {
  node: Text;
  start: number;
  end: number;
  index: number;
}

const SKIPPED_PARENTS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA"]);

/** Find literal matches inside the text nodes of `root`, in document order. */
export function collectTextNodeMatches(
  root: Node,
  query: string,
): TextNodeMatch[] {
  const needle = query.trim();
  if (needle.length === 0) return [];

  let expression: RegExp;
  try {
    expression = new RegExp(literalPattern(needle), "gi");
  } catch {
    return [];
  }

  const doc = root.ownerDocument ?? (root as Document);
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const matches: TextNodeMatch[] = [];
  let node = walker.nextNode();
  while (node) {
    const textNode = node as Text;
    const parentTag = textNode.parentElement?.tagName;
    if (
      textNode.data.length > 0 &&
      (!parentTag || !SKIPPED_PARENTS.has(parentTag))
    ) {
      for (const match of textNode.data.matchAll(expression)) {
        const start = match.index ?? 0;
        if (match[0].length === 0) continue;
        matches.push({
          node: textNode,
          start,
          end: start + match[0].length,
          index: matches.length,
        });
      }
    }
    node = walker.nextNode();
  }
  return matches;
}

export function nextMatchIndex(current: number, matchCount: number): number {
  if (matchCount <= 0) return -1;
  if (current < 0) return 0;
  return (current + 1) % matchCount;
}

export function previousMatchIndex(current: number, matchCount: number): number {
  if (matchCount <= 0) return -1;
  if (current < 0) return matchCount - 1;
  return (current - 1 + matchCount) % matchCount;
}
