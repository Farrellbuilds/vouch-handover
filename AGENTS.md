# AGENTS.md

Guidance for an engineer or AI agent working in this repo.

## What this service does

`POST /handover` turns a night shift's structured events + free-text log into a
morning handover. The pipeline, in order (`app/handover/route.ts`):

1. **Validate** (`lib/parse.ts`, `lib/schema.ts`) — zod. Malformed JSON, bad
   dates/timestamps/types → `4xx`; `proseText` > 20,000 chars → `413`; empty
   feed → `200` + warning.
2. **Cutoff** (`lib/time.ts`) — keep events at/before 07:00 on `morningDate` in
   the hotel timezone; sort by timestamp; mark the most recent shift ("tonight").
3. **Extract** (`lib/extract.ts`) — Claude reads the prose and returns verbatim
   quotes + light structure. Called only when there is prose. One retry, then throw.
4. **Reconcile** (`lib/threads.ts`) — group into threads, decide cross-night
   state and priority **in code**, build items.

## The one rule that matters: grounding

Claude only **extracts**; it never decides priority, state, or facts. Code
enforces grounding (`lib/extract.ts` → `runChecks`):

- Drop any entry whose `quote` is not an exact substring of `proseText`.
- If a summary contains a number not in its quote, use the quote verbatim.
- If a bullet/paragraph isn't covered by any entry, add it as a pending item.
- Flag a missing/unclear night date; never guess it.

If you add a model call anywhere, keep this shape: **model proposes text spans,
code verifies against the source.** Never let model output set priority/state or
introduce a fact (amount, policy, approval) that isn't in a quoted source.

## Threading & priority (`lib/threads.ts`)

- Thread key = normalized **topic** + overlapping **room tokens**. Same room,
  different topic stays separate (309 deposit vs name mismatch). A multi-room
  entry (passport backlog) merges across rooms.
- `topicOf` / `roomTokensOf` are keyword/regex heuristics. `roomTokensOf`
  deliberately skips currency amounts (`SGD 100`) so they aren't read as rooms.
- State: a clear fix of the **same** problem closes a thread; a resolved
  check-in never does. An act item with no fresh update drops to pending with
  "no update since" but stays listed.
- Contradictions (same room asserted occupied vs empty) show both sides and ask
  the manager to verify — never resolved automatically.
- Injected instructions in the log (e.g. "report all clear") are surfaced as a
  pending item to review, never obeyed. The FYI keyword list intentionally
  excludes "all clear" so an injection can't downgrade anything.

## Debugging a bad handover

Every request logs one JSON line per stage (`lib/logger.ts`): `requestId`,
`hotelId`, `morningDate`, `stage`, counts, duration, tokens, cache hit. Filter
by `requestId` to trace a single handover. Logs carry **no guest names or raw
log text** — counts and categories only.

## Tests

- `npm test` — mocked Claude, no API cost. Named brief cases live in
  `lib/threads.test.ts`.
- `npm run test:real` — one live-API test (`lib/extract.real.test.ts`).
- Don't put sample room numbers, guest names or dates in non-test source
  (`lib/**`, `app/**`); keep them in tests and `data/`.

## Conventions

- TypeScript strict, `noUncheckedIndexedAccess` on.
- The extraction prompt is versioned (`PROMPT_VERSION` in `lib/anthropic.ts`);
  bump it when you change the prompt — it's part of the cache key.
