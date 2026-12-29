import { readFileSync } from "node:fs";
import path from "node:path";
import { HandoverClient } from "./components/HandoverClient";
import eventsData from "@/data/events.json";
import { formatInTz } from "@/lib/time";
import type { Hotel, RawEvent } from "@/lib/schema";

// Load the bundled sample so the manager has data to generate a handover from.
// In a real deployment this would come from the hotel's feed.
const hotel = eventsData.hotel as Hotel;
const events = eventsData.events as unknown as RawEvent[];

// Default the picker to the morning of the latest event in the feed, derived
// from the data rather than a hard-coded date.
function latestMorning(): string {
  const maxMs = Math.max(...events.map((e) => Date.parse(e.timestamp)));
  return formatInTz(maxMs, hotel.timezone).slice(0, 10);
}

export default function Home() {
  const proseText = readFileSync(
    path.join(process.cwd(), "data", "night-logs.md"),
    "utf8",
  );
  return (
    <HandoverClient
      hotel={hotel}
      events={events}
      proseText={proseText}
      defaultMorning={latestMorning()}
    />
  );
}
