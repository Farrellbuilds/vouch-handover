import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The component must not hard-code sample dates (brief: no sample dates in
// source outside tests/data). The morning comes from props / the date picker.
describe("HandoverClient source", () => {
  it("contains no hard-coded sample date", () => {
    const src = readFileSync(new URL("./HandoverClient.tsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/2026-05-\d{2}/);
  });
});
