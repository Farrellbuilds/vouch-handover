import { describe, expect, it } from "vitest";
import { assertComplete } from "./anthropic";

describe("assertComplete", () => {
  it("accepts a naturally completed response", () => {
    expect(() => assertComplete("end_turn")).not.toThrow();
  });
  it("treats a truncated response as a failure", () => {
    expect(() => assertComplete("max_tokens")).toThrow(/truncat/i);
    expect(() => assertComplete("model_context_window_exceeded")).toThrow(/truncat/i);
  });
});
