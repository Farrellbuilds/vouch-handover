/**
 * A crude daily cap on live model calls, so a public demo URL can't drain the
 * API budget. Counter lives on globalThis (per warm instance), keyed by date.
 *
 * This is a demo guardrail, not real quota management — it resets on cold start
 * and is per-instance. The real backstop is a spend limit set in the Anthropic
 * console. Set MAX_MODEL_CALLS_PER_DAY to tune (default 50).
 */
const MAX = Number(process.env.MAX_MODEL_CALLS_PER_DAY ?? "50");

interface Budget {
  day: string;
  count: number;
}
const g = globalThis as unknown as { __modelBudget?: Budget };

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Try to reserve one model call. Returns false when the daily cap is reached. */
export function spendModelCall(): boolean {
  const day = today();
  if (!g.__modelBudget || g.__modelBudget.day !== day) {
    g.__modelBudget = { day, count: 0 };
  }
  if (g.__modelBudget.count >= MAX) return false;
  g.__modelBudget.count += 1;
  return true;
}

export const BUDGET_WARNING =
  "Daily model-call budget reached for this demo; the free-text log was not processed. Structured events only.";
