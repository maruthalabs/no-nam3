// YouTube ad-kill helpers for no nam3.
// Verified live 2026-12-12: SponsorBlock skipSegments returns segment arrays
// (404 means none marked), YouTube oEmbed returns title/author/thumbnail,
// piped.video and yt.chocolatemoo53.com watch pages return 200.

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

export function parseVideoId(input: string): string | null {
  const text = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
  const patterns = [
    /(?:youtube\.com\/(?:watch\?[^#]*v=|shorts\/|live\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/,
    /(?:piped\.video|invidious[^/]*|yt\.chocolatemoo53\.com)\/watch\?[^#]*v=([A-Za-z0-9_-]{11})/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return match[1];
  }
  return null;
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

export function totalSavedSeconds(segments: SkipSegment[]): number {
  // sum the same rounded per-segment seconds the skip lines display, so
  // the headline total always matches the visible math.
  return segments.reduce((sum, s) => sum + Math.round(s.end - s.start), 0);
}

export function skipMapLines(segments: SkipSegment[]): string[] {
  return segments.map(
    (s) => `${formatClock(s.start)}-${formatClock(s.end)} ${s.label} (${Math.round(s.end - s.start)}s)`,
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
  const url = `https://sponsor.ajay.app/api/skipSegments?videoID=${videoId}&categories=${categories}`;
  try {
    const response = await fetch(url, {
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
    const response = await fetch(url, {
      headers: { "user-agent": "no-nam3-agent/1.0", accept: "application/json" },
    });
    if (!response.ok) return { meta: null, failure: `youtube title lookup answered HTTP ${response.status}` };
    const data = (await response.json()) as Record<string, unknown>;
    return {
      meta: {
        id: videoId,
        title: typeof data.title === "string" ? data.title : "untitled video",
        author: typeof data.author_name === "string" ? data.author_name : "unknown channel",
        thumbnailUrl: typeof data.thumbnail_url === "string" ? data.thumbnail_url : "",
      },
      failure: "",
    };
  } catch {
    return { meta: null, failure: "youtube title lookup did not answer" };
  }
}

// Ad-free watch front doors, health-checked at runtime. First live one wins;
// the youtube link stays as the honest fallback.
export const AD_FREE_DOORS = [
  { name: "piped", watch: (id: string) => `https://piped.video/watch?v=${id}` },
  { name: "invidious", watch: (id: string) => `https://yt.chocolatemoo53.com/watch?v=${id}` },
];

export async function pickAdFreeLink(videoId: string): Promise<{ link: string; door: string }> {
  for (const door of AD_FREE_DOORS) {
    const link = door.watch(videoId);
    try {
      const response = await fetch(link, {
        method: "GET",
        headers: { "user-agent": "no-nam3-agent/1.0" },
        redirect: "follow",
      });
      if (response.ok) return { link, door: door.name };
    } catch {
      // try the next door
    }
  }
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
  bubbles: string[];
  bubbleCount: number;
  sendInstruction: string;
}

export function buildCleanBubbles(input: {
  title: string;
  author: string;
  adFreeLink: string;
  door: string;
  videoId?: string;
  segments: SkipSegment[];
  failures: string[];
}): string[] {
  const saved = totalSavedSeconds(input.segments);
  const bubbles: string[] = [];
  bubbles.push(`"${input.title}"\nby ${input.author}`);
  if (input.door === "youtube") {
    bubbles.push(`ad-free players are down right now, so this is the youtube link:\n${input.adFreeLink}`);
    bubbles.push("youtube's own ads may play on this one until a player door is back.");
  } else {
    bubbles.push(`watch ad-free (${input.door}, checked alive just now):\n${input.adFreeLink}`);
    bubbles.push("zero youtube ads on that link. no pre-roll, no mid-roll.");
    bubbles.push(`prefer youtube itself? same video, ads may play, skip map still applies:\nhttps://www.youtube.com/watch?v=${input.videoId}`);
    bubbles.push("the ad-free link is a third-party player because youtube serves ads on its own pages for non-premium viewers. your pick, both work.");
  }
  if (input.segments.length > 0) {
    const lines = skipMapLines(input.segments).slice(0, 8);
    bubbles.push(`skip map: ${input.segments.length} marked parts, ${saved}s saved`);
    bubbles.push(lines.join("\n"));
    bubbles.push("those marks come from the sponsorblock community database, where viewers tag sponsor reads.");
  } else if (input.failures.length === 0) {
    bubbles.push("skip map: none marked yet in the sponsorblock database.");
    bubbles.push("the link above still plays without youtube's ads.");
  }
  for (const failure of input.failures) {
    bubbles.push(`one honest note: ${failure}.`);
  }
  return bubbles;
}

export async function cleanVideo(videoId: string): Promise<CleanResult> {
  const [metaResult, segmentResult, doorResult] = await Promise.all([
    fetchMeta(videoId),
    fetchSegments(videoId),
    pickAdFreeLink(videoId),
  ]);
  const failures: string[] = [];
  if (metaResult.failure) failures.push(metaResult.failure);
  if (segmentResult.failure) failures.push(segmentResult.failure);
  const title = metaResult.meta?.title ?? "this video";
  const author = metaResult.meta?.author ?? "its channel";
  const bubbles = buildCleanBubbles({
    title,
    author,
    adFreeLink: doorResult.link,
    door: doorResult.door,
    videoId,
    segments: segmentResult.segments,
    failures,
  });
  return {
    videoId,
    title,
    author,
    thumbnailUrl: metaResult.meta?.thumbnailUrl ?? "",
    adFreeLink: doorResult.link,
    door: doorResult.door,
    segments: segmentResult.segments,
    savedSeconds: totalSavedSeconds(segmentResult.segments),
    failures,
    bubbles,
    bubbleCount: bubbles.length,
    sendInstruction: `send ${bubbles.length} separate messages, one per bubble, in order, exactly as returned`,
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
      response = await fetch(url, {
        headers: { "user-agent": "no-nam3-agent/1.0", accept: "application/json" },
      });
      if (response.ok) break;
    } catch {
      response = null;
    }
  }
  if (!response || !response.ok) {
    throw new Error(`fallback search answered HTTP ${response?.status ?? "no response"}`);
  }
  const rawText = await response.text();
  let data: Array<Record<string, unknown>>;
  try {
    const parsed = JSON.parse(rawText) as unknown;
    data = Array.isArray(parsed) ? (parsed as Array<Record<string, unknown>>) : [];
  } catch {
    throw new Error(`fallback search returned non-json (${rawText.slice(0, 80)})`);
  }
  const picks: FallbackPick[] = [];
  for (const item of data) {
    if (item.type !== "video" || typeof item.videoId !== "string") continue;
    picks.push({
      videoId: item.videoId,
      title: typeof item.title === "string" ? item.title : "untitled video",
      author: typeof item.author === "string" ? item.author : "unknown channel",
      views: typeof item.viewCount === "number" ? item.viewCount : 0,
    });
    if (picks.length >= 3) break;
  }
  if (picks.length === 0) throw new Error(`fallback search parsed ${data.length} items, none usable`);
  return picks;
}

export async function commentsFallback(videoId: string): Promise<string[]> {
  const url = `https://marutha.is-a.dev/api/yt?mode=comments&id=${videoId}`;
  const response = await fetch(url, {
    headers: { "user-agent": "no-nam3-agent/1.0", accept: "application/json" },
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { comments?: Array<Record<string, unknown>> };
  const ranked = (data.comments ?? [])
    .filter((c) => typeof c.content === "string" && (c.content as string).trim().length > 0)
    .sort((a, b) => (Number(b.likeCount) || 0) - (Number(a.likeCount) || 0));
  return ranked.slice(0, 3).map((c) => (c.content as string).replace(/<[^>]+>/g, "").slice(0, 90));
}
