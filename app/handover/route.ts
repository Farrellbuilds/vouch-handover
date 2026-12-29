import { NextResponse } from "next/server";
import {
  EMPTY_FEED_WARNING,
  isEmptyFeed,
  parseHandoverBody,
} from "@/lib/parse";
import { cutoffInstant, filterToCutoff } from "@/lib/time";
import type { HandoverResponse } from "@/lib/schema";

export const runtime = "nodejs";

export async function POST(req: Request): Promise<Response> {
  const rawBody = await req.text();

  const parsed = parseHandoverBody(rawBody);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: parsed.message },
      { status: parsed.status },
    );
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

  // Slices 2-3 add Claude extraction, threading, state and priority here.
  const body: HandoverResponse = {
    morningDate: data.morningDate,
    items: [],
    sources: {},
    warnings: [
      `Pipeline incomplete (slice 1): validated and applied 07:00 cutoff, ${inWindow.length} event(s) in window; extraction and reconciliation not yet wired.`,
    ],
  };
  return NextResponse.json(body, { status: 200 });
}
