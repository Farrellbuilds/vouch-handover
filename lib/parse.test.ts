import { describe, expect, it } from "vitest";
import { parseHandoverBody, isEmptyFeed, EMPTY_FEED_WARNING } from "./parse";
import { MAX_PROSE_CHARS } from "./schema";
import eventsData from "../data/events.json";

const hotel = eventsData.hotel;
const validBody = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    hotel,
    events: eventsData.events,
    proseText: "",
    morningDate: "2026-05-30",
    ...over,
  });

describe("parseHandoverBody", () => {
  it("rejects malformed JSON with 400", () => {
    const r = parseHandoverBody("{not json");
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(400);
      expect(r.message).toMatch(/malformed json/i);
    }
  });

  it("rejects proseText over the limit with 413 (before anything else)", () => {
    const r = parseHandoverBody(
      validBody({ proseText: "x".repeat(MAX_PROSE_CHARS + 1) }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(413);
  });

  it("accepts proseText exactly at the limit", () => {
    const r = parseHandoverBody(
      validBody({ events: [], proseText: "x".repeat(MAX_PROSE_CHARS) }),
    );
    expect(r.ok).toBe(true);
  });

  it("rejects a bad morningDate with 400", () => {
    const r = parseHandoverBody(validBody({ morningDate: "2026-13-40" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("rejects a non-date morningDate with 400", () => {
    const r = parseHandoverBody(validBody({ morningDate: "tomorrow" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("rejects a timestamp with no offset with 400", () => {
    const r = parseHandoverBody(
      validBody({
        events: [
          {
            id: "e1",
            timestamp: "2026-05-30T02:40:00",
            type: "note",
            description: "x",
          },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("rejects wrong field types with 400", () => {
    const r = parseHandoverBody(
      validBody({
        events: [
          { id: 123, timestamp: "2026-05-30T02:40:00+08:00", type: "n", description: "x" },
        ],
      }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("rejects a missing hotel with 400", () => {
    const r = parseHandoverBody(
      JSON.stringify({ events: [], proseText: "", morningDate: "2026-05-30" }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("rejects a bad timezone with 400", () => {
    const r = parseHandoverBody(
      validBody({ hotel: { ...hotel, timezone: "GMT+8" } }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });

  it("accepts a valid full request", () => {
    const r = parseHandoverBody(validBody());
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.events.length).toBe(eventsData.events.length);
  });

  it("detects an empty feed", () => {
    const r = parseHandoverBody(
      validBody({ events: [], proseText: "   " }),
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(isEmptyFeed(r.data)).toBe(true);
      expect(EMPTY_FEED_WARNING).toMatch(/verify the feed/i);
    }
  });

  it("does not treat a feed with events as empty", () => {
    const r = parseHandoverBody(validBody());
    expect(r.ok).toBe(true);
    if (r.ok) expect(isEmptyFeed(r.data)).toBe(false);
  });
});
