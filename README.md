# Night-Shift Handover

Generates an action-first morning handover for a hotel's overnight shift. It
ingests structured events and a free-text relief-staff log, reconciles issues
across nights, and returns items grouped as **act / pending / fyi** — every
statement traced back to a source the manager can inspect.

Built for the Vouch full-stack assessment.

- **Live browser view:** https://vouch-handover-kappa.vercel.app/
- **Live API:** `POST https://vouch-handover-kappa.vercel.app/handover`
- **Repo:** https://github.com/Farrellbuilds/vouch-handover

## Stack

Next.js (App Router) · TypeScript (strict) · zod · Vitest · Anthropic SDK
(`claude-sonnet-5-6`) · deployed on Vercel.

## Setup

```bash
npm install
```

Create `.env.local` in the project root with your Anthropic key:

```
ANTHROPIC_API_KEY=sk-ant-...
```

`.env.local` is gitignored — the key is never committed.

## Run

```bash
npm run dev        # http://localhost:3000  (browser view)
npm run build      # production build
npm start          # serve the production build
```

## Test

```bash
npm test           # unit + route tests, Claude fully mocked (no API cost)
npm run test:real  # one test that hits the LIVE Anthropic API (needs the key)
npm run typecheck  # tsc --noEmit
```

## API

`POST /handover` with a JSON body:

```json
{
  "hotel": { "id": "lumen-sg", "name": "Lumen Boutique Hotel", "timezone": "+08:00" },
  "events": [ /* structured events */ ],
  "proseText": "free-text night log (any language)",
  "morningDate": "2026-05-30"
}
```

Response:

```json
{
  "morningDate": "2026-05-30",
  "items": [
    { "text": "...", "priority": "act", "state": "still_open", "refs": ["evt_0014"],
      "openSince": "2026-05-27T00:15:00.000Z", "roomStatus": "OUT OF ORDER",
      "warnings": ["..."] }
  ],
  "sources": { "evt_0014": { "text": "original event description" } },
  "warnings": ["..."]
}
```

- `4xx` for malformed JSON, bad dates/timestamps/types; `413` if `proseText` > 20,000 chars.
- Empty feed → `200` with `["No input received; verify the feed."]` (never a false all-clear).
- Extraction failure → `502` with `partial: true` and events-only items (not a valid-looking empty handover).
- **Demo cost guard:** results are cached by prose hash, the page never calls the
  model on a plain page load/refresh (you click *Generate*), and a per-day
  model-call cap (`MAX_MODEL_CALLS_PER_DAY`, default 50) serves events-only once
  reached. The real backstop is a spend limit set in the Anthropic console.

### Sample curl

```bash
# empty feed -> 200 with a warning (not a false all-clear)
curl -s -X POST "https://vouch-handover-kappa.vercel.app/handover" \
  -H 'content-type: application/json' \
  -d '{"hotel":{"id":"lumen-sg","name":"Lumen Boutique Hotel","timezone":"+08:00"},"events":[],"proseText":"","morningDate":"2026-05-30"}'
```

For a full handover from the sample data, build the body from the data files and
POST it:

```bash
node scripts/build-body.mjs 2026-05-30 > body-30.json
curl -s -X POST "https://vouch-handover-kappa.vercel.app/handover" \
  -H 'content-type: application/json' --data-binary @body-30.json
```

## Project layout

```
app/handover/route.ts      POST /handover (validate → cutoff → extract → reconcile)
app/page.tsx               server page; loads sample data, renders the view
app/components/            HandoverClient (UI), SourceText (safe plain-text render)
lib/schema.ts              zod request schema + response types
lib/parse.ts               ordered validation gate (400 / 413 / empty-feed)
lib/time.ts                07:00 hotel-tz cutoff, sort, "tonight" window
lib/extract.ts             Claude extraction + code-side grounding checks + cache
lib/threads.ts             topic/room threading, cross-night state, priority
lib/anthropic.ts           SDK client, model id, prompt version, token usage
lib/cache.ts               warm-instance result cache keyed by prose hash
lib/logger.ts              one JSON line per stage
```

See `DECISIONS.md` for tradeoffs and `AGENTS.md` for how to work in this repo.
