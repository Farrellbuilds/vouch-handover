import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-sonnet-5-6";

// Bump when the extraction prompt changes: it is part of the cache key, so a
// prompt change invalidates old cached results instead of serving stale ones.
export const PROMPT_VERSION = "v1";

/**
 * Treat a truncated response as a failure. `max_tokens` means the output hit
 * the limit; `model_context_window_exceeded` means it filled the context
 * window. In both cases the JSON is likely cut off, so we throw (the caller
 * retries once, then returns a 502 partial) rather than parse half an answer.
 * Note: with adaptive thinking, thinking tokens count toward max_tokens, which
 * is why max_tokens below is generous.
 */
export function assertComplete(stopReason: string | null): void {
  if (stopReason === "max_tokens" || stopReason === "model_context_window_exceeded") {
    throw new Error(`Model response was truncated (stop_reason: ${stopReason})`);
  }
}

/** A minimal text-completion function. Lets tests inject a fake model. */
export type Completer = (args: {
  system: string;
  user: string;
}) => Promise<string>;

let client: Anthropic | null = null;

// Token usage of the most recent live call, for structured logging.
// Null after a cached result or a mocked completer (no live call happened).
let lastUsage: { input: number; output: number } | null = null;
export function takeLastUsage(): { input: number; output: number } | null {
  const u = lastUsage;
  lastUsage = null;
  return u;
}

function getClient(): Anthropic {
  if (!client) {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set");
    client = new Anthropic({ apiKey });
  }
  return client;
}

/** The real model call. Claude has no tools here and returns plain text. */
export const liveCompleter: Completer = async ({ system, user }) => {
  const resp = await getClient().messages.create({
    model: MODEL,
    // Generous so a long log (and any adaptive-thinking tokens) can't truncate
    // the JSON. A truncated answer is caught below and treated as a failure.
    max_tokens: 8000,
    // NOTE: no `temperature` — it is deprecated for this model and the API
    // rejects the request with a 400 if it is sent.
    system,
    messages: [{ role: "user", content: user }],
  });
  lastUsage = {
    input: resp.usage.input_tokens,
    output: resp.usage.output_tokens,
  };
  assertComplete(resp.stop_reason);
  return resp.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("")
    .trim();
};
