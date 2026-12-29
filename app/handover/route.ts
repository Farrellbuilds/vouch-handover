import { NextResponse } from "next/server";
import {
  EMPTY_FEED_WARNING,
  isEmptyFeed,
  parseHandoverBody,
} from "@/lib/parse";
import { cutoffInstant, filterToCutoff } from "@/lib/time";
import { extractEntries, type ExtractionResult } from "@/lib/extract";
import { buildHandover } from "@/lib/threads";
import type { HandoverResponse } from "@/lib/schema";

export const runtime = "nodejs";

const EMPTY_EXTRACTION: ExtractionResult = {
  entries: [],
  sources: {},
  warnings: [],
  fromCache: false,
};

export async function POST(req: Request): Promise<Response> {
  const rawBody = await req.text();

  const parsed = parseHandoverBody(rawBody);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.message }, { status: parsed.status });
  }
  const { data } = parsed;

  if (isEmptyFeed(data)) {
    const body: HandoverResponse = {
      morningDate: data.morningDate,
      items: [],
      sources: {},
      warnings: [EMPTY_FEED_WARNING],
    };
    return NextResponse.json(body, { status: 200 });
  }

  const cutoff = cutoffInstant(data.morningDate, data.hotel.timezone);
  const inWindow = filterToCutoff(data.events, cutoff);

  let extraction: ExtractionResult;
  try {
    extraction = await extractEntries(data.proseText);
  } catch (err) {
    // Claude failed after its one retry. Return 502 with partial items built
    // from the structured events only. Must NOT look like a valid empty handover.
    const partial = buildHandover(inWindow, EMPTY_EXTRACTION, data.hotel, data.morningDate);
    const body: HandoverResponse = {
      morningDate: data.morningDate,
      items: partial.items,
      sources: partial.sources,
      warnings: [
        ...partial.warnings,
        "Extraction of the free-text log failed; prose items are missing. Retry.",
      ],
      partial: true,
    };
    return NextResponse.json(
      { ...body, error: err instanceof Error ? err.message : "extraction failed" },
      { status: 502 },
    );
  }

  const built = buildHandover(inWindow, extraction, data.hotel, data.morningDate);
  const body: HandoverResponse = {
    morningDate: data.morningDate,
    items: built.items,
    sources: built.sources,
    warnings: built.warnings,
  };
  return NextResponse.json(body, { status: 200 });
}
