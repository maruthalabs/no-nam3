// Proactive pulse runner for local proof.
// Usage: bun run src/proactive.ts --brand solawave --variants "solawave wand"
// Prints the exact bubbles the hourly pulse would send: the 7am digest and
// any spike alert. In production the same logic runs inside the Keiki
// no_nam3_pulse alert on an hourly cron per subscriber.

import { collectSignals } from "./monid.ts";
import {
  formatDigest,
  formatMentionAlert,
  isFreshEnough,
  isSpike,
  normalizeKeywords,
  toMentions,
} from "./trends.ts";

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? "") : "";
}

const brand = arg("brand") || "solawave";
const variants = normalizeKeywords((arg("variants") || "").split(","));

const key = process.env.MONID_API_KEY ?? "";
if (!key) {
  console.error("MONID_API_KEY is not set. Set it in the environment; never commit it.");
  process.exit(1);
}

const { signals, failures } = await collectSignals(normalizeKeywords([brand, ...variants]), key);
const mentions = toMentions(signals.filter((s) => isFreshEnough(s, 7)));
console.log(`mentions found: ${mentions.length} (failures: ${failures.join(", ") || "none"})`);
for (const [i, bubble] of formatDigest(brand, mentions, mentions, { failures, greeting: "morning" }).entries()) {
  console.log(`\n--- digest bubble ${i + 1} ---\n${bubble}`);
}
for (const m of mentions.filter(isSpike)) {
  console.log(`\n--- spike alert would send ---\n${formatMentionAlert(brand, m).join("\n")}`);
}
