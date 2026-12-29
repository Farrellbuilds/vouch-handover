import { describe, expect, it } from "vitest";
import { spendModelCall } from "./budget";

describe("spendModelCall", () => {
  it("allows calls up to the daily cap, then refuses", () => {
    // Default cap is 50 (MAX_MODEL_CALLS_PER_DAY). Fresh worker => fresh counter.
    let allowed = 0;
    for (let i = 0; i < 60; i++) if (spendModelCall()) allowed++;
    expect(allowed).toBe(50);
    expect(spendModelCall()).toBe(false);
  });
});
