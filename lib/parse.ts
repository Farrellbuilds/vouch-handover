import {
  handoverRequestSchema,
  MAX_PROSE_CHARS,
  type HandoverRequest,
} from "./schema";

export type ParseResult =
  | { ok: true; data: HandoverRequest }
  | { ok: false; status: number; message: string };

/**
 * Validate a raw request body string into a typed HandoverRequest.
 * Order matters:
 *   1. malformed JSON            -> 400
 *   2. proseText too large       -> 413 (checked BEFORE any model call)
 *   3. schema / type / date bad  -> 400
 */
export function parseHandoverBody(rawBody: string): ParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, message: "Malformed JSON in request body." };
  }

  // Size guard before validation so an oversized prose field is rejected cheaply.
  if (
    typeof parsed === "object" &&
    parsed !== null &&
    typeof (parsed as { proseText?: unknown }).proseText === "string" &&
    ((parsed as { proseText: string }).proseText.length > MAX_PROSE_CHARS)
  ) {
    return {
      ok: false,
      status: 413,
      message: `proseText exceeds ${MAX_PROSE_CHARS} characters.`,
    };
  }

  const result = handoverRequestSchema.safeParse(parsed);
  if (!result.success) {
    const message = result.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    return { ok: false, status: 400, message };
  }

  return { ok: true, data: result.data };
}

/** Empty feed: no events and no prose. Produces a warning, not a clear-all. */
export function isEmptyFeed(data: HandoverRequest): boolean {
  return data.events.length === 0 && data.proseText.trim().length === 0;
}

export const EMPTY_FEED_WARNING = "No input received; verify the feed.";
