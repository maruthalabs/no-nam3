// BrandPulse core logic. Pure functions only: no network, no SDK imports.
// Everything here is unit-tested so the iMessage surface stays glitch-free.

export interface TrendSignal {
  topic: string; // the searched brand keyword
  source: "tiktok" | "reddit";
  url: string;
  text: string; // caption or title, used for the sentiment read
  views: number;
  likes: number;
  comments: number;
  ageHours: number;
  thumbnailUrl?: string;
}

const DAY = 24;

// Engagement velocity, damped by age so a fresh spike beats an old pile-up.
export function scoreSignal(s: TrendSignal): number {
  if (!Number.isFinite(s.ageHours) || s.ageHours < 0) return 0;
  const engagement = s.likes + 3 * s.comments + s.views / 100;
  if (engagement <= 0) return 0;
  return engagement / (s.ageHours + 6);
}

// Normalize per source so TikTok view counts cannot drown Reddit signals:
// each source's median raw score becomes a pace index of 100. Signals with
// no engagement stay visible at pace index 0 instead of vanishing.
function normalizedScores(signals: TrendSignal[]): Map<TrendSignal, number> {
  const out = new Map<TrendSignal, number>();
  for (const source of ["tiktok", "reddit"] as const) {
    const group = signals.filter((s) => s.source === source);
    const raws = group.map(scoreSignal).filter((v) => v > 0).sort((a, b) => a - b);
    if (raws.length === 0) {
      for (const s of group) out.set(s, 0);
      continue;
    }
    const mid = Math.floor(raws.length / 2);
    const median = (raws.length % 2 === 1 ? raws[mid] : (raws[mid - 1] + raws[mid]) / 2) || 1;
    for (const s of group) out.set(s, (scoreSignal(s) / median) * 100);
  }
  return out;
}

export function isFreshEnough(s: TrendSignal, maxAgeDays = 3): boolean {
  return s.ageHours >= 0 && s.ageHours <= maxAgeDays * DAY;
}

// Keyword hygiene for tool inputs and stored preferences.
export function normalizeKeywords(raw: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const k of raw) {
    const clean = k.trim().toLowerCase();
    if (!clean || clean.length > 60 || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 5) break;
  }
  return out;
}

// --- Brand mention layer ---

export type Sentiment = "negative" | "positive" | "mixed" | "neutral";

const NEGATIVE_WORDS = [
  "scam", "broke", "broken", "refund", "terrible", "awful", "worst", "hate",
  "useless", "waste", "fake", "fraud", "angry", "disappointed", "never again",
  "doesn't work", "doesnt work", "stopped working", "ripoff", "rip-off", "avoid",
  "burned", "rash", "allergic", "charged twice", "no support", "ignored",
];
const POSITIVE_WORDS = [
  "love", "amazing", "obsessed", "best", "recommend", "works", "glowing",
  "worth it", "game changer", "thank", "happy", "results", "favorite",
];

// Single words match on word boundaries so "trash" does not trip "rash"
// and "whatever" does not trip "hate". Phrases match as substrings.
// The result is a read for triage, never a certainty.
function hits(text: string, words: string[]): number {
  let count = 0;
  for (const w of words) {
    if (w.includes(" ") || w.includes("'") || w.includes("-")) {
      if (text.includes(w)) count++;
    } else if (new RegExp(`\\b${w}\\b`).test(text)) {
      count++;
    }
  }
  return count;
}

export function sentimentOf(text: string): Sentiment {
  const t = text.toLowerCase();
  const neg = hits(t, NEGATIVE_WORDS);
  const pos = hits(t, POSITIVE_WORDS);
  if (neg > 0 && pos > 0) return "mixed";
  if (neg > 0) return "negative";
  if (pos > 0) return "positive";
  return "neutral";
}

export interface Mention extends TrendSignal {
  sentiment: Sentiment;
  velocity: number; // pace index: 100 = the median mention in the same check
}

export function toMentions(signals: TrendSignal[]): Mention[] {
  const usable = signals.filter((s) => s.url);
  const norm = normalizedScores(usable);
  const byUrl = new Map<string, Mention>();
  for (const s of usable) {
    const mention: Mention = {
      ...s,
      sentiment: sentimentOf(s.text),
      velocity: Math.round(norm.get(s) ?? 0),
    };
    const existing = byUrl.get(s.url);
    if (!existing || mention.velocity > existing.velocity) byUrl.set(s.url, mention);
  }
  return [...byUrl.values()].sort((a, b) => b.velocity - a.velocity);
}

// A mention earns an immediate proactive text when it spreads at 4x the
// median pace, when it reads negative and is moving, or when its absolute
// reach is already large and fresh (covers small batches where the median
// is meaningless).
export function isSpike(m: Mention): boolean {
  if (m.velocity >= 400) return true;
  if (m.sentiment === "negative" && m.velocity >= 150) return true;
  if (m.ageHours <= 24 && m.likes >= 10_000) return true;
  if (m.ageHours <= 24 && m.sentiment === "negative" && m.likes >= 1_000) return true;
  return false;
}

export function newMentions(mentions: Mention[], seenUrls: string[]): Mention[] {
  const seen = new Set(seenUrls);
  return mentions.filter((m) => !seen.has(m.url));
}

// Seller-readable pace: 100 is the median mention in the same check.
export function momentumLabel(velocity: number): string {
  return `pace index ${velocity.toLocaleString("en-US")}`;
}

export interface BriefStatus {
  failures: string[]; // data sources that failed, named plainly
  greeting: string; // "morning" at 7am, honest at other hours
}

// Two bubbles max: the alert, then the action poll. Stays inside Keiki's
// 3-sends-since-last-reply cap with room to spare.
export function formatMentionAlert(brand: string, m: Mention, failures: string[] = []): string[] {
  const tone =
    m.sentiment === "negative"
      ? "reads negative"
      : m.sentiment === "positive"
        ? "reads positive"
        : "is spreading";
  const note =
    failures.length > 0 ? `\nnote: ${failures.join(", ")} is down, so this alert reads the other source only.` : "";
  return [
    `heads up: a ${m.source} post about ${brand} ${tone} (${momentumLabel(m.velocity)}, ${m.likes.toLocaleString("en-US")} likes)\n${m.url}${note}`,
    "reply A and i will draft a response. reply I to ignore it.",
  ];
}

// Digest in at most 3 bubbles. `fresh` holds mentions not seen before this
// check; the headline only calls those new. When nothing is fresh, the
// digest says so and shows the strongest current mention instead.
export function formatDigest(
  brand: string,
  mentions: Mention[],
  fresh: Mention[],
  status: BriefStatus = { failures: [], greeting: "morning" },
): string[] {
  if (status.failures.length > 0 && mentions.length === 0) {
    return [
      `${status.greeting}. my data source is down (${status.failures.join(", ")}), so i cannot check ${brand} mentions right now.`,
      "this is an outage on my side, not a quiet night. i will retry within the hour.",
    ];
  }
  if (mentions.length === 0) {
    return [
      `${status.greeting}. no ${brand} mentions in the current window.`,
      "i check every hour and will text you the moment one starts spreading.",
    ];
  }
  const note =
    status.failures.length > 0
      ? `\nnote: ${status.failures.join(", ")} is down, so this digest reads the other source only.`
      : "";
  if (fresh.length === 0) {
    const top = mentions[0];
    return [
      `${status.greeting}. no new ${brand} mentions since the last check. strongest current mention: ${momentumLabel(top.velocity)}, reads ${top.sentiment}\n${top.url}${note}`,
      "reply A for a draft response to it, or leave it with me. i check again within the hour.",
    ];
  }
  const neg = fresh.filter((m) => m.sentiment === "negative").length;
  const pos = fresh.filter((m) => m.sentiment === "positive").length;
  const top = fresh.slice(0, 3);
  const bubbles = top.map((m, i) => {
    const head =
      i === 0
        ? `${status.greeting}. ${fresh.length} new ${brand} mention${fresh.length === 1 ? "" : "s"} since the last check (${pos} positive, ${neg} negative). strongest first:\n`
        : "";
    return `${head}${i + 1}. ${momentumLabel(m.velocity)}, reads ${m.sentiment}\n${m.url}`;
  });
  bubbles[bubbles.length - 1] += `\nreply 1-3 to inspect one, or A for a draft response to the strongest.${note}`;
  return bubbles.slice(0, 3);
}
