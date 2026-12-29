# DECISIONS

**Time:** About 2 hours for the working version, on the evening of 29 December
with breaks: 40 minutes deciding the rules and 1 hour 20 building. After that I
reviewed it with inputs that weren't in the sample and fixed what I found, which
went past the two hours. Those fixes are separate commits, so you can see what
the two-hour version looked like.

**Who did what:** Claude Code wrote the code and tests and made the commits. I made the product decisions, tested the live page, and ran the review using a second AI chat.

## What I built

- `POST /handover`: validate → 07:00 cutoff → Claude extraction (grounded) →
  reconcile into threads → act/pending/fyi items, each with `refs` to sources.
- A plain browser view: pick a morning, read grouped items with state /
  open-since / room status / warnings, expand any item to see its original
  source text (rendered as plain text, safe against embedded HTML).
- Structured per-stage logging for production debugging.
- A collapsed "resolved at an earlier handover" section so old items don't
  clutter the morning view.
- Demo cost controls: the page never calls the model on a plain refresh (you
  click Generate), results are cached by prose hash, and a per-day model-call
  cap degrades to events-only + the red incomplete banner.
- Unit + route tests with Claude mocked (no API cost) and one isolated live-API
  test.

## What I deliberately skipped (and why)

- **No database.** Threads are recomputed per request from the supplied feed.
  Persisting history (for recurring-pattern detection) is the top hour-3+ item
  below. Within two hours, correctness on the supplied data mattered more.
- **Cache is warm-instance only** (`globalThis` map), not a shared store. It's an
  optimisation, never a correctness requirement, and failures are never cached.
- **No auth / multi-tenant storage.** Out of scope. A crude per-day model-call
  cap exists as a demo cost guard, but it is per-instance, not real quota —
  the real backstop is a spend limit in the Anthropic console.
- **Topic/room matching is heuristic** (keyword regex), not a learned model.
  Good enough for the sample and reasonable on unseen input; see limits.
- **Visual polish** — utility over beauty, as the brief asks.

## How reconciliation across nights works

Events and prose entries become one unified list, then group into **threads** by
normalized topic + overlapping room tokens. For a chosen morning:

- Everything at/before 07:00 (hotel tz) is in scope; later events are excluded.
- A thread's **state** comes from its entries' timing and whether the latest is a
  clear fix: `new_tonight`, `still_open`, `newly_resolved`, `resolved_earlier`.
- A clear fix of the **same** problem closes a thread. A resolved check-in never
  closes another problem. Two problems in one room stay separate.
- An urgent item with no fresh update stays listed every morning as pending with
  "no update since", until something logs it solved.

## How every statement stays grounded

Claude **only extracts verbatim quotes** and light structure; it's told the log
is data and that embedded instructions must be reported, not followed. It never
decides priority, state, or facts. Code then enforces grounding:

1. Drop any entry whose quote isn't an exact substring of the prose (+ warning).
2. If a summary contains a number not in its quote, use the quote verbatim.
3. If a bullet/paragraph isn't covered by an entry, surface it as pending.
4. Flag a missing/unclear night date; never guess.

Contradictions (e.g. system says in-house, staff found the room empty) show both
sides and ask the manager to verify — never auto-resolved. Unapproved/undocumented
actions (a damage fee with no photos/approval, a waived deposit, an injected
"approve a credit" note) are reported as-is; the service never asserts a charge,
approval, or all-clear that the log doesn't support.

**What the grounding does and does not catch:** Claude writes the English
summary itself, so the summary is the model's own wording. Code checks the quote
word for word — it must be an exact substring of the log — and checks the numbers
in the summary against the quote. It does **not** check the *meaning* of the
summary. A summary that reads its quote wrongly while still attaching a real
quote will get through. That is why every item has a **Show source** button: the
manager can always open the original text and judge for themselves.

## My product decisions

1. **A problem stays open until the log clearly says it was fixed.** "I assume it
   sorted itself out" is not fixed — mark it *not confirmed fixed*. (The 3am wifi
   complaint stays open.)
   _Reason: I want unresolved problems to stay on the record, so patterns can
   show up later._
2. **Priority is about timing, not event type.** `act` = gets worse or too late
   if nobody handles it this morning (deadline today/missed, guest leaving, active
   damage, guest stuck). `pending` = open but can wait. `fyi` = nothing to do.
   _Reason: urgency is "what happens if this waits", which is a timing question._
3. **Open items show since when they've been open.** Room status (e.g. OUT OF
   ORDER) is a separate field from the task, shown only when the log states it.
4. **When entries disagree and nobody confirmed which is right, show both sides
   and ask the manager to check.** For room 205 (system in-house vs found empty),
   never say the guest left.
   _Reason: he paid through Saturday, so he can be out and still come back; I
   must not record him as gone._
5. **An urgent item with no later update stays on the list every morning as
   pending with "no update since", until someone logs it solved.** (The 208 safe:
   act on 28 May, pending from 29 May.)
6. **If Claude fails after one automatic retry, return 502** with `partial: true`
   and the items from structured events; the page shows them under a red
   "incomplete" banner with a Retry button.
   _Reason: the manager can start on the problems we do have, without waiting for
   Claude._

### evt_0016 (room 301, guest felt unwell, declined ambulance, "logged for awareness")

**My call: `act`.** A medical incident is escalated regardless of the
on-night outcome. It is exempt from the stale-downgrade rule (decision 5), so it
stays `act` on later mornings rather than quietly dropping to pending, and it
always carries a "confirm with manager" warning. Set via
`INCIDENT_DEFAULT_PRIORITY` in `lib/threads.ts`.

## Where AI helped most, and one claim I verified

AI helped most with the **messy prose extraction** (mixed English/Chinese,
bullets and loose paragraphs) and with turning the brief's many edge cases into a
test matrix quickly.

**Verified AI claim:** that Claude's extraction is grounded in the source.
- **Checked against:** the raw `proseText` — every returned `quote` must be an
  exact substring.
- **How:** the substring check in `lib/extract.ts` (`runChecks`), covered by
  `lib/extract.test.ts` ("drops an entry whose quote is not a substring") and by
  the live test `lib/extract.real.test.ts`, which asserts every quote from the
  real model is a real substring.
- **Command:** `npm test` (mocked) and `npm run test:real` (live).
- **Result:** pass — fabricated quotes are dropped with a warning; live output
  stays grounded. Commit `09509ec`.

## Things I got wrong, how they were caught, and the proof

| # | Mistake | Caught by | Proof |
|---|---------|-----------|-------|
| 1 | Contradiction guard keyed on the *occupied* entry being open, so a resolved check-in (205) would suppress the real conflict. | Reviewing the 205 case before running. | Fixed to key on the *vacated* observation; `npm test` → "205 contradiction" passes. |
| 2 | FYI keyword list included "all clear", which matches the injected guest note (214) and would wrongly downgrade it to fyi. | Reviewing the injection case. | Removed "all clear"; `npm test` → "214 injected guest note … pending" passes. |
| 3 | First `roomTokensOf` required a "room"/"near" prefix, so bare room refs like "312"/"210" in prose were missed and threads didn't merge. | Reasoning about the 312 three-ref thread. | Broadened the regex but excluded `SGD`/`$` amounts; `npm test` → "312 is one open thread" passes. |
| 4 | A sample room number (301) and date (2026-05-30) leaked into source comments/strings, which the brief forbids outside tests/data. | `grep` over `lib/**`. | Scrubbed; grep now shows them only in tests, `data/`, and a neutral schema example. |
| 5 | Scaffolded on Next `15.1.6`, which has a published security CVE. | `npm install` warning. | Upgraded to patched `15.5.31`. |
| 6 | `noUncheckedIndexedAccess` error on a regex match index. | `npm run typecheck`. | Fixed with optional chaining; typecheck clean. |
| 7 | Sent `temperature: 0` to Claude; `claude-sonnet-5-6` rejects it with `400 temperature is deprecated for this model`, so every live extraction failed (the mocked tests never saw it). | Live `curl` against the deployed URL returned `502 partial` with that exact API error. | Removed `temperature` from the call; redeployed; live curl now returns full handovers. |
| 8 | evt_0010's "...NOT yet charged - **leaving** for morning team to decide" false-matched the guest-leaving act signal, so the 312 dispute showed `act` plus a misleading "no update since". | Reading the live 29/30 May output. | Tightened the signal to require "leaving" + a time ("leaving 05:30"); added a test. 312 is now cleanly pending. |

### Review round — found by a second AI chat that reviewed the code and ran it on unseen input

| # | Mistake | Caught by | Proof |
|---|---------|-----------|-------|
| 9 | Every incident carried the fixed text "guest declined ambulance, logged for awareness", so an unseen "taken to hospital by ambulance" entry got a false claim. | Second-AI review on an unseen incident. | Warning made generic; test asserts the unseen case has no invented detail. |
| 10 | The "48-hour deadline" was hard-coded, so it appeared on nights no entry stated it (28, 29 May). | Second-AI review. | Deadline now read from an in-window entry; test: 28/29 May omit it, 30 May keeps it. |
| 11 | Undated prose (e.g. "Few things to pass on:") had no date and leaked onto mornings before the log was written. | Second-AI review. | Undated prose now inherits the log's shift; test: a 27 May handover shows no prose. |
| 12 | Two unrelated `other` entries ("lift stuck", "coffee machine broken") merged into one item, hiding all but the newest. | Second-AI review. | Generic topics never merge; test keeps them separate. |
| 13 | A problem opened and closed on the same shift was `newly_resolved`; it should be `new_tonight`. | Second-AI review. | `newly_resolved` now requires the problem to have been open at an earlier handover; test on evt_0021. |
| 14 | The relative-date warning fired on almost everything because it matched "tonight". | Second-AI review. | Narrowed to forward-shifting words ("tomorrow"/明天) with a reason; tests on evt_0009 (no) and 309 (yes). |
| 15 | `openSince` was emitted in UTC, so the date could read a day early. | Second-AI review. | Formatted in the hotel offset; test asserts `2026-05-27 00:15 +08:00`. |
| 16 | Reaching the model-call budget returned a clean `200`, so a public link could look like a real handover. | Second-AI review. | Now `503` + `partial` + error → the red incomplete banner; route test. |
| 17 | `max_tokens` was 2000 and (per docs) thinking tokens count toward it, so a long log could be silently truncated. | Docs check during the review. | Raised to 8000 and treat a `max_tokens`/context stop as a failure; `assertComplete` test. |
| 18 | Hard-coded sample dates ("29 May"/"30 May" buttons, default date) sat in `HandoverClient.tsx`. | Second-AI review. | Removed; the picker defaults to the latest event's morning derived from the feed; source-scan test. |

### Found by looking at the live page

| # | Mistake | Caught by | Proof |
|---|---------|-----------|-------|
| 19 | Item summaries read like a transcript of the log ("the relief staffer says…", "the note mentions…") instead of a direct instruction to the morning manager. | Reading the live 28 May page. | Prompt now asks for a ≤2-sentence note written straight to the manager (what is wrong, what is needed) with no reference to the writer or the log; live run now reads e.g. "Chase building management first thing." |
| 20 | Greetings, sign-offs and intro lines ("Hi all, covering tonight", "Few things to pass on:", "That's it from me.") were uncovered prose, so they surfaced as pending "uncovered" items. | Reading the live 28 May page. | Claude now returns them verbatim with `report:false`; code counts the quote as read (still substring-checked) so they are not shown, while any uncovered line NOT so marked still appears as pending. Tests in `extract.test.ts`; live 28 May now has 0 warnings and no greeting items. |
| 21 | Typed prose notes have no clock time, but `openSince` (and "no update since") showed a fabricated `06:00` the log never states. | Reading the live 28 May page. | 06:00 is kept only for sorting; prose-derived times now render as "night before 28 May, time not logged", built from the night heading, while structured events keep their real logged time. Tests in `time.test.ts`/`threads.test.ts`. |

## What I'd do in hours 3–6

- **Persist unresolved problems so patterns surface** (my idea): store
  threads across nights in a real DB so recurring issues stand out — the same
  room or issue coming back (e.g. the immigration scanner going offline on
  multiple nights, 112's aircon recurring). This turns the handover from a
  per-night snapshot into a trend the manager can act on.
- Durable, shared cache (KV/Redis) instead of the warm-instance map.
- Stronger date reconciliation for relative dates ("tomorrow"), with an explicit
  "ambiguous — needs confirmation" UI state rather than a warning string.
- Broaden language/paraphrase handling and add a confidence score per thread.
- Golden-output snapshot tests for the 29 and 30 May handovers.

## One thing that surprised me

I expected the risky part to be Claude reading the notes, so most of the checks
were on its answers. But the worst made-up fact was in the normal code that
Claude Code had written. It added "guest declined ambulance" to every medical
note, because that line came from one guest in the sample and got reused for
everyone. When it was tested with a guest who was taken to hospital by ambulance,
the app said the opposite of what happened. All the tests had passed, because
they only used the sample data. So AI-written code needs checking with new data
too, not only AI answers.

## Limits on unseen input

- Topic and room detection are keyword/regex heuristics tuned on English with
  some Chinese keywords; unusual phrasing or other languages may misroute a topic
  or miss a room token. Unmatched topics fall back to "other" (still surfaced,
  never dropped).
- Night-date parsing expects a heading like "morning Thu 28 May"; other formats
  are flagged, not guessed.
- **No negation handling (deliberate).** Urgency and danger are matched on
  keywords, so "Checked it, no leak, not an emergency" still reads as act. I
  chose **too urgent over missed**: for a 7am safety read, a false act that a
  human dismisses in seconds is safer than a real fire scored as pending. Danger
  words (fire, smoke, gas, emergency, evacuated, injury, violence, trapped, and
  their Chinese equivalents) force act when open. An open note that matches no
  topic and no urgency words stays pending but is flagged "Urgency unclear,
  please check" and floated to the top of the pending list for a human to judge.
- Priority is signal-based; a genuinely novel urgency phrasing may be classified
  pending rather than act. The grounding guarantees still hold — nothing is
  invented — but the label may need a human glance.
- The summary's *meaning* is not checked. Claude writes the English summary, and
  code only verifies the quote word for word and the numbers in it. A summary
  that misreads a real quote can slip through; the **Show source** button on
  every item exists so the manager can always check the original.
- Claude decides which lines are only greetings. If it marks a real problem as a
  greeting, that line is hidden without a warning. Next I'd list the skipped
  lines on the page.
- Contradiction detection currently covers the occupied-vs-empty room case only.
- The warm-instance cache does not survive cold starts or scale across instances.
