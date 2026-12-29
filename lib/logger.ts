/**
 * Structured logging: one JSON line per stage so another builder or an agent
 * can debug a bad handover in production (which hotel, which night, why).
 *
 * Privacy: we log counts, categories and durations only. We never log guest
 * names or the full log text. Dropped entries are logged as a count, not their
 * raw quote (quotes can contain guest names).
 */
export interface StageLog {
  requestId: string;
  hotelId: string;
  morningDate: string;
  stage: "validate" | "extract" | "build" | "respond";
  status?: number;
  counts?: Record<string, number>;
  durationMs?: number;
  tokens?: { input: number; output: number } | null;
  fromCache?: boolean;
  note?: string;
}

export function newRequestId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `req_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export function logStage(entry: StageLog): void {
  // eslint-disable-next-line no-console
  console.log(JSON.stringify({ ts: new Date().toISOString(), ...entry }));
}
