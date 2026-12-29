import { describe, expect, it } from "vitest";
import { partitionItems } from "./view";
import type { HandoverItem } from "./schema";

const mk = (state: HandoverItem["state"]): HandoverItem => ({
  text: "x", priority: "fyi", state, refs: [],
});

describe("partitionItems", () => {
  it("separates resolved_earlier from the active items", () => {
    const items = [mk("still_open"), mk("resolved_earlier"), mk("new_tonight"), mk("resolved_earlier")];
    const { active, earlier } = partitionItems(items);
    expect(active).toHaveLength(2);
    expect(earlier).toHaveLength(2);
    expect(earlier.every((i) => i.state === "resolved_earlier")).toBe(true);
    expect(active.every((i) => i.state !== "resolved_earlier")).toBe(true);
  });
});
