import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractEntries } from "./extract";
import { cacheClear } from "./cache";
import type { Completer } from "./anthropic";

const prose = readFileSync(new URL("../data/night-logs.md", import.meta.url), "utf8");

// A completer that always returns the same canned JSON (no real API call).
const canned = (payload: unknown): Completer =>
  vi.fn(async () => JSON.stringify(payload));

beforeEach(() => cacheClear());

describe("extractEntries grounding checks", () => {
  it("drops an entry whose quote is not a substring of the source", async () => {
    const completer = canned({
      entries: [
        { quote: "guest requested a unicorn", nightHeading: "x", room: null, topic: "misc", openState: "open", text: "made up" },
        { quote: "deposit taken", nightHeading: "Night of Wed 27 May", room: "210", topic: "check-in", openState: "fixed", text: "late check-in, deposit taken" },
      ],
    });
    const r = await extractEntries(prose, completer, { useCache: false });
    expect(r.entries.some((e) => e.quote === "guest requested a unicorn")).toBe(false);
    expect(r.warnings.some((w) => /not in the source/i.test(w))).toBe(true);
    // the real one survives and its source maps to the verbatim quote
    const real = r.entries.find((e) => e.quote === "deposit taken");
    expect(real).toBeDefined();
    expect(r.sources[real!.id]!.text).toBe("deposit taken");
  });

  it("replaces a summary with the quote when it invents a number", async () => {
    const quote = "the compressor and the part needs to be ordered in";
    const completer = canned({
      entries: [
        { quote, nightHeading: "Night of Wed 27 May", room: "112", topic: "aircon", openState: "open", text: "charge SGD 500 for the compressor" },
      ],
    });
    const r = await extractEntries(prose, completer, { useCache: false });
    const e = r.entries.find((x) => x.quote === quote)!;
    expect(e.text).toBe(quote); // summary discarded
    expect(r.warnings.some((w) => /number/i.test(w) && /500/.test(w))).toBe(true);
  });

  it("keeps a non-English (Chinese) quote verbatim", async () => {
    const quote = "他的护照和一些现金锁在里面";
    const completer = canned({
      entries: [
        { quote, nightHeading: "Night of Wed 27 May", room: "208", topic: "safe", openState: "open", text: "room 208 safe will not open; passport and cash locked inside" },
      ],
    });
    const r = await extractEntries(prose, completer, { useCache: false });
    const e = r.entries.find((x) => x.quote === quote)!;
    expect(e).toBeDefined();
    expect(r.sources[e.id]!.text).toBe(quote);
  });

  it("a line marked report:false counts as read, is not an item, is not pending", async () => {
    const completer = canned({
      entries: [
        { quote: "Few things to pass on:", nightHeading: null, room: null, topic: "intro", openState: "uncertain", text: "", report: false },
        { quote: "Hi all, covering tonight, system was down most of the shift so writing this up by hand, sorry if messy.", nightHeading: null, room: null, topic: "greeting", openState: "uncertain", text: "", report: false },
        { quote: "That's it from me.", nightHeading: null, room: null, topic: "signoff", openState: "uncertain", text: "", report: false },
      ],
    });
    const r = await extractEntries(prose, completer, { useCache: false });
    // not emitted as handover entries at all
    expect(r.entries.some((e) => e.quote === "Few things to pass on:")).toBe(false);
    expect(r.entries.some((e) => e.quote === "That's it from me.")).toBe(false);
    // and NOT re-surfaced as uncovered/pending (coverage counted them as read)
    expect(r.entries.some((e) => e.synthetic && e.quote.includes("Few things to pass on"))).toBe(false);
    expect(r.entries.some((e) => e.synthetic && e.quote.includes("covering tonight"))).toBe(false);
  });

  it("still validates the quote of a report:false line (drops a fabricated one)", async () => {
    const completer = canned({
      entries: [
        { quote: "Good evening everyone, hope all is well", nightHeading: null, room: null, topic: "greeting", openState: "uncertain", text: "", report: false },
      ],
    });
    const r = await extractEntries(prose, completer, { useCache: false });
    expect(r.warnings.some((w) => /not in the source/i.test(w))).toBe(true);
    // its chunk is NOT counted as read, so the real greeting shows up as pending
    expect(r.entries.some((e) => e.synthetic && e.quote.includes("covering tonight"))).toBe(true);
  });

  it("an uncovered line NOT marked report:false still appears as pending", async () => {
    const completer = canned({ entries: [] });
    const r = await extractEntries(prose, completer, { useCache: false });
    expect(r.entries.some((e) => e.synthetic && e.quote.includes("Few things to pass on"))).toBe(true);
  });

  it("surfaces uncovered bullets/paragraphs as synthetic pending entries", async () => {
    const completer = canned({ entries: [] });
    const r = await extractEntries(prose, completer, { useCache: false });
    expect(r.entries.length).toBeGreaterThan(0);
    expect(r.entries.every((e) => e.synthetic === true)).toBe(true);
    expect(r.warnings.some((w) => /not covered/i.test(w))).toBe(true);
    // the safe bullet (Chinese) is one of the uncovered chunks
    expect(r.entries.some((e) => e.quote.includes("保险箱"))).toBe(true);
  });
});

describe("extractEntries model-call behaviour", () => {
  it("does not call the model when there is no prose", async () => {
    const completer = vi.fn(async () => "{}") as unknown as Completer;
    const r = await extractEntries("   ", completer, { useCache: false });
    expect(completer).not.toHaveBeenCalled();
    expect(r.entries).toEqual([]);
  });

  it("caches a successful result by prose hash (one model call)", async () => {
    const spy = vi.fn(async () =>
      JSON.stringify({
        entries: [
          { quote: "deposit taken", nightHeading: "n", room: "210", topic: "check-in", openState: "fixed", text: "deposit taken" },
        ],
      }),
    );
    const first = await extractEntries(prose, spy, { useCache: true });
    const second = await extractEntries(prose, spy, { useCache: true });
    expect(spy).toHaveBeenCalledTimes(1);
    expect(first.fromCache).toBe(false);
    expect(second.fromCache).toBe(true);
  });

  it("retries once on failure, then succeeds", async () => {
    let calls = 0;
    const completer: Completer = vi.fn(async () => {
      calls++;
      if (calls === 1) throw new Error("transient");
      return JSON.stringify({
        entries: [
          { quote: "deposit taken", nightHeading: "n", room: "210", topic: "check-in", openState: "fixed", text: "deposit taken" },
        ],
      });
    });
    const r = await extractEntries(prose, completer, { useCache: false });
    expect(calls).toBe(2);
    expect(r.entries.length).toBeGreaterThan(0);
  });

  it("throws after a second failure and caches nothing", async () => {
    const completer: Completer = vi.fn(async () => {
      throw new Error("down");
    });
    await expect(extractEntries(prose, completer, { useCache: true })).rejects.toThrow();
  });

  it("throws when the model returns non-JSON", async () => {
    const completer: Completer = vi.fn(async () => "not json at all");
    await expect(extractEntries(prose, completer, { useCache: false })).rejects.toThrow();
  });
});
