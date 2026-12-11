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

export interface TrendSignal {
  topic: string;
  source: "tiktok" | "reddit" | "youtube";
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

// Monid's flow is discover -> inspect -> run. Discovery resolves the data
// need to an endpoint at runtime; the pinned free endpoints below are the
// verified fallback when discovery returns nothing usable.
// Pinned verified free endpoints resolve directly. The discover round-trip
// cost a call and latency per source in the cloud runtime and never changed
// the outcome (it only ever confirmed the pinned endpoint); inspect still
// gates every run's price before any data moves.
async function discoverEndpoint(_need: string, fallback: string, _key: string): Promise<string> {
  return fallback;
}

// The six pinned free endpoints, each verified at $0 by live inspect.
// Monid refuses /v1/inspect from some networks (HTTP 403 from Keiki's
// cloud, verified 2026-12-12) while /v1/run answers; the guard therefore
// tries inspect first and, only for these pinned endpoints, falls back to
// verifying the settled cost is $0 after the run. Any other endpoint
// still requires a readable $0 inspect before it may run.
const PINNED_FREE = new Set([
  "/free/tiktok/search",
  "/free/reddit/search",
  "/free/youtube/search",
  "/free/tiktok/comments",
  "/free/youtube/comments",
  "/free/reddit/comments",
]);

async function runFree(endpoint: string, bodyInput: unknown, key: string): Promise<unknown> {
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
  if (result.output === undefined && result.result === undefined && result.data === undefined) {
    throw new Error(`run on ${endpoint} completed without output`);
  }
  const cost = result.actualCost;
  if (typeof cost === "number" && cost !== 0) {
    throw new Error(`actualCost on ${endpoint} is ${cost}, expected 0`);
  }
  if (!priceChecked && typeof cost !== "number") {
    throw new Error(`run on ${endpoint} settled without a readable cost; refusing unguarded data`);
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

export interface PostComment {
  author: string;
  text: string;
  likes: number;
  replies: number;
}

// Pure parse of the verified comments shape (live 2026-12-12, all three
// sources): output.comments[] with id, author, text, likes, replies,
// postedAt. Exported for tests.
export function parseComments(output: unknown): PostComment[] {
  const items: Record<string, unknown>[] = Array.isArray(output)
    ? (output as Record<string, unknown>[])
    : (((output as { comments?: Record<string, unknown>[] }).comments ?? []) as Record<string, unknown>[]);
  const out: PostComment[] = [];
  for (const c of items) {
    const text = typeof c.text === "string" ? c.text.trim() : "";
    if (!text) continue;
    out.push({
      author: typeof c.author === "string" ? c.author : "someone",
      text,
      likes: Math.max(0, typeof c.likes === "number" ? c.likes : 0),
      replies: Math.max(0, typeof c.replies === "number" ? c.replies : 0),
    });
  }
  return out.sort((a, b) => b.likes - a.likes);
}

const COMMENT_ENDPOINTS: Record<string, { endpoint: string; key: string }> = {
  tiktok: { endpoint: "/free/tiktok/comments", key: "video" },
  youtube: { endpoint: "/free/youtube/comments", key: "video" },
  reddit: { endpoint: "/free/reddit/comments", key: "post" },
};

// Top comments under one mention, through Monid's free comments endpoints.
// Runs only on the draft path, so quota stays one extra call per draft.
export async function fetchComments(source: string, url: string, key: string): Promise<PostComment[]> {
  const spec = COMMENT_ENDPOINTS[source];
  if (!spec) return [];
  const endpoint = await discoverEndpoint(`${source} comments`, spec.endpoint, key);
  const output = await runFree(endpoint, { [spec.key]: url, limit: 10 }, key);
  return parseComments(output);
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
    const note = (source: string, r: PromiseSettledResult<TrendSignal[]>) => {
      if (r.status === "fulfilled") signals.push(...r.value);
      else if (!failures.some((f) => f.startsWith(source))) {
        const reason = r.reason instanceof Error ? r.reason.message : String(r.reason);
        failures.push(`${source}: ${reason.slice(0, 120)}`);
      }
    };
    note("tiktok", tt);
    note("reddit", rd);
    note("youtube", yt);
  }
  return { signals, failures };
}
