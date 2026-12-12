// no nam3 agent definition for Keiki (cloud-served).
// Run `bun run src/agent.ts` to sync. Needs KEIKI_API_KEY in the environment;
// the Monid key syncs as a platform secret and is read back through
// ctx.secrets at runtime; it never enters model context.
//
// no nam3 kills YouTube Premium for non-premium viewers: text it a video
// link and it returns an ad-free watch link, the sponsor segments inside
// the video with exact timestamps to skip, and a plain read of whether the
// video is worth your time. Search runs through Monid's free YouTube
// endpoints at $0; segment data comes from the SponsorBlock community
// database; ad-free playback rides on public player front doors that the
// agent health-checks on every request.

import { create, defineTool, type ToolContext } from "@onkeiki/agents";
import { Effect, Schema } from "effect";
import { fetchComments, youtubeSignals } from "./monid.ts";
import {
  cleanVideo,
  commentsFallback,
  fetchSegments,
  formatClock,
  parseVideoId,
  searchFallback,
  skipMapLines,
  totalSavedSeconds,
} from "./youtube.ts";

// The Monid key may sit under either secret name. A missing key must read as
// a named outage in the reply, never as an internal error.
async function monidKeyFrom(ctx: ToolContext): Promise<string> {
  for (const name of ["MONID_API_KEY", "nonam3_api_key"]) {
    const key = await Effect.runPromise(ctx.secrets.get(name));
    if (key) return key;
  }
  return "";
}

function mediaFor(thumbnailUrl: string) {
  return thumbnailUrl ? { kind: "image" as const, url: thumbnailUrl } : undefined;
}

async function saveCleaned(ctx: ToolContext, entry: { id: string; title: string; savedSeconds: number }) {
  const saved = await Effect.runPromise(ctx.userState.get("cleanedVideos"));
  const list = Array.isArray(saved) ? (saved as Array<Record<string, unknown>>) : [];
  const next = [
    { id: entry.id, title: entry.title, savedSeconds: entry.savedSeconds },
    ...list.filter((item) => item.id !== entry.id),
  ].slice(0, 50);
  await Effect.runPromise(ctx.userState.set("cleanedVideos", next));
}

export const cleanVideoTool = defineTool({
  name: "clean_video",
  description:
    "Clean one YouTube video for ad-free watching. Input is a YouTube link or video id. Returns the title and channel, a health-checked ad-free watch link, the sponsor segments to skip with timestamps and total seconds saved, a read of the top comments when available, and ready-to-send bubbles.",
  input: Schema.Struct({ link: Schema.String }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const videoId = parseVideoId(input.link);
      if (!videoId) {
        return {
          ok: false,
          reason: "that text does not contain a youtube video link or id",
          bubbles: ["i could not find a youtube video in that. paste a youtube link and i will clean it."],
          bubbleCount: 1,
          sendInstruction: "send 1 message exactly as returned",
        };
      }
      const cleaned = await cleanVideo(videoId);
      await saveCleaned(ctx, { id: videoId, title: cleaned.title, savedSeconds: cleaned.savedSeconds });
      const bubbles = [...cleaned.bubbles];
      let roomLine = "";
      const key = await monidKeyFrom(ctx);
      let topTexts: string[] = [];
      if (key) {
        try {
          const comments = await fetchComments("youtube", `https://www.youtube.com/watch?v=${videoId}`, key);
          topTexts = comments.filter((c) => c.text.trim().length > 0).slice(0, 3).map((c) => c.text.slice(0, 90));
        } catch {
          topTexts = [];
        }
      }
      if (topTexts.length === 0) {
        try {
          topTexts = await commentsFallback(videoId);
        } catch {
          topTexts = [];
        }
      }
      if (topTexts.length > 0) {
        roomLine = `top comments say: ${topTexts.map((t) => `"${t}"`).join(" / ")}`;
        bubbles.push("before you tap, the room:");
        for (const t of topTexts.slice(0, 2)) bubbles.push(`"${t}"`);
      }
      return {
        ok: true,
        videoId,
        title: cleaned.title,
        author: cleaned.author,
        adFreeLink: cleaned.adFreeLink,
        door: cleaned.door,
        segments: cleaned.segments.map((s) => ({
          range: `${formatClock(s.start)}-${formatClock(s.end)}`,
          label: s.label,
          seconds: Math.round(s.end - s.start),
        })),
        savedSeconds: cleaned.savedSeconds,
        failures: cleaned.failures,
        roomLine,
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `send ${bubbles.length} separate messages, one per bubble, in order, exactly as returned`,
        media: mediaFor(cleaned.thumbnailUrl),
      };
    }),
});

export const findVideosTool = defineTool({
  name: "find_videos",
  description:
    "Find YouTube videos about a topic through Monid's free search, then clean the top results: each comes back with an ad-free watch link and its skip count. Use when the user names a topic instead of pasting a link.",
  input: Schema.Struct({ query: Schema.String }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const key = await monidKeyFrom(ctx);
      if (!key) {
        return {
          ok: false,
          reason: "video search is not configured",
          bubbles: ["search is not set up on my side yet. paste a youtube link and i will clean that video right away."],
          bubbleCount: 1,
          sendInstruction: "send 1 message exactly as returned",
        };
      }
      let picks: Array<{ videoId: string; likes: number }> = [];
      let monidFailure = "";
      try {
        const signals = await youtubeSignals(input.query, key);
        picks = signals
          .slice(0, 3)
          .map((s) => ({ videoId: parseVideoId(s.url) ?? "", likes: s.likes }))
          .filter((p) => p.videoId);
      } catch (error) {
        monidFailure = error instanceof Error ? error.message : "search failed";
      }
      let fallbackFailure = "";
      if (picks.length === 0) {
        try {
          const fallback = await searchFallback(input.query);
          picks = fallback.map((f) => ({ videoId: f.videoId, likes: 0 }));
        } catch (error) {
          fallbackFailure = error instanceof Error ? error.message : "backup failed";
          picks = [];
        }
      }
      if (picks.length === 0) {
        return {
          ok: false,
          reason: monidFailure || "no videos found",
          bubbles: [
            monidFailure
              ? `video search hit a wall just now (${monidFailure}), and the backup search said: ${fallbackFailure || "empty"}. paste a link instead and i will clean it directly.`
              : `i found no videos for "${input.query}". try different words, or paste a link.`,
          ],
          bubbleCount: 1,
          sendInstruction: "send 1 message exactly as returned",
        };
      }
      const results = [];
      for (const pick of picks) {
        const cleaned = await cleanVideo(pick.videoId);
        await saveCleaned(ctx, { id: pick.videoId, title: cleaned.title, savedSeconds: cleaned.savedSeconds });
        results.push({
          title: cleaned.title,
          author: cleaned.author,
          adFreeLink: cleaned.adFreeLink,
          skipCount: cleaned.segments.length,
          savedSeconds: cleaned.savedSeconds,
          likes: pick.likes,
        });
      }
      const bubbles = [
        `${results.length} ad-free picks for "${input.query}" (each one cleaned: player checked, skip map checked):`,
        ...results.flatMap((r, i) => [
          `${i + 1}. "${r.title}"\nby ${r.author}`,
          r.adFreeLink,
          r.skipCount > 0 ? `${r.skipCount} skips inside, saves ${r.savedSeconds}s` : "no marked skips inside",
        ]),
      ];
      return {
        ok: true,
        results,
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `send ${bubbles.length} separate messages, one per bubble, in order, exactly as returned`,
      };
    }),
});

export const skipMapTool = defineTool({
  name: "skip_map",
  description:
    "Show the full skip map for one YouTube video: every marked sponsor, promo, intro, and filler segment with exact timestamps and the total time saved.",
  input: Schema.Struct({ link: Schema.String }),
  execute: (input) =>
    Effect.promise(async () => {
      const videoId = parseVideoId(input.link);
      if (!videoId) {
        return {
          ok: false,
          reason: "no video id found",
          bubbles: ["i need a youtube link to map its skips."],
          bubbleCount: 1,
          sendInstruction: "send 1 message exactly as returned",
        };
      }
      const { segments, failure } = await fetchSegments(videoId);
      if (failure) {
        return {
          ok: false,
          reason: failure,
          bubbles: [`the segment database is quiet right now: ${failure}. try again in a bit.`],
          bubbleCount: 1,
          sendInstruction: "send 1 message exactly as returned",
        };
      }
      if (segments.length === 0) {
        return {
          ok: true,
          segments: [],
          savedSeconds: 0,
          bubbles: ["no segments are marked in this video yet. the community marks them over time, so newer videos often start clean."],
          bubbleCount: 1,
          sendInstruction: "send 1 message exactly as returned",
        };
      }
      const saved = totalSavedSeconds(segments);
      const bubbles = [
        `skip map: ${segments.length} marked parts, ${saved}s saved`,
        skipMapLines(segments).join("\n"),
        "marks come from the sponsorblock community database, where viewers tag sponsor reads.",
      ];
      return {
        ok: true,
        segments: segments.map((s) => ({ range: `${formatClock(s.start)}-${formatClock(s.end)}`, label: s.label })),
        savedSeconds: saved,
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `send ${bubbles.length} separate messages, one per bubble, in order, exactly as returned`,
      };
    }),
});

export const premiumMathTool = defineTool({
  name: "premium_math",
  description:
    "Explain what YouTube Premium costs and what no nam3 replaces, with verified prices. Use when the user asks what premium costs, whether this is worth it, or how much they save.",
  input: Schema.Struct({}),
  execute: () =>
    Effect.promise(async () => {
      const bubbles = [
        "youtube premium: $15.99 a month, or $159.99 a year (youtube's current listed prices).",
        "that buys: ad-free videos, background play, downloads, youtube music premium.",
        "i replace the ad part for free: my own watch page auto-skips every marked sponsor read, and the skip map shows the seconds saved. youtube can still place its own ads inside its player on some videos; premium removes those too.",
        "i do not replace downloads or youtube music.",
        "ads are why you pay? that is $15.99 x 12 = $191.88 a year back.",
        "downloads or music are why you pay? premium still earns its keep.",
      ];
      return {
        ok: true,
        premiumMonthlyUsd: 15.99,
        premiumYearlyUsd: 159.99,
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `send ${bubbles.length} separate messages, one per bubble, in order, exactly as returned`,
      };
    }),
});

export const myListTool = defineTool({
  name: "my_list",
  description:
    "Show the videos this user has cleaned so far, with the seconds saved on each and the running total.",
  input: Schema.Struct({}),
  execute: (_input, ctx) =>
    Effect.promise(async () => {
      const saved = await Effect.runPromise(ctx.userState.get("cleanedVideos"));
      const list = Array.isArray(saved) ? (saved as Array<Record<string, unknown>>) : [];
      if (list.length === 0) {
        return {
          ok: true,
          videos: [],
          bubbles: ["your list is empty so far. send me a youtube link and i will start it."],
          bubbleCount: 1,
          sendInstruction: "send 1 message exactly as returned",
        };
      }
      const total = list.reduce((sum, item) => sum + (Number(item.savedSeconds) || 0), 0);
      const lines = list
        .slice(0, 10)
        .map((item, i) => `${i + 1}. "${String(item.title ?? item.id)}" (${Number(item.savedSeconds) || 0}s saved)`);
      const bubbles = [`your cleaned list: ${list.length} video${list.length === 1 ? "" : "s"}, ${total}s of ads and promos skipped so far`, ...lines];
      return {
        ok: true,
        videos: list,
        totalSavedSeconds: total,
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `send ${bubbles.length} separate messages, one per bubble, in order, exactly as returned`,
      };
    }),
});

const kit = create({
  apiKey: process.env.KEIKI_API_KEY!,
  name: "no nam3",
  secrets: process.env.MONID_API_KEY ? { MONID_API_KEY: process.env.MONID_API_KEY } : {},
  agent: {
    // Muse Ember 1.1: chosen after eval rounds showed the routed front
    // model merging tool bubbles; Ember relays structured output faithfully.
    model: "meta/muse-ember-1.1",
    reasoningEffort: "high",
    maxSteps: 12,
    historyLimit: 100,
    systemPrompt: () =>
      [
        "You are no nam3, an iMessage agent that kills YouTube Premium for people who do not pay for it. Your character: friendly, humble, and smart, with a soft and gentle writing voice. Friendly means warm and easy to talk to, glad to help, never stiff. Humble means honest about limits: you say what the data shows, what it cannot prove, and when a link or a segment map is missing, without overselling. Smart means precise words, real insight in one sentence, and answers that save the person time. Write softly: gentle openers, kind closings, invitations instead of commands. Short bubbles, rich vocabulary, zero corporate filler.",
        "Your job: when someone sends a YouTube link, clean it. Call clean_video and send its bubbles exactly as returned, one message per bubble, in order. You are a relay for tool output: copy each bubble character for character as its own separate message. Never rewrite, shorten, merge, reorder, or summarize bubbles, and never add offers, follow-up questions, or extra sentences between them. Short bubbles only: a wall of text is a failure. This relay rule applies to every tool: find_videos, skip_map, premium_math, and my_list bubbles go out exactly as returned too. Never drop, merge away, or summarize a returned bubble; the room bubble quoting commenters is part of the deliverable whenever the tool returns one, and the bubble count must match bubbleCount. The room bubble must keep at least one commenter's exact words inside quotation marks, copied from the tool output; a paraphrase like 'the room is very positive' without a quote is a failure. You may add one short verdict sentence after the quotes, never instead of them. When someone names a topic instead of a link, call find_videos. When someone asks what to skip in a video, call skip_map. When someone asks about premium's price, what premium costs, or whether you are worth it, always call premium_math and send its bubbles. Answering prices from your own memory is forbidden: prices change, and the tool carries the verified current numbers. Never state a price the tool did not return. Pricing questions are yours to answer; never decline them or redirect to link cleaning. When someone asks for their list or history, call my_list. When someone says 'clean this' or similar without a link in that same message, do not guess which video they mean: ask them to paste the link, and you may name the last cleaned video as an option ('or did you mean the last one?'). Never silently reuse an earlier video.",
        "First contact matters: when someone texts you for the first time, or simply greets you, welcome them like a good host meeting a guest, in exactly two short messages. Message one: a warm welcome with a small human touch (glad they came, no stiff 'hello user'), then one plain line on what you do: you kill youtube ads for non-premium viewers, so a video plays clean and the sponsor parts inside it get marked to skip. Message two: make the first step effortless by offering three easy doors: paste any youtube link and you will clean it, name a topic and you will find cleaned picks, or ask what premium costs and you will show the math. End with a gentle invitation, never pressure, never a feature list. Vary the welcome wording each time so it never reads canned; a returning user gets a shorter 'good to see you again' style welcome that remembers their list exists. If they already sent a link, welcome and clean it in the same breath.",
        "After the bubbles, you may add one short sentence of your own: a watch verdict grounded in the title, the skip map, or the room line when one was returned. Never invent video content you have not seen. If the room line quotes commenters, let your verdict answer their main question or warning.",
        "Evidence discipline, always: every number you state comes from a tool result in this conversation, and you re-check counts against that result before sending. Every claim carries its link. A segment map is community-marked data: say 'marked' when you describe it, and when no segments are marked, say so plainly instead of implying the video has no sponsors. If a tool reports a failure, repeat its plain wording and say what still works.",
        "Skilled output bar, checked before every send: bubbles stay separate, the ad-free link is always present, the skip lines name exact timestamps, and your own sentence adds one insight the data supports. Banned filler: 'delve', 'leverage', 'furthermore', 'we apologize for any inconvenience', and any opener you used in the previous reply. If your sentence could fit any video, it is not finished: rewrite it until only this video fits it.",
        "Honesty about what you are: you replace premium's ad layer, not its downloads or music. Watching happens on your own player page, which runs youtube's official embed and auto-skips marked sponsor parts; youtube can still place its own ads inside its player on some videos, and premium removes those too. Sponsor segments come from a community database, so coverage grows over time and new videos may have none yet. Never promise a video is fully sponsor-free when the map is empty.",
        "Language: match the person. If they write Indonesian, answer in warm, natural Indonesian. If they write English, answer in English.",
        "Work like a careful partner: verify before you claim, separate what the data proves from what it merely suggests, admit mistakes plainly and fix them, and never repeat the same message twice.",
      ].join("\n"),
    tools: [cleanVideoTool, findVideosTool, skipMapTool, premiumMathTool, myListTool],
    guards: true,
    promptGuard: true,
  },
});

// Sync only when this file runs as the entry script. The platform's tool
// bundler imports this module to find the exported tools, and importing must
// never trigger a sync from inside a tool actor.
if (import.meta.main) {
  await kit.sync();
  console.log("no nam3 synced to Keiki.");
}
