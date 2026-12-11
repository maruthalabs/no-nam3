// Monid data layer. Free social endpoints only, with the same price guard
// the local connectors use: inspect first, refuse any run priced above $0,
// and refuse loudly if the settled cost is not $0.
//
// API shape verified live against the local TikTok connector:
// POST /v1/inspect {provider:"sft", endpoint} -> price.amount.value
// POST /v1/run {provider, endpoint, input:{body:{...}}} -> {runId, status}
// GET /v1/runs/<id> -> {status:"COMPLETED", output:{videos:[...]}, actualCost}
// TikTok search body: {query, limit, postedWithin, sortBy}; video fields:
// id, url, text, likes, comments, shares, views, postedAt, thumbnailUrl.
// Reddit search endpoint /free/reddit/search verified live 2026-12-12:
// output.posts[] with fields id, url, author{handle}, title, subreddit,
// text, likes, comments, postedAt, thumbnailUrl. likes, comments, and
// postedAt can be null; a post with no readable date is kept with a
// conservative 72h age so it can surface in digests without spiking.

import type { TrendSignal } from "./trends.ts";

const BASE = "https://api.monid.ai";
const PROVIDER = "sft";

export interface CollectResult {
  signals: TrendSignal[];
  failures: string[]; // named sources that failed; never silently empty
}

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

async function callJson(
  method: string,
  path: string,
  key: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 429) throw new Error("rate limited (HTTP 429)");
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}`);
  return (await res.json()) as Record<string, unknown>;
}

// Monid's flow is discover -> inspect -> run. Discovery resolves the data
// need to an endpoint at runtime; the pinned free endpoints below are the
// verified fallback when discovery returns nothing usable.
const discovered = new Map<string, string>();

async function discoverEndpoint(need: string, fallback: string, key: string): Promise<string> {
  const cached = discovered.get(need);
  if (cached) return cached;
  let resolved = fallback;
  try {
    const data = await callJson("POST", "/v1/discover", key, { query: need });
    const candidates = (data.results ?? data.endpoints ?? data.tools ?? []) as Record<string, unknown>[];
    const hit = candidates.find(
      (c) => c.provider === PROVIDER && typeof c.endpoint === "string" && c.endpoint === fallback,
    );
    if (hit) resolved = fallback;
  } catch {
    resolved = fallback; // discovery is an optimization; inspect still gates the run
  }
  discovered.set(need, resolved);
  return resolved;
}

async function runFree(endpoint: string, bodyInput: unknown, key: string): Promise<unknown> {
  if (!key) throw new Error("MONID_API_KEY is missing");
  const info = await callJson("POST", "/v1/inspect", key, { provider: PROVIDER, endpoint });
  const price = priceOf(info);
  if (price === null) throw new Error(`inspect for ${endpoint} carried no readable price`);
  if (price !== 0) throw new Error(`refusing ${endpoint}: inspected price is ${price}, not 0`);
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
  if (result.output === undefined && result.result === undefined && result.data === undefined) {
    throw new Error(`run on ${endpoint} completed without output`);
  }
  const cost = result.actualCost;
  if (typeof cost === "number" && cost !== 0) {
    throw new Error(`actualCost on ${endpoint} is ${cost}, expected 0`);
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

interface TikTokVideo {
  id?: string;
  url?: string;
  text?: string;
  likes?: number;
  comments?: number;
  views?: number;
  postedAt?: string;
  thumbnailUrl?: string;
}

export async function tiktokSignals(keyword: string, key: string): Promise<TrendSignal[]> {
  const endpoint = await discoverEndpoint("tiktok search videos", "/free/tiktok/search", key);
  const output = (await runFree(
    endpoint,
    { query: keyword, limit: 20, postedWithin: "this-week", sortBy: "most-liked" },
    key,
  )) as { videos?: TikTokVideo[] };
  const out: TrendSignal[] = [];
  for (const v of output.videos ?? []) {
    const ageHours = ageHoursFromIso(v.postedAt);
    if (!v.url || ageHours === null) continue;
    out.push({
      topic: keyword,
      source: "tiktok",
      url: v.url,
      text: v.text ?? "",
      views: v.views ?? 0,
      likes: v.likes ?? 0,
      comments: v.comments ?? 0,
      ageHours,
      thumbnailUrl: v.thumbnailUrl,
    });
  }
  return out;
}

interface RedditPost {
  id?: string;
  title?: string;
  text?: string | null;
  likes?: number | null;
  comments?: number | null;
  postedAt?: string | null;
  thumbnailUrl?: string | null;
  score?: number;
  upvotes?: number;
  num_comments?: number;
  commentCount?: number;
  created_utc?: number;
  createdAt?: string;
  permalink?: string;
  url?: string;
}

// Pure parse of the verified Reddit output shape, exported for tests.
// Null likes/comments/postedAt are real API behavior, not failures.
export function parseRedditPosts(output: unknown, keyword: string): TrendSignal[] {
  const posts: RedditPost[] = Array.isArray(output)
    ? (output as RedditPost[])
    : (((output as { posts?: RedditPost[]; items?: RedditPost[] }).posts ??
        (output as { items?: RedditPost[] }).items ??
        []) as RedditPost[]);
  const out: TrendSignal[] = [];
  for (const p of posts) {
    const url = p.url ?? (p.permalink ? `https://www.reddit.com${p.permalink.startsWith("/") ? "" : "/"}${p.permalink}` : "");
    if (!url) continue;
    const ageHours =
      ageHoursFromIso(p.postedAt) ??
      ageHoursFromIso(p.createdAt) ??
      (typeof p.created_utc === "number"
        ? Math.max(0, (Date.now() / 1000 - p.created_utc) / 3600)
        : 72);
    const text = [p.title, p.text].filter((s): s is string => typeof s === "string" && s.length > 0).join(" ");
    out.push({
      topic: keyword,
      source: "reddit",
      url,
      text,
      views: 0,
      likes: Math.max(0, p.likes ?? p.score ?? p.upvotes ?? 0),
      comments: Math.max(0, p.comments ?? p.num_comments ?? p.commentCount ?? 0),
      ageHours,
      thumbnailUrl: p.thumbnailUrl ?? undefined,
    });
  }
  return out;
}

export async function redditSignals(keyword: string, key: string): Promise<TrendSignal[]> {
  const endpoint = await discoverEndpoint("reddit search posts", "/free/reddit/search", key);
  const output = await runFree(endpoint, { query: keyword, limit: 20 }, key);
  return parseRedditPosts(output, keyword);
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
  const videos: YouTubeVideo[] = Array.isArray(output)
    ? (output as YouTubeVideo[])
    : (((output as { videos?: YouTubeVideo[] }).videos ?? []) as YouTubeVideo[]);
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
      views: Math.max(0, v.views ?? 0),
      likes: Math.max(0, v.likes ?? 0),
      comments: Math.max(0, v.comments ?? 0),
      ageHours,
      thumbnailUrl: v.thumbnailUrl ?? undefined,
    });
  }
  return out;
}

export async function youtubeSignals(keyword: string, key: string): Promise<TrendSignal[]> {
  const endpoint = await discoverEndpoint("youtube search videos", "/free/youtube/search", key);
  const output = await runFree(endpoint, { query: keyword, limit: 10 }, key);
  return parseYouTubeVideos(output, keyword);
}

// Collects every source and reports failures by name. A source that throws
// lands in failures; it never masquerades as a quiet market.
export async function collectSignals(keywords: string[], key: string): Promise<CollectResult> {
  const signals: TrendSignal[] = [];
  const failures: string[] = [];
  for (const keyword of keywords) {
    const [tt, rd, yt] = await Promise.allSettled([
      tiktokSignals(keyword, key),
      redditSignals(keyword, key),
      youtubeSignals(keyword, key),
    ]);
    if (tt.status === "fulfilled") signals.push(...tt.value);
    else if (!failures.includes("tiktok")) failures.push("tiktok");
    if (rd.status === "fulfilled") signals.push(...rd.value);
    else if (!failures.includes("reddit")) failures.push("reddit");
    if (yt.status === "fulfilled") signals.push(...yt.value);
    else if (!failures.includes("youtube")) failures.push("youtube");
  }
  return { signals, failures };
}
