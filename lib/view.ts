import type { HandoverItem } from "./schema";

/**
 * Split items for display: resolved_earlier items are old news and go into a
 * collapsed section so they don't clutter the morning view; everything else is
 * active.
 */
export function partitionItems(items: HandoverItem[]): {
  active: HandoverItem[];
  earlier: HandoverItem[];
} {
  const active: HandoverItem[] = [];
  const earlier: HandoverItem[] = [];
  for (const i of items) {
    (i.state === "resolved_earlier" ? earlier : active).push(i);
  }
  return { active, earlier };
}
