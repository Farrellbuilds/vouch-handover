import { beforeEach, describe, expect, it, vi } from "vitest";
import eventsData from "../../data/events.json";

// Mock the extraction stage so route tests never hit the real API.
vi.mock("@/lib/extract", () => ({
  extractEntries: vi.fn(),
  isCached: vi.fn(() => false),
}));
vi.mock("@/lib/budget", () => ({
  spendModelCall: vi.fn(() => true),
  BUDGET_WARNING: "Daily model-call budget reached.",
}));

import { POST } from "./route";
import { extractEntries } from "@/lib/extract";
import { spendModelCall } from "@/lib/budget";

const extractMock = vi.mocked(extractEntries);
const spendMock = vi.mocked(spendModelCall);
const EMPTY = { entries: [], sources: {}, warnings: [], fromCache: false };

const post = (body: unknown) =>
  POST(new Request("http://localhost/handover", {
    method: "POST",
    body: typeof body === "string" ? body : JSON.stringify(body),
  }));

const fullBody = (over: Record<string, unknown> = {}) => ({
  hotel: eventsData.hotel,
  events: eventsData.events,
  proseText: "some prose",
  morningDate: "2026-05-30",
  ...over,
});

beforeEach(() => {
  extractMock.mockReset();
  extractMock.mockResolvedValue(EMPTY as never);
  spendMock.mockReset();
  spendMock.mockReturnValue(true);
});

describe("POST /handover", () => {
  it("returns 400 on malformed JSON", async () => {
    const res = await post("{not json");
    expect(res.status).toBe(400);
  });

  it("returns 413 on oversized proseText", async () => {
    const res = await post(fullBody({ proseText: "x".repeat(20_001) }));
    expect(res.status).toBe(413);
  });

  it("returns 200 with a warning on an empty feed", async () => {
    const res = await post(fullBody({ events: [], proseText: "" }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.warnings[0]).toMatch(/verify the feed/i);
    expect(json.items).toEqual([]);
  });

  it("returns 200 with items for a valid feed", async () => {
    const res = await post(fullBody());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.items.length).toBeGreaterThan(0);
    expect(json.partial).toBeUndefined();
  });

  it("returns 502 partial (events-only) when extraction fails", async () => {
    extractMock.mockRejectedValue(new Error("model down"));
    const res = await post(fullBody());
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.partial).toBe(true);
    expect(json.items.length).toBeGreaterThan(0); // structured events still reported
    expect(json.warnings.some((w: string) => /failed/i.test(w))).toBe(true);
    // must not look like a valid empty handover
    expect(json.error).toBeTruthy();
  });

  it("returns a non-2xx partial when the model-call budget is reached", async () => {
    spendMock.mockReturnValue(false);
    const res = await post(fullBody());
    expect(res.status).toBeGreaterThanOrEqual(400);
    const json = await res.json();
    expect(json.partial).toBe(true);
    expect(json.error).toBeTruthy();
    expect(json.items.length).toBeGreaterThan(0);
    // budget path must not call the model
    expect(extractMock).not.toHaveBeenCalled();
  });
});
