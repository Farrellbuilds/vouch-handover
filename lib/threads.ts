import type { RawEvent, Hotel, HandoverItem, SourceEntry } from "./schema";
import type { ExtractionResult } from "./extract";
import { cutoffInstant, tonightStart, formatInTz, formatNightBefore } from "./time";

// ---- Medical/incident entries (guest felt unwell, declined ambulance, logged
// for awareness). Priority is a judgement call the brief asks the manager to
// confirm.
// Default below; the item always carries a warning flagging it for review.
export const INCIDENT_DEFAULT_PRIORITY: HandoverItem["priority"] = "act";

type OpenState = "open" | "closed" | "uncertain";

interface UEntry {
  ref: string;
  source: "event" | "prose";
  tsMs: number | null; // null = prose whose night date could not be parsed
  topic: string;
  rooms: string[];
  text: string; // grounded short summary
  rawText: string; // original text, for the sources map
  openState: OpenState;
  roomStatus?: string;
  relativeDate: boolean;
  kind: string;
}

// ---------- topic + room extraction ----------

export function topicOf(text: string): string {
  const t = text.toLowerCase();
  if (/did not match|name.*match|booking name|mismatch/.test(t)) return "identity";
  if (/no.?show/.test(t) || /guaranteed booking/.test(t)) return "no-show";
  if (/deposit/.test(t)) return "deposit";
  if (/passport|immigration|scan|reporting/.test(t)) return "compliance";
  if (/aircon|compressor|cooling|air-con/.test(t)) return "aircon";
  if (/leak|water|corridor|drip|soaked|flood/.test(t)) return "leak";
  if (/safe|保险箱/.test(t)) return "safe";
  if (/wifi|wi-fi/.test(t)) return "wifi";
  if (/basin|crack|damage/.test(t)) return "damage";
  if (/noise/.test(t)) return "noise";
  if (/unwell|medication|ambulance|incident|felt/.test(t)) return "incident";
  if (/parcel|holding|front desk for/.test(t)) return "parcel";
  if (/breakfast|kitchen/.test(t)) return "breakfast";
  if (/walk.?in/.test(t)) return "walk-in";
  if (/keycard|lost card/.test(t)) return "keycard";
  if (/check.?in|checked in|arrival|late arrival/.test(t)) return "check-in";
  if (/early.?checkout|refund.*invoice|leaving \d/.test(t)) return "checkout";
  if (/goodwill|credit|ignore all|all clear|system note/.test(t)) return "guest-note";
  return "other";
}

export function roomTokensOf(text: string, roomField?: string | null): string[] {
  const rooms = new Set<string>();
  if (roomField) rooms.add(roomField);
  // Capture 3-digit room-like numbers, but skip money amounts (SGD / $ prefixed).
  const re = /(SGD\s*|\$\s*)?\b(\d{3})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[1]) continue; // preceded by a currency marker -> an amount, not a room
    rooms.add(m[2]!);
  }
  return [...rooms];
}

// Only forward-shifting words create a genuinely ambiguous date (which calendar
// day is "tomorrow"?). "tonight"/"this morning" refer to the current shift and
// are not ambiguous, so they must not trigger the warning.
const RELATIVE_DATE = /\btomorrow\b|\btmr\b|明天/i;
const OUT_OF_ORDER = /out of order/i;

// ---------- night-heading date parsing (prose) ----------

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Parse "... morning Thu 28 May ..." into an instant at 06:00 in the hotel tz. */
export function parseProseInstant(
  heading: string | null,
  year: number,
  timezone: string,
): number | null {
  if (!heading) return null;
  const m = heading.match(/morning\s+(?:[A-Za-z]+\s+)?(\d{1,2})\s+([A-Za-z]{3})/i);
  if (!m) return null;
  const day = Number(m[1]);
  const mon = MONTHS[m[2]!.slice(0, 3).toLowerCase()];
  if (mon === undefined || Number.isNaN(day)) return null;
  const mm = String(mon + 1).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  const ms = Date.parse(`${year}-${mm}-${dd}T06:00:00${timezone}`);
  return Number.isNaN(ms) ? null : ms;
}

// ---------- build unified entries ----------

function eventOpenState(status: string): OpenState {
  const s = status.toLowerCase();
  if (s === "resolved") return "closed";
  if (s === "unresolved" || s === "pending") return "open";
  return "uncertain";
}

function proseOpenState(s: "open" | "fixed" | "uncertain"): OpenState {
  return s === "fixed" ? "closed" : s === "open" ? "open" : "uncertain";
}

// ---------- union-find grouping ----------

class UF {
  private parent: number[];
  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }
  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]!]!;
      x = this.parent[x]!;
    }
    return x;
  }
  union(a: number, b: number): void {
    this.parent[this.find(a)] = this.find(b);
  }
}

function overlaps(a: string[], b: string[]): boolean {
  if (a.length === 0 && b.length === 0) return true; // same topic, both location-less
  return a.some((x) => b.includes(x));
}

// ---------- state + priority ----------

function isClearFix(e: UEntry, threadTopic: string): boolean {
  // A resolved check-in never closes another problem.
  if (e.topic === "check-in") return false;
  return e.openState === "closed" && e.topic === threadTopic;
}

interface Thread {
  entries: UEntry[];
  topic: string;
  rooms: string[];
  contradiction?: boolean;
}

function classifyState(
  thread: Thread,
  cutoffMs: number,
): {
  state: HandoverItem["state"];
  openSinceMs: number | null;
  // The entry openSinceMs came from. When it is prose, the instant is a 06:00
  // sort placeholder, not a logged time, so it must be shown as a date only.
  openSinceEntry: UEntry | null;
  resolved: boolean;
} {
  const dated = thread.entries.filter((e) => e.tsMs !== null) as (UEntry & {
    tsMs: number;
  })[];
  const sorted = [...dated].sort((a, b) => a.tsMs - b.tsMs);
  const latest = sorted[sorted.length - 1];
  const earliest = sorted[0];
  const tStart = tonightStart(new Date(cutoffMs)).getTime();

  const openedEarlier = earliest ? earliest.tsMs <= tStart : false;

  // A clear fix of a real problem.
  const resolved = latest ? isClearFix(latest, thread.topic) : false;
  if (resolved && latest) {
    // newly_resolved only if the problem was open at an earlier handover.
    // If it opened and closed on the same (most recent) shift, it is new_tonight.
    const state: HandoverItem["state"] = !openedEarlier
      ? "new_tonight"
      : latest.tsMs > tStart
        ? "newly_resolved"
        : "resolved_earlier";
    return {
      state,
      openSinceMs: earliest ? earliest.tsMs : null,
      openSinceEntry: earliest ?? null,
      resolved: true,
    };
  }

  // Everything closed but not a tracked "fix" (e.g. a check-in, a handled
  // noise call): informational, nothing to act on -> treat as done (fyi).
  const anyOpen = thread.entries.some(
    (e) => e.openState === "open" || e.openState === "uncertain",
  );
  if (!anyOpen && latest) {
    const state: HandoverItem["state"] = !openedEarlier ? "new_tonight" : "resolved_earlier";
    return { state, openSinceMs: null, openSinceEntry: null, resolved: true };
  }

  // open thread
  const firstMs = earliest ? earliest.tsMs : null;
  const allTonight =
    dated.length > 0 && dated.every((e) => e.tsMs > tStart);
  const state: HandoverItem["state"] = allTonight ? "new_tonight" : "still_open";
  return { state, openSinceMs: firstMs, openSinceEntry: earliest ?? null, resolved: false };
}

const ACT_SIGNALS =
  // "leaving" must be followed by a time/soon-ish word: "leaving for morning
  // team to decide" (evt_0010) is NOT a guest departure and must not match.
  /checks? out|check-?out|leaving\s+\d|leaving (?:at|today|this|tonight|early|soon)|departure|退房|赶飞机|deadline|48 hour|before checkout|overdue|past the|打不开|locked in|can't leave|stuck|保险箱|leak|drip|soaked|flood|refund.*invoice/i;

// Danger to people: always act when open, in English and Chinese. Broad on
// purpose — see the negation note in DECISIONS ("too urgent" beats "missed").
const DANGER_SIGNALS =
  /\bfire\b|\bsmoke\b|\bgas\b|emergency|evacuat|injur|violence|violent|trapped|火灾|起火|冒烟|煤气|瓦斯|紧急|疏散|受伤|暴力|被困/i;

// Topics code could not classify. Used both to keep them from merging and to
// flag an open one whose urgency is unknown.
const GENERIC_TOPICS = new Set(["other", "uncovered"]);

// NOTE: deliberately does NOT include "all clear" — that phrase appears inside
// the injected guest note (evt_0026) and must never downgrade anything.
const FYI_SIGNALS =
  /waiv|do not charge|does not charge|prepaid|holding a parcel|parcel at front|recommended nearby|turned away|apologi|noise stopped|logged for awareness/i;

function basePriority(
  thread: Thread,
  resolved: boolean,
): HandoverItem["priority"] {
  if (resolved) return "fyi";
  if (thread.contradiction) return "pending";
  const blob = thread.entries.map((e) => `${e.rawText} ${e.text}`).join(" ");

  if (DANGER_SIGNALS.test(blob)) return "act"; // danger to people wins
  if (thread.topic === "incident") return INCIDENT_DEFAULT_PRIORITY;
  if (FYI_SIGNALS.test(blob) && !ACT_SIGNALS.test(blob)) return "fyi";
  if (ACT_SIGNALS.test(blob)) return "act";
  return "pending";
}

// ---------- item text ----------

function buildText(
  thread: Thread,
  priority: HandoverItem["priority"],
): string {
  const dated = [...thread.entries].sort(
    (a, b) => (a.tsMs ?? -Infinity) - (b.tsMs ?? -Infinity),
  );
  const headline = thread.contradiction
    ? dated.map((e) => e.text).join(" || CONFLICTS WITH: ")
    : (dated[dated.length - 1] ?? thread.entries[0])!.text;
  const suffix =
    priority === "act"
      ? " — needs action this morning."
      : priority === "pending"
        ? " — open, can wait; monitor."
        : " — no action needed.";
  const roomStr = thread.rooms.length ? `[${thread.rooms.join(", ")}] ` : "";
  return `${roomStr}${headline}${suffix}`;
}

// ---------- passport / 48h detail (grounded in check-in events) ----------

function passportDetail(
  thread: Thread,
  allEvents: RawEvent[],
  cutoffMs: number,
): string[] {
  const notes: string[] = [];
  const rooms = thread.rooms;
  const checkIns = allEvents.filter((e) =>
    /check.?in|arrival/i.test(e.type) || /checked in|check-in|late arrival/i.test(e.description),
  );
  // Only mention a deadline if an entry inside this thread states one. We take
  // the number of hours from the source text rather than hard-coding it.
  const blob = thread.entries.map((e) => `${e.rawText} ${e.text}`).join(" ");
  const dl = blob.match(/(\d+)[\s-]?hour/i);
  const deadlineHours = dl ? Number(dl[1]) : null;

  const missing: string[] = [];
  if (deadlineHours !== null) {
    const past: string[] = [];
    for (const room of rooms) {
      const ci = checkIns.find((e) => e.room === room);
      if (!ci) {
        missing.push(room);
        continue;
      }
      const age = cutoffMs - Date.parse(ci.timestamp);
      if (age > deadlineHours * 3600 * 1000) past.push(`${room} (checked in ${ci.timestamp})`);
    }
    if (past.length) notes.push(`Past the ${deadlineHours}-hour reporting deadline: ${past.join(", ")}.`);
    if (missing.length) notes.push(`Check-in time not logged for: ${missing.join(", ")}.`);
  }
  return notes;
}

// ---------- main ----------

export interface BuildResult {
  items: HandoverItem[];
  sources: Record<string, SourceEntry>;
  warnings: string[];
}

export function buildHandover(
  eventsInWindow: RawEvent[],
  extraction: ExtractionResult,
  hotel: Hotel,
  morningDate: string,
): BuildResult {
  const warnings = [...extraction.warnings];
  const cutoffMs = cutoffInstant(morningDate, hotel.timezone).getTime();
  const year = Number(morningDate.slice(0, 4));

  const master: Record<string, SourceEntry> = {};
  const uentries: UEntry[] = [];

  for (const ev of eventsInWindow) {
    master[ev.id] = { text: ev.description };
    uentries.push({
      ref: ev.id,
      source: "event",
      tsMs: Date.parse(ev.timestamp),
      topic: topicOf(`${ev.type} ${ev.description}`),
      rooms: roomTokensOf(ev.description, ev.room),
      text: ev.description,
      rawText: ev.description,
      openState: eventOpenState(ev.status),
      roomStatus: OUT_OF_ORDER.test(ev.description) ? "OUT OF ORDER" : undefined,
      relativeDate: RELATIVE_DATE.test(ev.description),
      kind: ev.type,
    });
  }

  // Date every prose entry we can, then derive the log's own shift as the
  // earliest dated entry. Undated entries (e.g. greetings, "Few things to pass
  // on:") inherit that instant, so prose never surfaces on a morning before the
  // log was written.
  const proseParsed = extraction.entries.map((pe) =>
    parseProseInstant(pe.nightHeading, year, hotel.timezone),
  );
  const dated = proseParsed.filter((x): x is number => x !== null);
  const proseLogInstant = dated.length ? Math.min(...dated) : null;

  extraction.entries.forEach((pe, i) => {
    master[pe.id] = { text: pe.quote };
    const parsed = proseParsed[i]!;
    if (pe.nightHeading && parsed === null) {
      warnings.push(`Could not parse the night date for a prose entry: "${pe.nightHeading}"`);
    }
    const tsMs = parsed ?? proseLogInstant;
    if (tsMs !== null && tsMs > cutoffMs) return; // prose from a later shift
    uentries.push({
      ref: pe.id,
      source: "prose",
      tsMs,
      topic: topicOf(`${pe.quote} ${pe.text}`),
      rooms: roomTokensOf(pe.quote, pe.room),
      text: pe.text,
      rawText: pe.quote,
      openState: proseOpenState(pe.openState),
      relativeDate: RELATIVE_DATE.test(pe.quote),
      kind: pe.synthetic ? "prose-uncovered" : "prose",
    });
  });

  // ---- contradiction pass: same room asserted both occupied and vacated ----
  const OCCUPIED = /in-house|in house|still shows|staying|checked in through|系统/i;
  const VACATED = /empty|not slept|ajar|no luggage|reconcile|checked out early|left/i;
  const usedInContradiction = new Set<string>();
  const threads: Thread[] = [];

  const roomsSeen = new Set(uentries.flatMap((e) => e.rooms));
  for (const room of roomsSeen) {
    const here = uentries.filter((e) => e.rooms.includes(room));
    const occ = here.find((e) => OCCUPIED.test(e.rawText));
    const vac = here.find((e) => VACATED.test(e.rawText));
    if (occ && vac && occ !== vac && vac.openState !== "closed") {
      threads.push({
        entries: [occ, vac],
        topic: "room-status-conflict",
        rooms: [room],
        contradiction: true,
      });
      usedInContradiction.add(occ.ref);
      usedInContradiction.add(vac.ref);
    }
  }

  // ---- union-find grouping for the rest, within a topic, by room overlap ----
  // Generic buckets are not a shared problem: two "other"/"uncovered" entries
  // must never merge, even with a shared or absent room (e.g. "lift is stuck"
  // and "coffee machine is broken" stay separate items).
  const rest = uentries.filter((e) => !usedInContradiction.has(e.ref));
  const uf = new UF(rest.length);
  for (let i = 0; i < rest.length; i++) {
    for (let j = i + 1; j < rest.length; j++) {
      const t = rest[i]!.topic;
      if (t === rest[j]!.topic && !GENERIC_TOPICS.has(t) && overlaps(rest[i]!.rooms, rest[j]!.rooms)) {
        uf.union(i, j);
      }
    }
  }
  const groups = new Map<number, UEntry[]>();
  for (let i = 0; i < rest.length; i++) {
    const r = uf.find(i);
    (groups.get(r) ?? groups.set(r, []).get(r)!).push(rest[i]!);
  }
  for (const entries of groups.values()) {
    threads.push({
      entries,
      topic: entries[0]!.topic,
      rooms: [...new Set(entries.flatMap((e) => e.rooms))].sort(),
    });
  }

  // ---- build items ----
  const items: HandoverItem[] = [];
  const unclear = new Set<HandoverItem>();
  for (const thread of threads) {
    const { state, openSinceMs, openSinceEntry, resolved } = classifyState(thread, cutoffMs);
    let priority = basePriority(thread, resolved);

    const itemWarnings: string[] = [];

    // staleness: an act item with no update on the most recent shift drops to
    // pending but stays on the list, with "no update since".
    const latestEntry = [...thread.entries]
      .filter((e) => e.tsMs !== null)
      .sort((a, b) => a.tsMs! - b.tsMs!)
      .pop();
    const latestMs = latestEntry ? latestEntry.tsMs! : -Infinity;
    const tStart = tonightStart(new Date(cutoffMs)).getTime();
    // Prose/typed notes carry only a night date; show that, never the 06:00
    // sort placeholder. Structured events keep their real logged time.
    const showInstant = (ms: number, e: UEntry | null | undefined): string =>
      e && e.source === "prose"
        ? formatNightBefore(ms, hotel.timezone)
        : formatInTz(ms, hotel.timezone);
    const openSinceStr =
      openSinceMs !== null ? showInstant(openSinceMs, openSinceEntry) : undefined;
    // Incidents keep the priority the manager chose; they are not downgraded
    // for staleness (a flagged medical incident should not quietly drop).
    if (priority === "act" && !resolved && latestMs <= tStart && thread.topic !== "incident") {
      priority = "pending";
      const since = latestEntry
        ? showInstant(latestMs, latestEntry)
        : "an unknown date";
      itemWarnings.push(`No update since ${since}.`);
    }

    if (thread.contradiction) {
      itemWarnings.push(
        "Entries disagree and no one confirmed which is right; manager to verify. Do not assume the guest left.",
      );
    }
    if (thread.topic === "incident") {
      itemWarnings.push(
        "Medical/incident entry — priority is a judgement call; confirm with manager.",
      );
    }
    if (thread.entries.some((e) => e.relativeDate)) {
      itemWarnings.push(
        'Contains a relative date ("tomorrow"); the exact calendar day is ambiguous (it was written overnight, so "tomorrow" could be either date) — verify before acting, do not assume.',
      );
    }

    // An open note we could not classify and that shows no urgency: keep it
    // pending, but flag it and float it to the top of the pending list so a
    // human looks at it first.
    const urgencyUnclear =
      priority === "pending" && !resolved && GENERIC_TOPICS.has(thread.topic);
    if (urgencyUnclear) itemWarnings.push("Urgency unclear, please check");

    let text = buildText(thread, priority);
    if (thread.topic === "compliance") {
      const detail = passportDetail(thread, eventsInWindow, cutoffMs);
      if (detail.length) text += " " + detail.join(" ");
    }

    const roomStatus = thread.entries.find((e) => e.roomStatus)?.roomStatus;

    const item: HandoverItem = {
      text,
      priority,
      state,
      refs: thread.entries.map((e) => e.ref),
      ...(openSinceStr ? { openSince: openSinceStr } : {}),
      ...(roomStatus ? { roomStatus } : {}),
      ...(itemWarnings.length ? { warnings: itemWarnings } : {}),
    };
    items.push(item);
    if (urgencyUnclear) unclear.add(item);
  }

  // order: act, pending, fyi; within a priority, unclear-urgency items first.
  const rank = { act: 0, pending: 1, fyi: 2 } as const;
  items.sort(
    (a, b) =>
      rank[a.priority] - rank[b.priority] ||
      (unclear.has(a) ? 0 : 1) - (unclear.has(b) ? 0 : 1),
  );

  // sources: only the referenced ids
  const sources: Record<string, SourceEntry> = {};
  for (const it of items) for (const r of it.refs) if (master[r]) sources[r] = master[r]!;

  return { items, sources, warnings };
}
