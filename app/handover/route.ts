import { NextResponse } from "next/server";
import {
  EMPTY_FEED_WARNING,
  isEmptyFeed,
  parseHandoverBody,
} from "@/lib/parse";
import { cutoffInstant, filterToCutoff } from "@/lib/time";
import { extractEntries, isCached, type ExtractionResult } from "@/lib/extract";
import { takeLastUsage } from "@/lib/anthropic";
import { spendModelCall, BUDGET_WARNING } from "@/lib/budget";
import { buildHandover } from "@/lib/threads";
import { logStage, newRequestId } from "@/lib/logger";
import type { HandoverResponse, HandoverItem } from "@/lib/schema";

export const runtime = "nodejs";

const EMPTY_EXTRACTION: ExtractionResult = {
  entries: [],
  sources: {},
  warnings: [],
  fromCache: false,
};

const priorityCounts = (items: HandoverItem[]) => ({
  items: items.length,
  act: items.filter((i) => i.priority === "act").length,
  pending: items.filter((i) => i.priority === "pending").length,
  fyi: items.filter((i) => i.priority === "fyi").length,
});

export async function POST(req: Request): Promise<Response> {
  const requestId = newRequestId();
  const t0 = Date.now();
  const rawBody = await req.text();

  const parsed = parseHandoverBody(rawBody);
  if (!parsed.ok) {
    logStage({
      requestId,
      hotelId: "unknown",
      morningDate: "unknown",
      stage: "validate",
      status: parsed.status,
      note: "rejected",
    });
    return NextResponse.json({ error: parsed.message }, { status: parsed.status });
  }
  const { data } = parsed;
  const base = { requestId, hotelId: data.hotel.id, morningDate: data.morningDate };

  if (isEmptyFeed(data)) {
    logStage({ ...base, stage: "respond", status: 200, note: "empty-feed" });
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
  logStage({
    ...base,
    stage: "validate",
    status: 200,
    counts: { events: data.events.length, inWindow: inWindow.length, proseChars: data.proseText.length },
  });

  // Demo cost guard: a fresh (uncached) model call needs budget. A cached
  // result or an empty prose costs nothing and is always allowed.
  const needsFreshCall = data.proseText.trim().length > 0 && !isCached(data.proseText);
  if (needsFreshCall && !spendModelCall()) {
    // Treat a reached budget like a model failure: non-2xx + partial, so the
    // page shows the red "incomplete" banner rather than a clean handover.
    const built = buildHandover(inWindow, EMPTY_EXTRACTION, data.hotel, data.morningDate);
    logStage({ ...base, stage: "respond", status: 503, note: "budget-reached", counts: priorityCounts(built.items) });
    const body: HandoverResponse = {
      morningDate: data.morningDate,
      items: built.items,
      sources: built.sources,
      warnings: [...built.warnings, BUDGET_WARNING],
      partial: true,
    };
    return NextResponse.json({ ...body, error: BUDGET_WARNING }, { status: 503 });
  }

  let extraction: ExtractionResult;
  const tExtract = Date.now();
  try {
    extraction = await extractEntries(data.proseText);
  } catch (err) {
    logStage({
      ...base,
      stage: "extract",
      status: 502,
      durationMs: Date.now() - tExtract,
      tokens: takeLastUsage(),
      note: "extraction-failed",
    });
    const partial = buildHandover(inWindow, EMPTY_EXTRACTION, data.hotel, data.morningDate);
    logStage({ ...base, stage: "respond", status: 502, counts: priorityCounts(partial.items), durationMs: Date.now() - t0 });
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

  const dropped = extraction.warnings.filter((w) => /^Dropped/.test(w)).length;
  logStage({
    ...base,
    stage: "extract",
    status: 200,
    durationMs: Date.now() - tExtract,
    tokens: takeLastUsage(),
    fromCache: extraction.fromCache,
    counts: { proseEntries: extraction.entries.length, droppedQuotes: dropped, warnings: extraction.warnings.length },
  });

  const built = buildHandover(inWindow, extraction, data.hotel, data.morningDate);
  logStage({ ...base, stage: "build", counts: priorityCounts(built.items) });

  const body: HandoverResponse = {
    morningDate: data.morningDate,
    items: built.items,
    sources: built.sources,
    warnings: built.warnings,
  };
  logStage({ ...base, stage: "respond", status: 200, counts: priorityCounts(built.items), durationMs: Date.now() - t0 });
  return NextResponse.json(body, { status: 200 });
}
