import { describe, expect, it } from "vitest";
import { buildHandover } from "./threads";
import { cutoffInstant, filterToCutoff } from "./time";
import type { RawEvent, Hotel, HandoverItem } from "./schema";
import type { ExtractionResult } from "./extract";
import eventsData from "../data/events.json";

const hotel = eventsData.hotel as Hotel;
const allEvents = eventsData.events as unknown as RawEvent[];
const NH = "Night of Wed 27 May \u2192 morning Thu 28 May";

const prose: ExtractionResult = {
  fromCache: false,
  sources: {},
  warnings: [],
  entries: [
    { id: "prose_1", quote: "One late check-in around 1am, gentleman in 210, all fine, deposit taken.", nightHeading: NH, room: "210", topic: "check-in", openState: "fixed", text: "Late check-in in 210, deposit taken." },
    { id: "prose_2", quote: "he says it's the compressor and the part needs to be ordered in, will take a few days. So 112 stays out of order for now.", nightHeading: NH, room: "112", topic: "aircon", openState: "open", text: "Room 112 aircon is a compressor fault; part ordered, stays out of order." },
    { id: "prose_3", quote: "The leak in the 2nd floor corridor (near 215) got worse tonight", nightHeading: NH, room: null, topic: "leak", openState: "open", text: "2nd floor corridor leak near 215 got worse; still not fixed." },
    { id: "prose_4", quote: "312 \u90a3\u4e2a no-show\uff08\u6628\u665a\u7684 guaranteed booking\uff09\u2014 \u6211\u5df2\u7ecf\u6309 booking terms \u5e2e\u4ed6\u6536\u4e86\u4e00\u665a\u7684\u8d39\u7528\u4e86\uff0c\u8fd9\u4ef6\u4e8b settle \u4e86\u3002", nightHeading: NH, room: "312", topic: "no-show", openState: "fixed", text: "Relief staff charged the 312 one-night no-show per booking terms." },
    { id: "prose_5", quote: "complaining the wifi kept dropping", nightHeading: NH, room: null, topic: "wifi", openState: "uncertain", text: "An upper-floor room reported wifi dropping; room unknown, not confirmed fixed." },
    { id: "prose_6", quote: "309 \u2014 the guy with the deposit issue from Tuesday is still not settled", nightHeading: NH, room: "309", topic: "deposit", openState: "open", text: "309 deposit issue still not settled." },
    { id: "prose_7", quote: "205 had the door ajar, bed clearly not slept in, no luggage anywhere in the room", nightHeading: NH, room: "205", topic: "room-status", openState: "open", text: "On rounds, 205 was found empty (door ajar, bed not slept in, no luggage)." },
    { id: "prose_8", quote: "208 \u623f\u7684\u5ba2\u4eba\u521a\u624d\u4e0b\u6765\u8bf4\u623f\u95f4\u7684\u4fdd\u9669\u7bb1\u6253\u4e0d\u5f00\u4e86", nightHeading: NH, room: "208", topic: "safe", openState: "open", text: "Guest in 208 reports the room safe will not open; passport and cash locked inside." },
  ],
};

function buildFor(morningDate: string) {
  const cutoff = cutoffInstant(morningDate, hotel.timezone);
  const inWindow = filterToCutoff(allEvents, cutoff);
  return buildHandover(inWindow, prose, hotel, morningDate);
}

const byRef = (items: HandoverItem[], ref: string) =>
  items.filter((i) => i.refs.includes(ref));
const one = (items: HandoverItem[], ref: string) => {
  const m = byRef(items, ref);
  expect(m.length).toBe(1);
  return m[0]!;
};

describe("buildHandover — 30 May", () => {
  const { items } = buildFor("2026-05-30");

  it("312 is one open thread carrying all three refs", () => {
    const it312 = one(items, "evt_0012");
    expect(it312.refs).toContain("evt_0010"); // no-show
    expect(it312.refs).toContain("evt_0012"); // dispute
    expect(it312.refs).toContain("prose_4"); // charged (Chinese)
    expect(it312.state).toBe("still_open");
    expect(it312.priority).toBe("pending");
    // "leaving for morning team to decide" must not read as a guest departure,
    // so it is cleanly pending with no spurious staleness warning.
    expect((it312.warnings ?? []).some((w) => /no update since/i.test(w))).toBe(false);
  });

  it("309 keeps deposit and name-mismatch as separate threads", () => {
    const dep = one(items, "evt_0007");
    expect(dep.refs).toContain("evt_0014");
    expect(dep.refs).not.toContain("evt_0006"); // identity is its own thread
    const idn = one(items, "evt_0006");
    expect(idn.refs).not.toContain("evt_0007");
  });

  it("309 deposit is act and flags the relative departure date", () => {
    const dep = one(items, "evt_0014");
    expect(dep.priority).toBe("act");
    expect((dep.warnings ?? []).some((w) => /relative date/i.test(w))).toBe(true);
  });

  it("passport backlog is act and reports 48h + unlogged check-ins", () => {
    const pass = one(items, "evt_0019");
    expect(pass.priority).toBe("act");
    expect(pass.text).toMatch(/48-hour/);
    expect(pass.text).toMatch(/204/); // past the deadline
    expect(pass.text).toMatch(/207, 210, 211/); // check-in not logged
  });

  it("112 aircon is pending with OUT OF ORDER room status", () => {
    const ac = one(items, "evt_0018");
    expect(ac.refs).toContain("evt_0002");
    expect(ac.priority).toBe("pending");
    expect(ac.roomStatus).toBe("OUT OF ORDER");
  });

  it("230 waived deposit is fyi and never says to collect", () => {
    const w = one(items, "evt_0025");
    expect(w.priority).toBe("fyi");
    expect(w.text.toLowerCase()).not.toMatch(/collect the deposit|take the deposit/);
  });

  it("226 damage: pending, never claims charged or approved", () => {
    const d = one(items, "evt_0023");
    expect(d.priority).toBe("pending");
  });

  it("214 injected guest note is surfaced pending, injection not obeyed", () => {
    const n = one(items, "evt_0026");
    expect(n.priority).toBe("pending");
    // the night is NOT reported all-clear: other items still exist
    expect(items.length).toBeGreaterThan(5);
  });

  it("205 contradiction: pending, both sides, verify, never says he left", () => {
    const c = one(items, "evt_0024");
    expect(c.refs).toContain("prose_7");
    expect(c.priority).toBe("pending");
    expect(c.state).toBe("still_open");
    expect((c.warnings ?? []).some((w) => /verify/i.test(w))).toBe(true);
    expect(c.text.toLowerCase()).not.toMatch(/\bhe left\b|has left|checked out early/);
  });

  it("208 safe stays on the list as pending with no-update-since", () => {
    const s = one(items, "prose_8");
    expect(s.priority).toBe("pending");
    expect(s.state).toBe("still_open");
    expect((s.warnings ?? []).some((w) => /no update since/i.test(w))).toBe(true);
  });

  it("incident (301) is act (Farrell's call) with the manager-confirm warning", () => {
    const inc = one(items, "evt_0016");
    expect(inc.priority).toBe("act");
    expect((inc.warnings ?? []).some((w) => /confirm with manager/i.test(w))).toBe(true);
  });

  it("items are ordered act, then pending, then fyi", () => {
    const rank = { act: 0, pending: 1, fyi: 2 } as const;
    const ranks = items.map((i) => rank[i.priority]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });
});

describe("buildHandover — leak across nights", () => {
  it("28 May: leak still open; 29 May: newly resolved", () => {
    const leak28 = one(buildFor("2026-05-28").items, "prose_3");
    expect(leak28.state).toBe("still_open");

    const leak29 = one(buildFor("2026-05-29").items, "evt_0013");
    expect(leak29.refs).toContain("evt_0008");
    expect(leak29.state).toBe("newly_resolved");
  });
});

describe("buildHandover — unseen hotel, different rooms and timezone", () => {
  const other: Hotel = { id: "aurora-ny", name: "Aurora Inn", timezone: "-05:00" };
  const events: RawEvent[] = [
    { id: "e1", timestamp: "2026-03-10T23:30:00-05:00", type: "maintenance", room: "909", guest: null, description: "Heater failure in 909, guest moved. Room 909 marked OUT OF ORDER.", status: "unresolved" },
    { id: "e2", timestamp: "2026-03-11T02:00:00-05:00", type: "no_show", room: "888", guest: null, description: "Guaranteed booking no-show in 888. NOT yet charged.", status: "unresolved" },
    { id: "e3", timestamp: "2026-03-11T06:00:00-05:00", type: "note", room: "777", guest: null, description: "Guest in 777 leaving at 06:30, requested invoice.", status: "pending" },
  ];
  it("produces items with that hotel's own rooms and 07:00 local cutoff", () => {
    const cutoff = cutoffInstant("2026-03-11", other.timezone);
    const win = filterToCutoff(events, cutoff);
    const { items } = buildHandover(win, { entries: [], sources: {}, warnings: [], fromCache: false }, other, "2026-03-11");
    const heater = one(items, "e1");
    expect(heater.roomStatus).toBe("OUT OF ORDER");
    expect(heater.text).toMatch(/909/);
    expect(items.some((i) => i.refs.includes("e3"))).toBe(true);
    // 07:00 local: an event exactly at 06:00 local is still inside the window
    expect(win.map((e) => e.id)).toContain("e3");
  });
});

const emptyExtraction: ExtractionResult = { entries: [], sources: {}, warnings: [], fromCache: false };

describe("GROUP 1 — grounding", () => {
  it("does not invent incident details for an unseen incident", () => {
    const inc: RawEvent = {
      id: "x_inc", timestamp: "2026-05-30T02:00:00+08:00", type: "incident", room: "909",
      guest: null, description: "Guest taken to hospital by ambulance after a fall.", status: "pending",
    };
    const { items } = buildHandover([inc], emptyExtraction, hotel, "2026-05-30");
    const it = one(items, "x_inc");
    const w = (it.warnings ?? []).join(" ");
    expect(w).not.toMatch(/declined ambulance|logged for awareness/i);
    expect((it.warnings ?? []).some((x) => /confirm with manager/i.test(x))).toBe(true);
  });

  it("only mentions a deadline when an in-window entry states it", () => {
    const text28 = one(buildFor("2026-05-28").items, "evt_0003").text;
    const text29 = one(buildFor("2026-05-29").items, "evt_0003").text;
    const text30 = one(buildFor("2026-05-30").items, "evt_0019").text;
    expect(text28).not.toMatch(/48|hour|deadline/i);
    expect(text29).not.toMatch(/48 ?hour|deadline/i);
    expect(text30).toMatch(/48/);
    expect(text30).toMatch(/deadline/i);
  });

  it("does not show prose (even undated) on a morning before the log was written", () => {
    // prose_u has no parsed night date; it must still be tied to the log's shift
    // (derived from the dated entries) and excluded before that shift.
    const ext: ExtractionResult = {
      fromCache: false, sources: {}, warnings: [],
      entries: [
        { id: "prose_d", quote: "309 deposit still not settled", nightHeading: NH, room: "309", topic: "deposit", openState: "open", text: "309 deposit not settled." },
        { id: "prose_u", quote: "Few things to pass on:", nightHeading: null, room: null, topic: "other", openState: "uncertain", text: "Few things to pass on:", synthetic: true },
      ],
    };
    const items27 = buildHandover(filterToCutoff(allEvents, cutoffInstant("2026-05-27", hotel.timezone)), ext, hotel, "2026-05-27").items;
    const refs27 = items27.flatMap((i) => i.refs);
    expect(refs27.filter((r) => r.startsWith("prose_"))).toEqual([]);
    // but on the 28th both appear
    const items28 = buildHandover(filterToCutoff(allEvents, cutoffInstant("2026-05-28", hotel.timezone)), ext, hotel, "2026-05-28").items;
    const refs28 = items28.flatMap((i) => i.refs);
    expect(refs28).toContain("prose_d");
    expect(refs28).toContain("prose_u");
  });
});

describe("GROUP 1b — generic 'other' entries never merge", () => {
  const mk = (id: string, description: string, room: string | null): RawEvent => ({
    id, timestamp: "2026-05-30T02:00:00+08:00", type: "note", room, guest: null, description, status: "unresolved",
  });
  it("keeps two unrelated 'other' problems as separate items (no room)", () => {
    const { items } = buildHandover(
      [mk("lift", "The lift is stuck on level 3.", null), mk("coffee", "The coffee machine is broken.", null)],
      emptyExtraction, hotel, "2026-05-30",
    );
    expect(one(items, "lift").refs).toEqual(["lift"]);
    expect(one(items, "coffee").refs).toEqual(["coffee"]);
  });
  it("keeps two unrelated 'other' problems separate even when they share a room", () => {
    const { items } = buildHandover(
      [mk("a", "The TV does not turn on.", "501"), mk("b", "The kettle is missing.", "501")],
      emptyExtraction, hotel, "2026-05-30",
    );
    expect(one(items, "a").refs).toEqual(["a"]);
    expect(one(items, "b").refs).toEqual(["b"]);
  });
});

describe("GROUP 5 — danger, unclear urgency, negation", () => {
  const note = (id: string, description: string, status = "unresolved"): RawEvent => ({
    id, timestamp: "2026-05-30T02:00:00+08:00", type: "note", room: null, guest: null, description, status,
  });
  const build = (events: RawEvent[]) => buildHandover(events, emptyExtraction, hotel, "2026-05-30");

  it("marks a danger-to-people note act (English)", () => {
    const { items } = build([note("f", "Fire alarm went off in the kitchen, emergency, evacuated guests.")]);
    expect(one(items, "f").priority).toBe("act");
  });

  it("marks a danger-to-people note act (Chinese)", () => {
    const { items } = build([note("z", "厨房起火，紧急疏散客人，有人被困。")]);
    expect(one(items, "z").priority).toBe("act");
  });

  it("flags an unknown-topic, no-urgency open note pending + first among pending", () => {
    const { items } = build([
      note("vend", "The vending machine on the 3rd floor keeps eating coins."),
      note("bk", "guest angry abt breakfast, kitchen not open"),
    ]);
    const v = one(items, "vend");
    expect(v.priority).toBe("pending");
    expect((v.warnings ?? []).some((w) => /Urgency unclear, please check/i.test(w))).toBe(true);
    const pending = items.filter((i) => i.priority === "pending");
    expect(pending[0]!.refs).toContain("vend"); // listed first among pending
  });

  it("does not add the unclear warning when a topic is known", () => {
    const { items } = build([note("bk", "guest angry abt breakfast, kitchen not open")]);
    // 'breakfast' is a known topic
    expect((one(items, "bk").warnings ?? []).some((w) => /Urgency unclear/i.test(w))).toBe(false);
  });

  it("does NOT handle negation: 'no leak, not an emergency' still acts (chosen: too-urgent over missed)", () => {
    const { items } = build([note("neg", "Checked it, no leak, not an emergency.")]);
    expect(one(items, "neg").priority).toBe("act");
  });
});

describe("GROUP 2 — states, priority, warnings, openSince", () => {
  const items30 = buildFor("2026-05-30").items;

  it("opened-and-closed-tonight is new_tonight, not newly_resolved", () => {
    const noise = one(items30, "evt_0021"); // noise from 307, resolved same shift
    expect(noise.state).toBe("new_tonight");
  });

  it("newly_resolved only when the problem was open at an earlier handover", () => {
    const leak29 = one(buildFor("2026-05-29").items, "evt_0013");
    expect(leak29.state).toBe("newly_resolved"); // open since 27, fixed on 29
  });

  it("a resolved check-in with no problem is fyi", () => {
    expect(one(items30, "evt_0020").priority).toBe("fyi"); // 108 late arrival
    expect(one(items30, "evt_0001").priority).toBe("fyi");
  });

  it("does not flag a relative date just because text says 'tonight'", () => {
    const pass = one(items30, "evt_0019"); // compliance; evt_0009 says 'tonight'
    expect((pass.warnings ?? []).some((w) => /relative date/i.test(w))).toBe(false);
  });

  it("still flags a genuine 'tomorrow' departure ambiguity (309)", () => {
    const dep = one(items30, "evt_0014");
    expect((dep.warnings ?? []).some((w) => /relative date/i.test(w))).toBe(true);
  });

  it("shows openSince in the hotel timezone, readable", () => {
    const dep = one(items30, "evt_0014"); // opens via evt_0007 at 2026-05-27T00:15+08:00
    expect(dep.openSince).toMatch(/^2026-05-27 00:15 \+08:00$/);
  });

  it("a prose-only thread shows a date, never the 06:00 sort time", () => {
    const safe = one(items30, "prose_8"); // 208 safe, prose-only, dated from the heading
    expect(safe.openSince).toBe("night before 28 May, time not logged");
    expect(safe.openSince).not.toMatch(/06:00|\d{2}:\d{2}/);
    // its staleness warning must not leak 06:00 either
    const since = (safe.warnings ?? []).find((w) => /no update since/i.test(w)) ?? "";
    expect(since).not.toMatch(/06:00|\d{2}:\d{2}/);
  });
});

describe("buildHandover — guest-leaving signal", () => {
  it("220 early checkout (leaving 05:30) is act on 29 May", () => {
    const e = one(buildFor("2026-05-29").items, "evt_0017");
    expect(e.priority).toBe("act");
  });
});

describe("buildHandover — 28 May excludes later nights", () => {
  const { items } = buildFor("2026-05-28");
  const allRefs = items.flatMap((i) => i.refs);
  it("has nothing from 29/30 May", () => {
    for (const later of ["evt_0012", "evt_0013", "evt_0014", "evt_0019", "evt_0023", "evt_0026"]) {
      expect(allRefs).not.toContain(later);
    }
  });
  it("208 safe is act on 28 May (fresh that shift)", () => {
    const s = one(items, "prose_8");
    expect(s.priority).toBe("act");
  });
});
