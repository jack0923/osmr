// Read-only, structure-aware YAML view.
//
// Everything is emitted through React text nodes only (never
// dangerouslySetInnerHTML), so values containing HTML-looking text are
// displayed literally. Line numbers come from a CSS counter (::before
// pseudo-element), which keeps them out of the text layer used by find and
// copy: searching never matches a line number, and copying never includes it.

import { useMemo, type ReactNode } from "react";
import { parse } from "yaml";
import { Alert } from "@/components/ui";

/** Render per-line highlight only below this many characters. */
const HIGHLIGHT_CHAR_LIMIT = 500_000;
/** Skip validation above this size so huge files stay responsive. */
const VALIDATE_CHAR_LIMIT = 2 * 1024 * 1024;

function highlightLine(line: string): ReactNode {
  if (line.trimStart().startsWith("#")) {
    return <span className="yaml-comment">{line}</span>;
  }
  const colon = line.indexOf(":");
  const trimmed = line.trimStart();
  if (
    colon > 0 &&
    !trimmed.startsWith("-") &&
    !trimmed.startsWith("?") &&
    !trimmed.startsWith("#")
  ) {
    return (
      <>
        <span className="yaml-key">{line.slice(0, colon)}</span>
        <span className="yaml-value">{line.slice(colon)}</span>
      </>
    );
  }
  return line;
}

export function YamlView({ content }: { content: string }) {
  const lines = useMemo(() => {
    const split = content.split("\n");
    // A trailing newline produces one empty final element; dropping it keeps
    // the rendered text identical to the source and the line count faithful.
    if (split.length > 1 && split[split.length - 1] === "") split.pop();
    return split;
  }, [content]);

  const syntaxError = useMemo(() => {
    if (content.length > VALIDATE_CHAR_LIMIT) return null;
    try {
      parse(content);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }, [content]);

  const plain = content.length > HIGHLIGHT_CHAR_LIMIT;

  return (
    <div data-testid="yaml-view" role="document">
      {syntaxError ? (
        <Alert variant="destructive" role="alert" className="mx-6 mt-4">
          格式错误:{syntaxError}
        </Alert>
      ) : null}
      <pre className="yaml-source" data-testid="yaml-source">
        {plain
          ? content
          : lines.map((line, index) => (
              <span className="yaml-line" key={index}>
                <span className="yaml-text">
                  {highlightLine(line)}
                  {"\n"}
                </span>
              </span>
            ))}
      </pre>
    </div>
  );
}

export default YamlView;
