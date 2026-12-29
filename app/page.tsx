import { readFileSync } from "node:fs";
import path from "node:path";
import { HandoverClient } from "./components/HandoverClient";
import eventsData from "@/data/events.json";
import type { Hotel, RawEvent } from "@/lib/schema";

// Load the bundled sample so the manager has data to generate a handover from.
// In a real deployment this would come from the hotel's feed.
const hotel = eventsData.hotel as Hotel;
const events = eventsData.events as unknown as RawEvent[];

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
      defaultMorning="2026-05-30"
    />
  );
}
