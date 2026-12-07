import { useAppearance } from "../features/settings/useAppearance";

/**
 * Live preview inside the settings panel. The panel chrome uses a fixed safe
 * font; these samples explicitly opt into the selected font stacks.
 */
export function FontPreview() {
  const { stacks } = useAppearance();

  return (
    <section className="font-preview" aria-label="字体预览">
      <p className="font-preview-heading">预览</p>
      <p className="font-preview-line" style={{ fontFamily: stacks.stack }}>
        春风又绿江南岸，明月何时照我还。
      </p>
      <p className="font-preview-line" style={{ fontFamily: stacks.stack }}>
        The quick brown fox jumps over the lazy dog.
      </p>
      <p className="font-preview-line" style={{ fontFamily: stacks.stack }}>
        0123456789 — “中文引号” （全角括号）！？
      </p>
      <pre className="font-preview-code">
        <code style={{ fontFamily: stacks.codeStack }}>
          const greeting = &quot;你好，OpenSpecMarkdownReader&quot;;
        </code>
      </pre>
    </section>
  );
}

export default FontPreview;
