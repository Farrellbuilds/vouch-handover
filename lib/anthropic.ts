import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-sonnet-5-6";

// Bump when the extraction prompt changes: it is part of the cache key, so a
// prompt change invalidates old cached results instead of serving stale ones.
export const PROMPT_VERSION = "v1";

/** A minimal text-completion function. Lets tests inject a fake model. */
export type Completer = (args: {
  system: string;
  user: string;
}) => Promise<string>;

let client: Anthropic | null = null;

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
    max_tokens: 2000,
    temperature: 0,
    system,
    messages: [{ role: "user", content: user }],
  });
  return resp.content
    .map((b) => (b.type === "text" ? b.text : ""))
    .join("")
    .trim();
};
