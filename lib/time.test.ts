import { describe, expect, it } from "vitest";
import { cutoffInstant, filterToCutoff, formatNightBefore, isTonight, tonightStart } from "./time";
import type { RawEvent } from "./schema";
import eventsData from "../data/events.json";

const tz = eventsData.hotel.timezone; // "+08:00"
const events = eventsData.events as unknown as RawEvent[];

describe("cutoffInstant", () => {
  it("is 07:00 in the hotel timezone", () => {
    const c = cutoffInstant("2026-05-30", tz);
    // 07:00 +08:00 == 23:00 UTC the previous day
    expect(c.toISOString()).toBe("2026-05-29T23:00:00.000Z");
  });
});

describe("filterToCutoff", () => {
  it("morning 28 May excludes everything from later nights", () => {
    const c = cutoffInstant("2026-05-28", tz);
    const inWindow = filterToCutoff(events, c);
    const ids = inWindow.map((e) => e.id);
    expect(ids).toContain("evt_0011"); // 27 May 03:20 — in window
    expect(ids).not.toContain("evt_0012"); // 28 May 23:30 — later shift
    expect(ids).not.toContain("evt_0013"); // 29 May
    // nothing in the window is after the cutoff
    for (const e of inWindow) {
      expect(Date.parse(e.timestamp)).toBeLessThanOrEqual(c.getTime());
    }
  });

  it("sorts ascending by timestamp even when ids are out of order", () => {
    const c = cutoffInstant("2026-05-30", tz);
    const inWindow = filterToCutoff(events, c);
    const times = inWindow.map((e) => Date.parse(e.timestamp));
    const sorted = [...times].sort((a, b) => a - b);
    expect(times).toEqual(sorted);
    // evt_0015 (29 May 02:15) must come before evt_0014 (30 May 00:45)
    const i15 = inWindow.findIndex((e) => e.id === "evt_0015");
    const i14 = inWindow.findIndex((e) => e.id === "evt_0014");
    expect(i15).toBeLessThan(i14);
  });

  it("morning 30 May keeps all supplied events (none are after 07:00)", () => {
    const c = cutoffInstant("2026-05-30", tz);
    expect(filterToCutoff(events, c).length).toBe(events.length);
  });
});

describe("formatNightBefore", () => {
  it("renders the night date, never the 06:00 sort time", () => {
    const ms = Date.parse("2026-05-28T06:00:00+08:00");
    const s = formatNightBefore(ms, tz);
    expect(s).toBe("night before 28 May, time not logged");
    expect(s).not.toMatch(/06:00|\d{2}:\d{2}/);
  });
});

describe("isTonight", () => {
  it("tonightStart is 07:00 the day before the morning", () => {
    const c = cutoffInstant("2026-05-30", tz);
    expect(tonightStart(c).toISOString()).toBe("2026-05-28T23:00:00.000Z");
  });

  it("classifies the most recent shift only", () => {
    const c = cutoffInstant("2026-05-30", tz);
    const byId = (id: string) => events.find((e) => e.id === id)!;
    expect(isTonight(byId("evt_0018"), c)).toBe(true); // 29 May 23:40
    expect(isTonight(byId("evt_0023"), c)).toBe(true); // 30 May 03:50
    expect(isTonight(byId("evt_0016"), c)).toBe(false); // 29 May 03:05 -> prior shift
    expect(isTonight(byId("evt_0001"), c)).toBe(false); // 25 May
  });
});
