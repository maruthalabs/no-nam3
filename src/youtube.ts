// YouTube ad-kill helpers for no nam3.
// Data routes: SponsorBlock skipSegments (404 means none marked), YouTube
// oEmbed for title/author/thumbnail, and our own watch page (youtube's
// official embed with sponsor auto-skip) health-checked at runtime.

export interface SkipSegment {
  category: string;
  start: number;
  end: number;
  label: string;
}

export interface VideoMeta {
  id: string;
  title: string;
  author: string;
  thumbnailUrl: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  sponsor: "sponsor ad",
  selfpromo: "self promo",
  interaction: "like and subscribe ask",
  intro: "intro",
  outro: "outro",
  preview: "preview",
  music_offtopic: "off-topic music",
  filler: "filler",
};

export type VideoKind = "video" | "short" | "live";

export function parseVideoRef(input: string): { id: string; kind: VideoKind } | null {
  const text = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return { id: text, kind: "video" };
  const short = text.match(/youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/i);
  if (short) return { id: short[1], kind: "short" };
  const live = text.match(/youtube\.com\/live\/([A-Za-z0-9_-]{11})/i);
  if (live) return { id: live[1], kind: "live" };
  const patterns = [
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?[^#]*v=|embed\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i,
    /(?:piped\.video|invidious[^/]*|yt\.chocolatemoo53\.com|marutha\.is-a\.dev)\/watch\?[^#]*v=([A-Za-z0-9_-]{11})/i,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return { id: match[1], kind: "video" };
  }
  return null;
}

export function parseVideoId(input: string): string | null {
  return parseVideoRef(input)?.id ?? null;
}

// fetch with a hard timeout so a slow door never stalls a turn.
export async function fetchT(url: string, init: RequestInit = {}, timeoutMs = 6000): Promise<Response> {
  return fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

// one normalizer for comment text from every route: strip markup, decode
// entities, collapse whitespace, neutralize inner quotes, honest truncation.
export function normalizeComment(raw: string): string {
  const decoded = raw
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, "'").replace(/&#39;/g, "'").replace(/&nbsp;/g, " ");
  const flat = decoded.replace(/"/g, "'").replace(/\s+/g, " ").trim();
  if (flat.length <= 110) return flat;
  const cut = flat.slice(0, 110);
  const atWord = cut.slice(0, cut.lastIndexOf(" "));
  return (atWord.length > 40 ? atWord : cut) + "…";
}

export function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(secs).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function parseSegments(raw: unknown): SkipSegment[] {
  if (!Array.isArray(raw)) return [];
  const segments: SkipSegment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const segment = record.segment;
    if (!Array.isArray(segment) || segment.length < 2) continue;
    const start = Number(segment[0]);
    const end = Number(segment[1]);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    const category = typeof record.category === "string" ? record.category : "sponsor";
    segments.push({
      category,
      start,
      end,
      label: CATEGORY_LABELS[category] ?? category.replaceAll("_", " "),
    });
  }
  return segments.sort((a, b) => a.start - b.start);
}

// merge overlapping marks into one timeline so the same seconds are never
// counted twice; combined labels keep the strongest category first.
export function mergeSegments(segments: SkipSegment[]): SkipSegment[] {
  const sorted = [...segments].sort((a, b) => a.start - b.start);
  const merged: SkipSegment[] = [];
  for (const seg of sorted) {
    const last = merged[merged.length - 1];
    if (last && seg.start < last.end) {
      last.end = Math.max(last.end, seg.end);
      if (!last.label.includes(seg.label)) last.label = `${last.label} + ${seg.label}`;
    } else {
      merged.push({ ...seg });
    }
  }
  return merged.filter((s) => Math.round(s.end) - Math.round(s.start) > 0);
}

export function displayedSeconds(seg: SkipSegment): number {
  return Math.round(seg.end) - Math.round(seg.start);
}

export function totalSavedSeconds(segments: SkipSegment[]): number {
  return mergeSegments(segments).reduce((sum, s) => sum + displayedSeconds(s), 0);
}

export const AD_LIKE = new Set(["sponsor", "selfpromo"]);

export function skipMapLines(segments: SkipSegment[]): string[] {
  return mergeSegments(segments).map(
    (s) => `${formatClock(s.start)}-${formatClock(s.end)} ${s.label} (${displayedSeconds(s)}s)`,
  );
}

const SEGMENT_CATEGORIES = [
  "sponsor",
  "selfpromo",
  "interaction",
  "intro",
  "outro",
  "preview",
  "music_offtopic",
  "filler",
];

export async function fetchSegments(videoId: string): Promise<{ segments: SkipSegment[]; failure: string }> {
  const categories = encodeURIComponent(JSON.stringify(SEGMENT_CATEGORIES));
  const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${encodeURIComponent(videoId)}&categories=${categories}`;
  try {
    const response = await fetchT(url, {
      headers: { "user-agent": "no-nam3-agent/1.0", accept: "application/json" },
    });
    if (response.status === 404) return { segments: [], failure: "" };
    if (!response.ok) return { segments: [], failure: `segment database answered HTTP ${response.status}` };
    const data = await response.json();
    return { segments: parseSegments(data), failure: "" };
  } catch {
    return { segments: [], failure: "segment database did not answer" };
  }
}

export async function fetchMeta(videoId: string): Promise<{ meta: VideoMeta | null; failure: string }> {
  const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
  try {
    const response = await fetchT(url, {
      headers: { "user-agent": "no-nam3-agent/1.0", accept: "application/json" },
    });
    if (response.status === 404 || response.status === 401) return { meta: null, failure: "video unavailable (private, deleted, or region-locked)" };
    if (!response.ok) return { meta: null, failure: `youtube title lookup answered HTTP ${response.status}` };
    const data = (await response.json()) as Record<string, unknown>;
    return {
      meta: {
        id: videoId,
        title: typeof data.title === "string" ? data.title : "",
        author: typeof data.author_name === "string" ? data.author_name : "",
        thumbnailUrl: typeof data.thumbnail_url === "string" ? data.thumbnail_url : "",
      },
      failure: "",
    };
  } catch {
    return { meta: null, failure: "youtube title lookup did not answer" };
  }
}

// First-party watch page: our own player page running youtube's official
// embed with sponsor auto-skip. No third-party player sites. The page is
// health-checked at runtime; the youtube link stays as the honest fallback.
export const WATCH_PAGE = (id: string) => `https://marutha.is-a.dev/watch?v=${id}`;

let watchHealth: { ok: boolean; at: number } | null = null;

export async function pickAdFreeLink(videoId: string): Promise<{ link: string; door: string }> {
  const link = WATCH_PAGE(videoId);
  const now = Date.now();
  if (!watchHealth || now - watchHealth.at > 60_000) {
    let ok = false;
    try {
      const response = await fetchT(link, {
        method: "GET",
        headers: { "user-agent": "no-nam3-agent/1.0" },
        redirect: "follow",
      }, 5000);
      const finalUrl = new URL(response.url);
      ok = response.ok && finalUrl.hostname === "marutha.is-a.dev" && finalUrl.pathname.startsWith("/watch");
    } catch {
      ok = false;
    }
    watchHealth = { ok, at: now };
  }
  if (watchHealth.ok) return { link, door: "no nam3 watch" };
  return { link: `https://www.youtube.com/watch?v=${videoId}`, door: "youtube" };
}

export interface CleanResult {
  videoId: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  adFreeLink: string;
  door: string;
  segments: SkipSegment[];
  savedSeconds: number;
  failures: string[];
  metaFailed: boolean;
  segmentsFailed: boolean;
  bubbles: string[];
  bubbleCount: number;
  sendInstruction: string;
}

export function buildCleanBubbles(input: {
  title: string;
  author: string;
  adFreeLink: string;
  door: string;
  videoId: string;
  kind: VideoKind;
  segments: SkipSegment[];
  metaFailed: boolean;
  segmentsFailed: boolean;
  failures: string[];
}): string[] {
  const merged = mergeSegments(input.segments);
  const saved = merged.reduce((sum, seg) => sum + displayedSeconds(seg), 0);
  const adLike = merged.filter((seg) => AD_LIKE.has(seg.category));
  const adSaved = adLike.reduce((sum, seg) => sum + displayedSeconds(seg), 0);
  const bubbles: string[] = [];
  if (input.metaFailed || !input.title) {
    bubbles.push("title unavailable for this one (youtube's lookup did not answer), but the link and skip map below are real.");
  } else {
    bubbles.push(`"${input.title}"\nby ${input.author}`);
  }
  if (input.kind === "live") bubbles.push("note: this is a live stream link, so the skip map is a snapshot and will grow as the stream runs.");
  if (input.kind === "short") bubbles.push("note: this is a short, so marked seconds are counted against a short runtime.");
  if (input.door === "youtube") {
    bubbles.push(`my watch page did not answer just now, so this is the youtube link:\n${input.adFreeLink}`);
    bubbles.push("on youtube.com the timestamps below are manual skips; nothing auto-skips there, and youtube's own ads may play.");
  } else {
    bubbles.push(`watch here (my own player page, answered just now):\n${input.adFreeLink}`);
    bubbles.push("when the player runs, it seeks past the marked sponsor parts below. youtube may still place its own ads inside its player on some videos.");
    bubbles.push(`prefer youtube itself? same video; there the timestamps are manual and ads may play:\nhttps://www.youtube.com/watch?v=${input.videoId}`);
  }
  if (input.segmentsFailed) {
    bubbles.push("skip map unavailable right now: the sponsorblock database did not answer. that is not the same as zero marked parts.");
  } else if (merged.length > 0) {
    const other = merged.length - adLike.length;
    bubbles.push(
      `skip map (sponsorblock community database): ${merged.length} marked parts, ${saved}s of marked time` +
        (other > 0 ? ` (${adSaved}s sponsor/promo, ${saved - adSaved}s intro/outro/other)` : ""),
    );
    const lines = skipMapLines(merged);
    for (let i = 0; i < lines.length; i += 6) bubbles.push(lines.slice(i, i + 6).join("\n"));
  } else {
    bubbles.push("skip map: none marked yet in the sponsorblock database. that does not prove there are no sponsor reads; marks appear as viewers tag them.");
  }
  for (const failure of input.failures) {
    bubbles.push(`one honest note: ${failure}.`);
  }
  return bubbles;
}

export async function cleanVideo(
  videoId: string,
  kind: VideoKind = "video",
  fallbackMeta?: { title: string; author: string },
): Promise<CleanResult> {
  const [metaResult, segmentResult, doorResult] = await Promise.all([
    fetchMeta(videoId),
    fetchSegments(videoId),
    pickAdFreeLink(videoId),
  ]);
  const metaFailed = !metaResult.meta && !fallbackMeta;
  const segmentsFailed = segmentResult.failure !== "";
  const failures: string[] = [];
  if (metaResult.failure && !fallbackMeta) failures.push(metaResult.failure);
  const title = metaResult.meta?.title || fallbackMeta?.title || "";
  const author = metaResult.meta?.author || fallbackMeta?.author || "";
  const segments = mergeSegments(segmentResult.segments);
  const bubbles = buildCleanBubbles({
    title,
    author,
    adFreeLink: doorResult.link,
    door: doorResult.door,
    videoId,
    kind,
    segments,
    metaFailed,
    segmentsFailed,
    failures,
  });
  return {
    videoId,
    title,
    author,
    thumbnailUrl: metaResult.meta?.thumbnailUrl ?? "",
    adFreeLink: doorResult.link,
    door: doorResult.door,
    segments,
    savedSeconds: totalSavedSeconds(segments),
    failures,
    metaFailed,
    segmentsFailed,
    bubbles,
    bubbleCount: bubbles.length,
    sendInstruction: `relay contract: send exactly ${bubbles.length} messages, one per bubble, in order, character for character. add nothing before, between, or after them.`,
  };
}

// Search and comments fallback through the public Invidious API, used when
// the Monid route is refused. Verified live: /api/v1/search returns video
// rows with videoId, title, author, viewCount.
export interface FallbackPick {
  videoId: string;
  title: string;
  author: string;
  views: number;
}

export async function searchFallback(query: string): Promise<FallbackPick[]> {
  const url = `https://marutha.is-a.dev/api/yt?mode=search&q=${encodeURIComponent(query)}`;
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await fetchT(url, {
        headers: { "user-agent": "no-nam3-agent/1.0", accept: "application/json" },
      });
      if (response.ok) break;
    } catch {
      response = null;
    }
  }
  if (!response || !response.ok) {
    throw new Error("backup search unavailable");
  }
  const rawText = await response.text();
  let data: Array<Record<string, unknown>>;
  try {
    const parsed = JSON.parse(rawText) as unknown;
    data = Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
  } catch {
    throw new Error("backup search unavailable");
  }
  const picks: FallbackPick[] = [];
  for (const item of data) {
    if (item.type !== "video" || typeof item.videoId !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(item.videoId)) continue;
    picks.push({
      videoId: item.videoId,
      title: typeof item.title === "string" ? item.title : "untitled video",
      author: typeof item.author === "string" ? item.author : "unknown channel",
      views: typeof item.viewCount === "number" ? item.viewCount : 0,
    });
    if (picks.length >= 3) break;
  }
  if (picks.length === 0) throw new Error("backup search found no usable videos");
  return picks;
}

export async function commentsFallback(videoId: string): Promise<string[]> {
  const url = `https://marutha.is-a.dev/api/yt?mode=comments&id=${encodeURIComponent(videoId)}`;
  const response = await fetchT(url, {
    headers: { "user-agent": "no-nam3-agent/1.0", accept: "application/json" },
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { comments?: Array<Record<string, unknown>> };
  const ranked = (data.comments ?? [])
    .filter((c) => typeof c.content === "string")
    .sort((a, b) => (Number(b.likeCount) || 0) - (Number(a.likeCount) || 0));
  const out: string[] = [];
  for (const c of ranked) {
    const text = normalizeComment(c.content as string);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= 3) break;
  }
  return out;
}
