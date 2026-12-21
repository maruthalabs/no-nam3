// Monid data layer. Free YouTube endpoints only, with the price guard:
// inspect first, refuse any run priced above $0, and refuse loudly if the
// settled cost is not $0.
//
// API shape verified live 2026-12-12:
// POST /v1/inspect {provider:"sft", endpoint} -> price.amount.value
// POST /v1/run {provider, endpoint, input:{body:{...}}} -> {runId, status}
// GET /v1/runs/<id> -> {status:"COMPLETED", output:{videos:[...]}, actualCost}
// YouTube search output.videos[]: id, url, title, text, likes, comments,
// views, postedAt, thumbnailUrl. Comments output.comments[]: id, author,
// text, likes, replies, postedAt.

export interface TrendSignal {
  topic: string;
  source: "youtube";
  url: string;
  text: string;
  views: number;
  likes: number;
  comments: number;
  ageHours: number;
  thumbnailUrl?: string;
}

const BASE = "https://api.monid.ai";
const PROVIDER = "sft";

function priceOf(info: Record<string, unknown>): number | null {
  const price = info.price as { amount?: { value?: unknown } | number } | number | undefined;
  if (typeof price === "number") return price;
  if (price && typeof price === "object") {
    const amount = price.amount;
    if (typeof amount === "number") return amount;
    if (amount && typeof amount.value === "number") return amount.value;
  }
  return null;
}

// Settled cost may arrive as number, numeric string, or nested
// {amount:{value}} / {value}. Anything else is unreadable, not $0.
export function costOf(result: Record<string, unknown>): number | null {
  const raw = result.actualCost ?? result.cost;
  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v
    : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v)
    : null;
  const direct = num(raw);
  if (direct !== null) return direct;
  if (raw && typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const amount = o.amount as Record<string, unknown> | number | undefined;
    return num(o.value) ?? (typeof amount === "object" && amount ? num(amount.value) : num(amount));
  }
  return null;
}

async function callJson(
  method: string,
  path: string,
  key: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
      "user-agent": "no-nam3/1.0 (Keiki agent; +https://github.com/maruthalabs/no-nam3)",
      accept: "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 429) throw new Error("rate limited (HTTP 429)");
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}`);
  return (await res.json()) as Record<string, unknown>;
}

// The pinned free endpoints, each verified at $0 by live inspect.
// Monid refuses /v1/inspect from some networks (HTTP 403 from Keiki's
// cloud, verified 2026-12-12) while /v1/run answers; the guard therefore
// tries inspect first and, only for these pinned endpoints, falls back to
// verifying the settled cost is $0 after the run. Any other endpoint
// still requires a readable $0 inspect before it may run.
const PINNED_FREE = new Set(["/free/youtube/search", "/free/youtube/comments", "/free/youtube/transcript"]);

export async function runFree(endpoint: string, bodyInput: unknown, key: string): Promise<unknown> {
  if (!key) throw new Error("MONID_API_KEY is missing");
  let priceChecked = false;
  try {
    const info = await callJson("POST", "/v1/inspect", key, { provider: PROVIDER, endpoint });
    const price = priceOf(info);
    if (price === null) throw new Error(`inspect for ${endpoint} carried no readable price`);
    if (price !== 0) throw new Error(`refusing ${endpoint}: inspected price is ${price}, not 0`);
    priceChecked = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith("refusing")) throw err;
    if (!PINNED_FREE.has(endpoint)) throw err;
    // Fallback is only for the verified network-403 inspect refusal (or a
    // transport failure). 401/429/unreadable-price must not proceed to run.
    if (!/HTTP 403|fetch failed|network|ECONN|ETIMEDOUT/i.test(msg)) throw err;
    // Pinned free endpoint with inspect refused by the network: proceed,
    // and the settled-cost check below becomes the price guard.
  }
  let result = await callJson("POST", "/v1/run", key, {
    provider: PROVIDER,
    endpoint,
    input: { body: bodyInput },
  });
  const runId = (result.runId ?? result.id) as string | undefined;
  let completed = false;
  for (let i = 0; i < 30; i++) {
    const status = String(result.status ?? "").toLowerCase();
    if (["completed", "succeeded", "success", "done"].includes(status)) {
      completed = true;
      break;
    }
    if (["failed", "error"].includes(status)) throw new Error(`run failed on ${endpoint}`);
    if (!runId) break;
    await new Promise((r) => setTimeout(r, 2000));
    result = await callJson("GET", `/v1/runs/${runId}`, key);
  }
  if (!completed) {
    const status = String(result.status ?? "").toLowerCase();
    if (!["completed", "succeeded", "success", "done"].includes(status)) {
      throw new Error(`run on ${endpoint} did not complete (status: ${status || "missing"})`);
    }
  }
  const cost = costOf(result);
  const costPresent = result.actualCost !== undefined || result.cost !== undefined;
  if (cost !== null && cost !== 0) {
    throw new Error(`actualCost on ${endpoint} is ${cost}, expected 0`);
  }
  if (cost === null && (costPresent || !priceChecked)) {
    throw new Error(`run on ${endpoint} settled without a readable cost; refusing unguarded data`);
  }
  if (result.output === undefined && result.result === undefined && result.data === undefined) {
    throw new Error(`run on ${endpoint} completed without output`);
  }
  return result.output ?? result.result ?? result.data ?? result;
}

function ageHoursFromIso(iso: unknown): number | null {
  if (typeof iso !== "string") return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const age = (Date.now() - t) / 3_600_000;
  return age < 0 ? null : age; // future stamps are bad data, not fresh data
}

interface YouTubeVideo {
  id?: string;
  url?: string;
  title?: string;
  text?: string;
  likes?: number | null;
  comments?: number | null;
  views?: number | null;
  postedAt?: string | null;
  thumbnailUrl?: string | null;
}

// Pure parse of the verified YouTube output shape (live 2026-12-12):
// output.videos[] with real views, likes, comments, and postedAt.
export function parseYouTubeVideos(output: unknown, keyword: string): TrendSignal[] {
  const rawList = Array.isArray(output) ? output
    : (output && typeof output === "object" ? (output as { videos?: unknown }).videos : null);
  const videos = (Array.isArray(rawList) ? rawList : [])
    .filter((v): v is YouTubeVideo => !!v && typeof v === "object");
  const out: TrendSignal[] = [];
  for (const v of videos) {
    if (!v.url) continue;
    const ageHours = ageHoursFromIso(v.postedAt) ?? 72;
    const text = [v.title, v.text].filter((s): s is string => typeof s === "string" && s.length > 0).join(" ");
    out.push({
      topic: keyword,
      source: "youtube",
      url: v.url,
      text,
      views: Number.isFinite(v.views) ? Math.max(0, v.views as number) : 0,
      likes: Number.isFinite(v.likes) ? Math.max(0, v.likes as number) : 0,
      comments: Number.isFinite(v.comments) ? Math.max(0, v.comments as number) : 0,
      ageHours,
      thumbnailUrl: v.thumbnailUrl ?? undefined,
    });
  }
  return out;
}

export async function youtubeSignals(keyword: string, key: string): Promise<TrendSignal[]> {
  const output = await runFree("/free/youtube/search", { query: keyword, limit: 10 }, key);
  return parseYouTubeVideos(output, keyword);
}

export interface PostComment {
  author: string;
  text: string;
  likes: number;
  replies: number;
}

// Pure parse of the verified comments shape (live 2026-12-12):
// output.comments[] with id, author, text, likes, replies,
// postedAt. Exported for tests.
export function parseComments(output: unknown): PostComment[] {
  const rawItems = Array.isArray(output) ? output
    : (output && typeof output === "object" ? (output as { comments?: unknown }).comments : null);
  const items = (Array.isArray(rawItems) ? rawItems : [])
    .filter((c): c is Record<string, unknown> => !!c && typeof c === "object");
  const out: PostComment[] = [];
  for (const c of items) {
    const text = typeof c.text === "string" ? c.text.trim() : "";
    if (!text) continue;
    out.push({
      author: typeof c.author === "string" ? c.author : "someone",
      text,
      likes: Math.max(0, typeof c.likes === "number" && Number.isFinite(c.likes) ? c.likes : 0),
      replies: Math.max(0, typeof c.replies === "number" && Number.isFinite(c.replies) ? c.replies : 0),
    });
  }
  return out.sort((a, b) => b.likes - a.likes);
}

// Top comments under one video, through Monid's free comments endpoint.
export async function fetchComments(source: string, url: string, key: string): Promise<PostComment[]> {
  if (source !== "youtube") return [];
  const output = await runFree("/free/youtube/comments", { video: url, limit: 10 }, key);
  return parseComments(output);
}

export interface Transcript { language: string; segments: Array<{ startSec: number; text: string }> }

// Verified shape 2026-12-16 via inspect: output {videoId, language, text,
// segments:[{startMs, durationMs, text}]}. Parse defensively: alternate
// keys (start/startSec, captions) tolerated, junk dropped.
export function parseTranscript(output: unknown): Transcript {
  const root = (output && typeof output === "object" ? output : {}) as Record<string, unknown>;
  const raw = Array.isArray(root.segments) ? root.segments : Array.isArray(root.captions) ? root.captions : [];
  const segments: Array<{ startSec: number; text: string }> = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const text = typeof r.text === "string" ? r.text.trim() : "";
    if (!text) continue;
    const startSec = typeof r.startMs === "number" ? r.startMs / 1000
      : typeof r.startSec === "number" ? r.startSec
      : typeof r.start === "number" ? r.start : 0;
    segments.push({ startSec: Math.max(0, startSec), text });
  }
  if (segments.length === 0 && typeof root.text === "string" && root.text.trim()) {
    segments.push({ startSec: 0, text: root.text.trim() });
  }
  return { language: typeof root.language === "string" ? root.language : "", segments: segments.sort((a,b)=>a.startSec-b.startSec) };
}

export async function fetchTranscript(url: string, key: string): Promise<Transcript> {
  const output = await runFree("/free/youtube/transcript", { video: url }, key);
  return parseTranscript(output);
}
