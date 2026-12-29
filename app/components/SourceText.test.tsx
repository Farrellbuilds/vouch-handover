import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { SourceText } from "./SourceText";

describe("SourceText", () => {
  it("renders HTML-ish source text as escaped plain text, not markup", () => {
    const html = renderToStaticMarkup(
      <SourceText text={'<script>alert("xss")</script> & <b>bold</b>'} />,
    );
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&amp;");
    expect(html).not.toContain("<b>bold</b>");
  });
});
