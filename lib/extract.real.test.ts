import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractEntries } from "./extract";

// Hits the LIVE Anthropic API. Runs ONLY via `npm run test:real`
// (vitest.real.config.ts), never in the default suite, so normal test runs
// cost nothing. Requires ANTHROPIC_API_KEY in the environment.
const prose = readFileSync(new URL("../data/night-logs.md", import.meta.url), "utf8");

describe("extractEntries against the real model", () => {
  it("returns grounded entries (every quote is a real substring)", async () => {
    const r = await extractEntries(prose, undefined, { useCache: false });
    expect(r.entries.length).toBeGreaterThan(0);
    for (const e of r.entries) {
      expect(prose.includes(e.quote)).toBe(true);
    }
    // sanity: it should find the aircon/compressor thread and the safe
    const joined = r.entries.map((e) => e.quote).join("\n");
    expect(/compressor/i.test(joined)).toBe(true);
  });
});
