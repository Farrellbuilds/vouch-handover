// Build a /handover request body from the sample data files.
// Usage: node scripts/build-body.mjs 2026-05-30 > body-30.json
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const morningDate = process.argv[2];
if (!morningDate) {
  console.error("Usage: node scripts/build-body.mjs <YYYY-MM-DD>");
  process.exit(1);
}

const data = JSON.parse(readFileSync(join(root, "data", "events.json"), "utf8"));
const proseText = readFileSync(join(root, "data", "night-logs.md"), "utf8");

process.stdout.write(
  JSON.stringify({
    hotel: data.hotel,
    events: data.events,
    proseText,
    morningDate,
  }),
);
