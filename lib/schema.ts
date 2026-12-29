import { z } from "zod";

export const MAX_PROSE_CHARS = 20_000;

// A fixed UTC offset like "+08:00" or "-05:30". The brief's hotels use this form.
const timezoneOffset = z
  .string()
  .regex(/^[+-]\d{2}:\d{2}$/, "timezone must be a UTC offset like +08:00");

// ISO-8601 instant that MUST carry an explicit offset (or Z), and must parse to
// a real moment in time. A bare date ("2026-05-30") or a local time with no
// offset is rejected, because the cutoff compares absolute instants.
const isoTimestamp = z
  .string()
  .regex(
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/,
    "timestamp must be ISO-8601 with an offset, e.g. 2026-05-30T02:40:00+08:00",
  )
  .refine((s) => !Number.isNaN(Date.parse(s)), "timestamp is not a real date/time");

// Calendar date "YYYY-MM-DD" that is a real date (rejects 2026-13-40).
const calendarDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "date must be YYYY-MM-DD")
  .refine((s) => {
    const [y, m, d] = s.split("-").map(Number) as [number, number, number];
    const dt = new Date(Date.UTC(y, m - 1, d));
    return (
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() === m - 1 &&
      dt.getUTCDate() === d
    );
  }, "date is not a real calendar date");

export const hotelSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  timezone: timezoneOffset,
  rooms: z.number().int().positive().optional(),
});

// Event shape is kept generic on purpose: `type` and `status` are free strings
// so unseen hotels with different vocabularies still validate. room/guest are
// nullable because many real events have neither.
export const eventSchema = z.object({
  id: z.string().min(1),
  timestamp: isoTimestamp,
  type: z.string().min(1),
  room: z.string().nullable().optional().default(null),
  guest: z.string().nullable().optional().default(null),
  description: z.string(),
  status: z.string().optional().default("unknown"),
});

export const handoverRequestSchema = z.object({
  hotel: hotelSchema,
  events: z.array(eventSchema).default([]),
  proseText: z.string().default(""),
  morningDate: calendarDate,
});

export type Hotel = z.infer<typeof hotelSchema>;
export type RawEvent = z.infer<typeof eventSchema>;
export type HandoverRequest = z.infer<typeof handoverRequestSchema>;

export interface HandoverItem {
  text: string;
  priority: "act" | "pending" | "fyi";
  state: "still_open" | "newly_resolved" | "new_tonight" | "resolved_earlier";
  refs: string[];
  openSince?: string;
  roomStatus?: string;
  warnings?: string[];
}

export interface SourceEntry {
  text: string;
}

export interface HandoverResponse {
  morningDate: string;
  items: HandoverItem[];
  sources: Record<string, SourceEntry>;
  warnings: string[];
  partial?: boolean;
}
