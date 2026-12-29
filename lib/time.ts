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

/** True when the event happened on the most recent shift (after tonightStart). */
export function isTonight(event: RawEvent, cutoff: Date): boolean {
  const t = Date.parse(event.timestamp);
  return t > tonightStart(cutoff).getTime() && t <= cutoff.getTime();
}
