// no nam3 core logic. Pure functions only: no network, no SDK imports.
// Everything here is unit-tested so the iMessage surface stays glitch-free.

export interface TrendSignal {
  topic: string; // the searched brand keyword
  source: "tiktok" | "reddit" | "youtube";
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
  for (const source of ["tiktok", "reddit", "youtube"] as const) {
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
  "overpriced", "overrated", "junk", "garbage", "trash", "defective", "faulty",
  "leaked", "cracked", "melted", "smells bad", "irritated", "breakout",
  "money back", "chargeback", "lawsuit", "boycott", "warning", "beware",
  "do not buy", "dont buy", "regret", "letdown", "underwhelming", "mediocre",
  // Indonesian commerce vocabulary
  "kecewa", "rusak", "parah", "zonk", "abal", "palsu", "penipuan", "tipu",
  "nggak ngefek", "ga ngefek", "tidak ngefek", "buang duit", "rugi", "nyesel",
  "kapok", "jangan beli", "mending jangan", "overclaim", "gimmick", "mahal doang",
  "admin slow", "slow respon", "nggak dibalas", "ga dibalas", "komplain",
];
const POSITIVE_WORDS = [
  "love", "amazing", "obsessed", "best", "recommend", "works", "glowing",
  "worth it", "game changer", "thank", "happy", "results", "favorite",
  "incredible", "fantastic", "brilliant", "perfect", "flawless", "stunning",
  "impressed", "delighted", "thrilled", "gorgeous", "radiant", "smooth",
  "effective", "miracle", "holy grail", "must have", "repurchase", "restock",
  "worth every", "five stars", "10/10", "chef's kiss", "addicted", "hooked",
  // Indonesian commerce vocabulary, the sellers' home language
  "bagus", "mantap", "keren", "puas", "recommended", "rekomendasi", "cocok",
  "ampuh", "glowing parah", "worth it banget", "nampol", "juara", "top",
  "suka banget", "hasilnya nyata", "auto glowing", "wajib coba", "langganan",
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
    failures.length > 0 ? `\na small note: ${failures.join(", ")} is having trouble right now, so this reads the other sources only.` : "";
  return [
    `hi, a ${m.source} post about ${brand} ${tone} (${momentumLabel(m.velocity)}, ${m.likes.toLocaleString("en-US")} likes). thought you would want to see it:\n${m.url}${note}`,
    "reply A and i will happily draft a response for you. reply I if you would rather skip it.",
  ];
}

// --- Brand brief: the larger, structured output ---

export function formatBrandBrief(
  brand: string,
  mentions: Mention[],
  competitorLine: string | null,
  failures: string[] = [],
  roomLine: string | null = null,
): string[] {
  if (mentions.length === 0) {
    const outage = failures.length > 0 ? ` ${failures.join(" and ")} is having trouble right now, so this may be incomplete.` : "";
    return [`here is the full picture for ${brand}: no mentions found in this check.${outage} i will keep watching hourly and text you the moment something starts moving.`];
  }
  const pos = mentions.filter((m) => m.sentiment === "positive").length;
  const neg = mentions.filter((m) => m.sentiment === "negative").length;
  const mixed = mentions.filter((m) => m.sentiment === "mixed").length;
  const spiking = mentions.filter(isSpike).length;
  const bubbles: string[] = [
    `here is the full picture for ${brand}. ${mentions.length} mentions in this check: ${pos} read positive, ${neg} read negative, ${mixed} read mixed. ${spiking === 0 ? "nothing is spiking right now, which is a calm and good sign." : `${spiking} ${spiking === 1 ? "is" : "are"} moving fast enough to deserve your eyes.`}`,
  ];
  mentions.slice(0, 3).forEach((m, i) => {
    bubbles.push(`${i + 1}. ${momentumLabel(m.velocity)}, reads ${m.sentiment}, ${m.likes.toLocaleString("en-US")} likes. "${m.text.slice(0, 90)}"\n${m.url}`);
  });
  const advice =
    neg > 0 && mentions[0].sentiment === "negative"
      ? "my honest read: the strongest mention reads negative, so a kind, concrete reply from you today would land well. reply A and i will draft it for you."
      : pos >= neg && pos > 0
        ? "my honest read: the mood leans warm. a grateful reply to the strongest mention would deepen that goodwill. reply A and i will draft it for you."
        : "my honest read: things look steady. i will keep watching hourly and only text you when something truly moves.";
  if (roomLine) bubbles.push(roomLine);
  bubbles.push(competitorLine ? `${competitorLine}\n${advice}` : advice);
  if (failures.length > 0) {
    bubbles[bubbles.length - 1] += `\na small note: ${failures.join(", ")} is having trouble right now, so this reads the other sources only.`;
  }
  return bubbles;
}

// --- Competitor comparison ---

export interface BrandSnapshot {
  brand: string;
  mentionCount: number;
  negative: number;
  positive: number;
  topVelocity: number;
}

export function snapshotOf(brand: string, mentions: Mention[]): BrandSnapshot {
  return {
    brand,
    mentionCount: mentions.length,
    negative: mentions.filter((m) => m.sentiment === "negative").length,
    positive: mentions.filter((m) => m.sentiment === "positive").length,
    topVelocity: mentions[0]?.velocity ?? 0,
  };
}

// One plain comparison line for the digest: volume and complaint balance.
export function compareLine(yours: BrandSnapshot, theirs: BrandSnapshot): string {
  const volume =
    yours.mentionCount === theirs.mentionCount
      ? "even on mention volume"
      : yours.mentionCount > theirs.mentionCount
        ? "you are ahead on mention volume"
        : "they are ahead on mention volume";
  const complaints =
    yours.negative === theirs.negative
      ? "complaints are even"
      : yours.negative > theirs.negative
        ? "you carry more complaints"
        : "they carry more complaints";
  return `vs ${theirs.brand}: ${theirs.mentionCount} mentions (${theirs.negative} negative). ${volume}; ${complaints}.`;
}

// --- Weekly recap ---

export interface HistoryEntry {
  date: string; // yyyy-mm-dd
  brand: string;
  count: number;
  negative: number;
  positive: number;
  topUrl: string;
  topVelocity: number;
}

export function formatWeeklyRecap(brand: string, entries: HistoryEntry[]): string[] {
  const mine = entries.filter((e) => e.brand === brand).slice(-7);
  if (mine.length === 0) {
    return [
      `no recap yet for ${brand}. i need a few days of digests first.`,
      "the 7am digest builds the history gently, day by day. ask again after a few mornings.",
    ];
  }
  const total = mine.reduce((s, e) => s + e.count, 0);
  const neg = mine.reduce((s, e) => s + e.negative, 0);
  const pos = mine.reduce((s, e) => s + e.positive, 0);
  const strongest = [...mine].sort((a, b) => b.topVelocity - a.topVelocity)[0];
  const half = Math.floor(mine.length / 2);
  const trend =
    mine.length >= 4
      ? mine.slice(half).reduce((s, e) => s + e.count, 0) >= mine.slice(0, half).reduce((s, e) => s + e.count, 0)
        ? "mention volume is holding or rising"
        : "mention volume is cooling"
      : "still building the baseline";
  const bubbles = [
    `${brand}, last ${mine.length} day${mine.length === 1 ? "" : "s"}: ${total} mentions (${pos} positive, ${neg} negative). ${trend}.`,
  ];
  if (strongest.topUrl) {
    bubbles.push(`strongest mention of the stretch (pace index ${strongest.topVelocity.toLocaleString("en-US")}):\n${strongest.topUrl}`);
  }
  bubbles.push("reply A for a draft response to the strongest, or check a competitor by name.");
  return bubbles.slice(0, 3);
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
      ? `\na small note: ${status.failures.join(", ")} is having trouble right now, so this reads the other sources only.`
      : "";
  if (fresh.length === 0) {
    const top = mentions[0];
    return [
      `${status.greeting}. no new ${brand} mentions since the last check. strongest current mention: ${momentumLabel(top.velocity)}, reads ${top.sentiment}\n${top.url}${note}`,
      "reply A and i will draft a response for you, or leave it with me. i will check again within the hour.",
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
  bubbles[bubbles.length - 1] += `\nreply 1-3 if you would like a closer look at one, or A and i will draft a response to the strongest.${note}`;
  return bubbles.slice(0, 3);
}

// What commenters keep asking under a post: the most-liked comments and
// the comment mood split. Pure and testable; the draft path grounds the
// response in these real words instead of guessing the room.
export function commentRead(comments: { text: string; likes: number; author: string }[]): {
  top: { author: string; text: string; likes: number }[];
  positive: number;
  negative: number;
  questions: number;
} {
  const top = [...comments].sort((a, b) => b.likes - a.likes).slice(0, 3);
  let positive = 0;
  let negative = 0;
  let questions = 0;
  for (const c of comments) {
    const s = sentimentOf(c.text);
    if (s === "positive") positive++;
    if (s === "negative") negative++;
    if (c.text.includes("?")) questions++;
  }
  return { top, positive, negative, questions };
}

export function formatCommentLine(comments: { text: string; likes: number; author: string }[]): string | null {
  if (comments.length === 0) return null;
  const read = commentRead(comments);
  const top = read.top[0];
  const mood =
    read.negative > read.positive
      ? "the comments lean critical"
      : read.positive > read.negative
        ? "the comments lean warm"
        : "the comments are mixed";
  const ask = read.questions > 0 ? ` ${read.questions} of them ask a question.` : "";
  return `under that post, ${mood}.${ask} the most-liked comment (${top.likes.toLocaleString("en-US")} likes, @${top.author}): "${top.text.slice(0, 110)}"`;
}
