"use client";

import { useCallback, useState } from "react";
import type { Hotel, RawEvent, HandoverResponse, HandoverItem } from "@/lib/schema";
import { SourceText } from "./SourceText";

interface Props {
  hotel: Hotel;
  events: RawEvent[];
  proseText: string;
  defaultMorning: string;
}

const PRIORITY_META: Record<HandoverItem["priority"], { label: string; color: string }> = {
  act: { label: "ACT", color: "#b91c1c" },
  pending: { label: "PENDING", color: "#b45309" },
  fyi: { label: "FYI", color: "#374151" },
};

const STATE_LABEL: Record<HandoverItem["state"], string> = {
  still_open: "still open",
  newly_resolved: "newly resolved",
  new_tonight: "new tonight",
  resolved_earlier: "resolved earlier",
};

export function HandoverClient({ hotel, events, proseText, defaultMorning }: Props) {
  const [morning, setMorning] = useState(defaultMorning);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);
  const [data, setData] = useState<(HandoverResponse & { error?: string }) | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const run = useCallback(
    async (date: string) => {
      setLoading(true);
      setError(null);
      setPartial(false);
      setOpen({});
      try {
        const res = await fetch("/handover", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ hotel, events, proseText, morningDate: date }),
        });
        const json = (await res.json()) as HandoverResponse & { error?: string };
        if (json.partial) {
          setPartial(true);
          setData(json);
        } else if (!res.ok) {
          throw new Error(json.error ?? `Request failed (${res.status})`);
        } else {
          setData(json);
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setData(null);
      } finally {
        setLoading(false);
      }
    },
    [hotel, events, proseText],
  );

  // No auto-fetch on mount: a page load / refresh must never trigger a model
  // call. The manager picks a morning and clicks Generate.
  const pick = (date: string) => setMorning(date);

  const groups: HandoverItem["priority"][] = ["act", "pending", "fyi"];
  const items = data?.items ?? [];

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", maxWidth: 820, margin: "0 auto", padding: 24, color: "#18181b" }}>
      <h1 style={{ marginBottom: 4 }}>Night-Shift Handover</h1>
      <p style={{ marginTop: 0, color: "#52525b" }}>
        {hotel.name} ({hotel.id}) · timezone {hotel.timezone}
      </p>

      <div style={{ display: "flex", gap: 8, alignItems: "center", margin: "16px 0" }}>
        <label htmlFor="morning">Morning:</label>
        <input
          id="morning"
          type="date"
          value={morning}
          onChange={(e) => pick(e.target.value)}
          style={{ padding: 6 }}
        />
        <button onClick={() => pick("2026-05-29")}>29 May</button>
        <button onClick={() => pick("2026-05-30")}>30 May</button>
        <button onClick={() => run(morning)} disabled={loading} style={{ fontWeight: 600 }}>
          {loading ? "Generating…" : "Generate handover"}
        </button>
      </div>

      {!data && !loading && !error && (
        <p style={{ color: "#52525b" }}>
          Pick a morning, then click <strong>Generate handover</strong>. (A page
          refresh alone does not call the model.)
        </p>
      )}

      {loading && <p role="status">Generating handover…</p>}

      {error && (
        <div style={{ background: "#fef2f2", border: "1px solid #fecaca", padding: 12, borderRadius: 8, margin: "12px 0" }}>
          <strong>Could not generate the handover.</strong>
          <div style={{ fontSize: 13, margin: "4px 0 8px" }}>{error}</div>
          <button onClick={() => run(morning)}>Retry</button>
        </div>
      )}

      {partial && (
        <div style={{ background: "#fef2f2", border: "2px solid #dc2626", padding: 12, borderRadius: 8, margin: "12px 0" }}>
          <strong style={{ color: "#dc2626" }}>⚠ Incomplete handover.</strong>
          <div style={{ fontSize: 13, margin: "4px 0 8px" }}>
            The free-text log could not be processed; only structured events are shown.
          </div>
          <button onClick={() => run(morning)}>Retry</button>
        </div>
      )}

      {data && data.warnings.length > 0 && (
        <details style={{ margin: "12px 0" }} open>
          <summary>
            <strong>Warnings ({data.warnings.length})</strong>
          </summary>
          <ul style={{ fontSize: 13 }}>
            {data.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </details>
      )}

      {data && items.length === 0 && !loading && (
        <p>No items for this morning.</p>
      )}

      {groups.map((g) => {
        const gi = items.filter((i) => i.priority === g);
        if (gi.length === 0) return null;
        const meta = PRIORITY_META[g];
        return (
          <section key={g} style={{ margin: "18px 0" }}>
            <h2 style={{ color: meta.color, fontSize: 16, borderBottom: `2px solid ${meta.color}`, paddingBottom: 4 }}>
              {meta.label} ({gi.length})
            </h2>
            {gi.map((item, idx) => {
              const key = `${g}-${idx}`;
              return (
                <div key={key} style={{ border: "1px solid #e4e4e7", borderRadius: 8, padding: 12, margin: "10px 0" }}>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 12, color: "#52525b", marginBottom: 4 }}>
                    <span style={{ fontWeight: 600 }}>{STATE_LABEL[item.state]}</span>
                    {item.openSince && <span>· open since {item.openSince}</span>}
                    {item.roomStatus && (
                      <span style={{ color: "#b91c1c", fontWeight: 600 }}>· {item.roomStatus}</span>
                    )}
                  </div>
                  <div>{item.text}</div>
                  {item.warnings && item.warnings.length > 0 && (
                    <ul style={{ color: "#b45309", fontSize: 13, margin: "6px 0 0" }}>
                      {item.warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  )}
                  <button
                    style={{ marginTop: 8, fontSize: 12 }}
                    onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))}
                  >
                    {open[key] ? "Hide source" : `Show source (${item.refs.length})`}
                  </button>
                  {open[key] && (
                    <div>
                      {item.refs.map((ref) => (
                        <div key={ref} style={{ marginTop: 6 }}>
                          <code style={{ fontSize: 12, color: "#3f3f46" }}>{ref}</code>
                          <SourceText text={data?.sources[ref]?.text ?? "(source not found)"} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        );
      })}
    </main>
  );
}
