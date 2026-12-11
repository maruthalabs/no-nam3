// Local live proof: feeds real Monid TikTok output for a watched brand
// (captured 2026-12-11 through the local connector) through the exact
// mention, sentiment, spike, and formatting code the agent ships.
// Run: bun run demo/live-proof.ts
import {
  formatDigest,
  formatMentionAlert,
  isFreshEnough,
  isSpike,
  toMentions,
  type TrendSignal,
} from "../src/trends.ts";

const raw = await Bun.file(new URL("./live-tiktok-solawave-2026-12-11.json", import.meta.url)).json();
const videos = raw.output.videos as Record<string, unknown>[];
const signals: TrendSignal[] = videos
  .map((v) => ({
    topic: "solawave",
    source: "tiktok" as const,
    url: String(v.url),
    text: String(v.text ?? ""),
    views: Number(v.views ?? 0),
    likes: Number(v.likes ?? 0),
    comments: Number(v.comments ?? 0),
    ageHours: (Date.now() - Date.parse(String(v.postedAt))) / 3_600_000,
    thumbnailUrl: typeof v.thumbnailUrl === "string" ? v.thumbnailUrl : undefined,
  }))
  .filter((s) => isFreshEnough(s, 7));

const mentions = toMentions(signals);
console.log(`signals in: ${signals.length}, mentions ranked: ${mentions.length}`);
for (const [i, bubble] of formatDigest("solawave", mentions, mentions, { failures: ["reddit"], greeting: "morning" }).entries()) {
  console.log(`\n--- digest bubble ${i + 1} ---\n${bubble}`);
}
for (const m of mentions.filter(isSpike)) {
  console.log(`\n--- spike alert ---\n${formatMentionAlert("solawave", m).join("\n")}`);
}
