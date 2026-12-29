import type { RawEvent } from "./schema";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The shift for `morningDate` ends at 07:00 in the hotel's timezone.
 * Returns that instant. Everything strictly after it is excluded.
 */
export function cutoffInstant(morningDate: string, timezone: string): Date {
  const iso = `${morningDate}T07:00:00${timezone}`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    throw new Error(`Cannot build cutoff from "${iso}"`);
  }
  return dt;
}

/**
 * "Tonight" = the most recent shift = after 07:00 the day before the morning.
 * So the window is (tonightStart, cutoff].
 */
export function tonightStart(cutoff: Date): Date {
  return new Date(cutoff.getTime() - DAY_MS);
}

/** Keep events at or before the cutoff instant, sorted oldest-first by timestamp. */
export function filterToCutoff(events: RawEvent[], cutoff: Date): RawEvent[] {
  return events
    .filter((e) => Date.parse(e.timestamp) <= cutoff.getTime())
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}

/**
 * Format an instant in a fixed-offset hotel timezone as a readable
 * "YYYY-MM-DD HH:mm +08:00". Avoids showing UTC (which can be a day off).
 */
export function formatInTz(ms: number, timezone: string): string {
  const m = timezone.match(/^([+-])(\d{2}):(\d{2})$/);
  if (!m) return new Date(ms).toISOString();
  const sign = m[1] === "-" ? -1 : 1;
  const offsetMin = sign * (Number(m[2]) * 60 + Number(m[3]));
  // Shift so the UTC fields of `shifted` read as the local wall-clock time.
  const shifted = new Date(ms + offsetMin * 60_000);
  return `${shifted.toISOString().slice(0, 16).replace("T", " ")} ${timezone}`;
}

/** True when the event happened on the most recent shift (after tonightStart). */
export function isTonight(event: RawEvent, cutoff: Date): boolean {
  const t = Date.parse(event.timestamp);
  return t > tonightStart(cutoff).getTime() && t <= cutoff.getTime();
}
