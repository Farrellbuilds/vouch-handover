/**
 * Renders original source text as PLAIN TEXT. React escapes the child, so a
 * string containing markup such as "<script>...</script>" is shown literally
 * and never parsed as HTML. We never use dangerouslySetInnerHTML here.
 */
export function SourceText({ text }: { text: string }) {
  return (
    <pre
      style={{
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        background: "#f4f4f5",
        border: "1px solid #e4e4e7",
        borderRadius: 6,
        padding: "8px 10px",
        margin: "6px 0 0",
        fontSize: 13,
      }}
    >
      {text}
    </pre>
  );
}
