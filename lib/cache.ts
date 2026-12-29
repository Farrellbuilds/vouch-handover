import { createHash } from "node:crypto";

/**
 * Cache of validated extraction results, keyed by a hash of
 * (proseText + model + promptVersion). Stored on globalThis so it survives
 * between requests on a warm serverless instance.
 *
 * Limitation: a warm Vercel instance only. A cold start or a second instance
 * starts empty. That is acceptable here (the cache is an optimisation, never a
 * correctness requirement) and is recorded in DECISIONS.md. Swap this module
 * for a shared store (KV/Redis) to make it durable across instances.
 */
export function cacheKey(
  proseText: string,
  model: string,
  promptVersion: string,
): string {
  return createHash("sha256")
    .update(`${model}\u0000${promptVersion}\u0000${proseText}`)
    .digest("hex");
}

interface GlobalCache {
  store: Map<string, unknown>;
}

const g = globalThis as unknown as { __handoverCache?: GlobalCache };
if (!g.__handoverCache) g.__handoverCache = { store: new Map() };
const cache = g.__handoverCache;

export function cacheGet<T>(key: string): T | undefined {
  return cache.store.get(key) as T | undefined;
}

/** Store a SUCCESSFUL result only. Never call this for a failed extraction. */
export function cacheSet<T>(key: string, value: T): void {
  cache.store.set(key, value);
}

/** Test helper. */
export function cacheClear(): void {
  cache.store.clear();
}
