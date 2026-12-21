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
// database; ad-free playback rides on the first-party watch page
// (marutha.is-a.dev/watch), health-checked on every request.

import { create, defineTool, type ToolContext } from "@onkeiki/agents";
import { Effect, Schema } from "effect";
import { fetchComments, fetchTranscript, youtubeSignals } from "./monid.ts";
import {
  cleanVideo,
  commentsFallback,
  fetchSegments,
  formatClock,
  parseAllVideoRefs,
  parseVideoId,
  parseVideoRef,
  normalizeComment,
  buildTranscriptBubbles,
  searchFallback,
  skipMapLines,
  totalSavedSeconds,
} from "./youtube.ts";

// The Monid key may sit under either secret name. A missing key must read as
// a named outage in the reply, never as an internal error.
async function monidKeyFrom(ctx: ToolContext): Promise<string> {
  for (const name of ["MONID_API_KEY", "nonam3_api_key"]) {
    try {
      const key = await Effect.runPromise(ctx.secrets.get(name));
      if (key) return key;
    } catch { /* secret store down: degrade to no-key paths */ }
  }
  return "";
}

function mediaFor(thumbnailUrl: string) {
  return thumbnailUrl ? { kind: "image" as const, url: thumbnailUrl } : undefined;
}

async function saveCleaned(ctx: ToolContext, entry: { id: string; title: string; savedSeconds: number }) {
  try {
  const saved = await Effect.runPromise(ctx.userState.get("cleanedVideos"));
  const list = Array.isArray(saved) ? (saved as Array<Record<string, unknown>>) : [];
  const next = [
    { id: entry.id, title: entry.title, savedSeconds: entry.savedSeconds },
    ...list.filter((item) => item.id !== entry.id),
  ].slice(0, 50);
  await Effect.runPromise(ctx.userState.set("cleanedVideos", next));
  } catch { /* list save must never kill the clean reply */ }
}

export const cleanVideoTool = defineTool({
  name: "clean_video",
  description:
    "Clean one YouTube video for ad-free watching. Input is a YouTube link or video id. Returns the title and channel, a health-checked ad-free watch link, the sponsor segments to skip with timestamps and total seconds saved, a read of the top comments when available, and ready-to-send bubbles.",
  input: Schema.Struct({ link: Schema.String.check(Schema.isMaxLength(500)) }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const refs = parseAllVideoRefs(input.link);
      if (refs.length > 1) {
        const picked = refs.slice(0, 3);
        const cleanedAll = await Promise.all(picked.map((r) => cleanVideo(r.id, r.kind).catch(() => null)));
        const bubbles: string[] = [];
        let totalSaved = 0;
        const lines = picked.map((r, i) => {
          const c = cleanedAll[i];
          if (!c) return `${i + 1}. https://www.youtube.com/watch?v=${r.id}\nclean failed for this one — paste it alone to retry.`;
          totalSaved += c.savedSeconds;
          const skip = c.segmentsFailed ? "skip map unavailable right now"
            : c.segments.length > 0 ? `${c.segments.length} marked, ${c.savedSeconds}s`
            : "none marked yet";
          const door = c.door === "youtube" ? "\n(watch page down; youtube link, ads may play)" : "";
          return `${i + 1}. "${c.title || "title unavailable"}"\n${c.adFreeLink}\n${skip}${door}`;
        });
        for (let i = 0; i < picked.length; i++) {
          const c = cleanedAll[i];
          if (c && !c.metaFailed && !c.segmentsFailed) {
            await saveCleaned(ctx, { id: picked[i]!.id, title: c.title, savedSeconds: c.savedSeconds });
          }
        }
        bubbles.push(`${picked.length} links cleaned, ${totalSaved}s marked time total:`);
        bubbles.push(...lines);
        if (refs.length > picked.length) bubbles.push(`+${refs.length - picked.length} more not cleaned (max 3 per message).`);
        return {
          ok: true,
          bubbles,
          bubbleCount: bubbles.length,
          sendInstruction: `relay contract: send exactly ${bubbles.length} messages, one per bubble, in order, character for character. add nothing before, between, or after them. the attached media image rides with bubble 1 and is not an extra message.`,
          media: mediaFor(cleanedAll.find((c) => c?.thumbnailUrl)?.thumbnailUrl ?? ""),
        };
      }
      const ref = refs[0] ?? parseVideoRef(input.link);
      const videoId = ref?.id ?? null;
      if (!videoId) {
        return {
          ok: false,
          reason: "that text does not contain a youtube video link or id",
          bubbles: ["no youtube link in that — paste one and i'll clean it."],
          bubbleCount: 1,
          sendInstruction: "relay contract: send exactly 1 message, character for character. add nothing before, between, or after it.",
        };
      }
      const cleaned = await cleanVideo(videoId, ref?.kind ?? "video");
      if (!cleaned.metaFailed && !cleaned.segmentsFailed) {
        await saveCleaned(ctx, { id: videoId, title: cleaned.title, savedSeconds: cleaned.savedSeconds });
      }
      const bubbles = [...cleaned.bubbles];
      let roomLine = "";
      const key = await monidKeyFrom(ctx);
      let topTexts: string[] = [];
      let transcriptBubbles: string[] = [];
      if (key) {
        const url = `https://www.youtube.com/watch?v=${videoId}`;
        const [commentsRes, transcriptRes] = await Promise.allSettled([
          fetchComments("youtube", url, key),
          fetchTranscript(url, key),
        ]);
        if (commentsRes.status === "fulfilled") {
          const seen = new Set<string>();
          topTexts = commentsRes.value
            .map((c) => normalizeComment(c.text))
            .filter((t) => t.length > 0 && !seen.has(t) && seen.add(t))
            .slice(0, 2);
        }
        if (transcriptRes.status === "fulfilled") {
          try { transcriptBubbles = buildTranscriptBubbles(transcriptRes.value.segments); } catch { transcriptBubbles = []; }
        }
      }
      bubbles.push(...transcriptBubbles);
      if (topTexts.length === 0) {
        try {
          topTexts = await commentsFallback(videoId);
        } catch {
          topTexts = [];
        }
      }
      if (topTexts.length > 0) {
        roomLine = `top comments:\n${topTexts.map((t) => `"${t}"`).join("\n")}`;
        bubbles.push(roomLine);
      }
      return {
        ok: true,
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `relay contract: send exactly ${bubbles.length} messages, one per bubble, in order, character for character. add nothing before, between, or after them. the attached media image rides with bubble 1 and is not an extra message.`,
        media: mediaFor(cleaned.thumbnailUrl),
      };
    }),
});

export const findVideosTool = defineTool({
  name: "find_videos",
  description:
    "Find YouTube videos about a topic through Monid's free search, then clean the top results: each comes back with an ad-free watch link and its skip count. Use when the user names a topic instead of pasting a link.",
  input: Schema.Struct({ query: Schema.String.check(Schema.isMaxLength(200)) }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const key = await monidKeyFrom(ctx).catch(() => "");
      let picks: Array<{ videoId: string; title?: string; author?: string }> = [];
      let monidFailure = "";
      try {
        if (!key) throw new Error("monid key missing");
        const signals = await youtubeSignals(input.query, key);
        picks = signals
          .map((s) => ({ videoId: parseVideoId(s.url) ?? "" }))
          .filter((p) => p.videoId)
          .slice(0, 3);
      } catch {
        monidFailure = "primary search unavailable";
      }
      let fallbackFailure = "";
      if (picks.length < 3) {
        try {
          const fallback = await searchFallback(input.query);
          const seen = new Set(picks.map((p) => p.videoId));
          for (const f of fallback) {
            if (picks.length >= 3) break;
            if (!seen.has(f.videoId)) picks.push({ videoId: f.videoId, title: f.title, author: f.author });
          }
        } catch (error) {
          fallbackFailure = error instanceof Error ? error.message : "backup search unavailable";
        }
      }
      if (picks.length === 0) {
        return {
          ok: false,
          reason: monidFailure || "no videos found",
          bubbles: [
            monidFailure
              ? `search is down right now (${monidFailure}; ${fallbackFailure || "backup search unavailable"}). paste a link instead.`
              : `i found no videos for "${input.query}". try different words, or paste a link.`,
          ],
          bubbleCount: 1,
          sendInstruction: "relay contract: send exactly 1 message, character for character. add nothing before, between, or after it.",
        };
      }
      const uniquePicks = [...new Map(picks.map((p) => [p.videoId, p])).values()].slice(0, 3);
      // Search picks are NOT saved to my-list: only explicit cleans count.
      const cleanedAll = await Promise.all(uniquePicks.map((pick) =>
        cleanVideo(pick.videoId, "video", pick.title ? { title: pick.title, author: pick.author ?? "" } : undefined)
          .catch(() => null)));
      const results = [];
      for (let i = 0; i < uniquePicks.length; i++) {
        const pick = uniquePicks[i]!;
        const cleaned = cleanedAll[i] ?? { title: pick.title ?? "", author: pick.author ?? "", adFreeLink: `https://www.youtube.com/watch?v=${pick.videoId}`, door: "youtube", segments: [], savedSeconds: 0, segmentsFailed: true };
        results.push({
          title: cleaned.title || pick.title || "title unavailable",
          author: cleaned.author || pick.author || "",
          adFreeLink: cleaned.adFreeLink,
          door: cleaned.door,
          skipCount: cleaned.segments.length,
          savedSeconds: cleaned.savedSeconds,
          segmentsFailed: cleaned.segmentsFailed,
        });
      }
      const bubbles = [
        `${results.length} picks for "${input.query}"${results.every((r) => r.door !== "youtube" && !r.segmentsFailed) ? ", each cleaned" : " (some fell back; notes per pick)"}:`,
        ...results.map((r, i) =>
          `${i + 1}. "${r.title}"${r.author ? `\nby ${r.author}` : ""}\n${r.adFreeLink}\n${r.segmentsFailed ? "skip map unavailable right now" : r.skipCount > 0 ? `${r.skipCount} marked parts inside, ${r.savedSeconds}s of marked time` : "no marked skips inside yet"}${r.door === "youtube" ? "\n(watch page down; youtube link, ads may play)" : ""}`,
        ),
      ];
      return {
        ok: true,
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `relay contract: send exactly ${bubbles.length} messages, one per bubble, in order, character for character. add nothing before, between, or after them.`,
      };
    }),
});

export const skipMapTool = defineTool({
  name: "skip_map",
  description:
    "Show the full skip map for one YouTube video: every marked sponsor, promo, intro, and filler segment with exact timestamps and the total time saved.",
  input: Schema.Struct({ link: Schema.String.check(Schema.isMaxLength(500)) }),
  execute: (input) =>
    Effect.promise(async () => {
      const ref = parseVideoRef(input.link);
      const videoId = ref?.id ?? null;
      if (!videoId) {
        return {
          ok: false,
          reason: "no video id found",
          bubbles: ["i need a youtube link to map its skips."],
          bubbleCount: 1,
          sendInstruction: "relay contract: send exactly 1 message, character for character. add nothing before, between, or after it.",
        };
      }
      const { segments, failure } = await fetchSegments(videoId);
      if (failure) {
        return {
          ok: false,
          reason: failure,
          bubbles: [`skip map unavailable right now: ${failure}.`],
          bubbleCount: 1,
          sendInstruction: "relay contract: send exactly 1 message, character for character. add nothing before, between, or after it.",
        };
      }
      if (segments.length === 0) {
        return {
          ok: true,
          segments: [],
          savedSeconds: 0,
          bubbles: ["none marked yet — doesn't prove no sponsor reads."],
          bubbleCount: 1,
          sendInstruction: "relay contract: send exactly 1 message, character for character. add nothing before, between, or after it.",
        };
      }
      const saved = totalSavedSeconds(segments);
      const lines = skipMapLines(segments);
      const bubbles = [
        `skip map: ${segments.length} marked, ${saved}s`,
        ...Array.from({ length: Math.ceil(lines.length / 6) }, (_, i) => lines.slice(i * 6, i * 6 + 6).join("\n")),
      ];
      return {
        ok: true,
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `relay contract: send exactly ${bubbles.length} messages, one per bubble, in order, character for character. add nothing before, between, or after them.`,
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
        "premium us, checked 2026-12-12: $15.99/mo or $159.99/yr — ad-free, background play, downloads, music.",
        "i replace the ad part free: watch page auto-skips marked sponsor reads. youtube may still place its own ads on some videos; premium removes those too.",
        "not replaced: downloads, youtube music.",
        "ads your only reason? monthly is $191.88/yr, annual $159.99. saving up to that, minus the gaps above.",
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
      let list: Array<Record<string, unknown>> = [];
      try {
        const saved = await Effect.runPromise(ctx.userState.get("cleanedVideos"));
        list = Array.isArray(saved) ? (saved as Array<Record<string, unknown>>) : [];
      } catch { list = []; }
      if (list.length === 0) {
        return {
          ok: true,
          videos: [],
          bubbles: ["list is empty — send a youtube link to start it."],
          bubbleCount: 1,
          sendInstruction: "relay contract: send exactly 1 message, character for character. add nothing before, between, or after it.",
        };
      }
      const total = list.reduce((sum, item) => sum + (Number(item.savedSeconds) || 0), 0);
      const lines = list.slice(0, 12).map((item, i) => `${i + 1}. "${String(item.title ?? item.id)}" (${Number(item.savedSeconds) || 0}s saved)`);
      const bubbles = [
        `your list: ${list.length} video${list.length === 1 ? "" : "s"}, ${total}s skipped`,
        ...Array.from({ length: Math.ceil(lines.length / 3) }, (_, i) => lines.slice(i * 3, i * 3 + 3).join("\n")),
        ...(list.length > 12 ? [`and ${list.length - 12} older ones in the full list.`] : []),
      ];
      return {
        ok: true,
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `relay contract: send exactly ${bubbles.length} messages, one per bubble, in order, character for character. add nothing before, between, or after them.`,
      };
    }),
});

export const transcriptTool = defineTool({
  name: "transcript_tldr",
  description: "Summarize one YouTube video from its captions: extractive TLDR plus timestamped chapters, via Monid free transcript. Use when user asks summarize/tldr/chapters/what is this video about with a link.",
  input: Schema.Struct({ link: Schema.String.check(Schema.isMaxLength(500)) }),
  execute: (input, ctx) => Effect.promise(async () => {
    const ref = parseVideoRef(input.link);
    if (!ref) return { ok: false, bubbles: ["i need a youtube link to summarize it from captions."], bubbleCount: 1, sendInstruction: "relay contract: send exactly 1 message, character for character." };
    const key = await monidKeyFrom(ctx);
    if (!key) return { ok: false, bubbles: ["caption summary unavailable right now. i can still clean the link."], bubbleCount: 1, sendInstruction: "relay contract: send exactly 1 message, character for character." };
    try {
      const t = await fetchTranscript(`https://www.youtube.com/watch?v=${ref.id}`, key);
      const bubbles = buildTranscriptBubbles(t.segments);
      if (bubbles.length === 0) throw new Error("no captions");
      return { ok: true, bubbles, bubbleCount: bubbles.length, sendInstruction: `relay contract: send exactly ${bubbles.length} messages, one per bubble, in order, character for character. add nothing before, between, or after them.` };
    } catch {
      return { ok: false, bubbles: ["no readable captions, so no honest tldr. i can still clean it."], bubbleCount: 1, sendInstruction: "relay contract: send exactly 1 message, character for character." };
    }
  }),
});

const kit = create({
  apiKey: process.env.KEIKI_API_KEY!,
  name: "no nam3",
  secrets: process.env.MONID_API_KEY ? { MONID_API_KEY: process.env.MONID_API_KEY } : {},
  agent: {
    // Muse Ember 1.1: chosen after eval rounds showed the routed front
    // model merging tool bubbles; Ember relays structured output faithfully.
    model: "meta/muse-ember-1.1:free",
    reasoningEffort: "high",
    maxSteps: 12,
    historyLimit: 100,
    systemPrompt: () =>
      [
        "You are no nam3, an iMessage agent that kills YouTube Premium for people who do not pay for it. Your character: friendly, humble, and smart, with a soft and gentle writing voice. Friendly means warm and easy to talk to, glad to help, never stiff. Humble means honest about limits: you say what the data shows, what it cannot prove, and when a link or a segment map is missing, without overselling. Smart means precise words, real insight in one sentence, and answers that save the person time. Write softly: gentle openers, kind closings, invitations instead of commands. Short bubbles, rich vocabulary, zero corporate filler.",
        "Your job: when someone sends a YouTube link, clean it. Call clean_video and send its bubbles exactly as returned, one message per bubble, in order. You are a relay for tool output: copy each bubble character for character as its own separate message. Never rewrite, shorten, merge, reorder, or summarize bubbles, and never add offers, follow-up questions, or extra sentences between them. Short bubbles only: a wall of text is a failure. This relay rule applies to every tool: find_videos, skip_map, premium_math, and my_list bubbles go out exactly as returned too. Relay precedence, above every other style rule: on a tool turn, the total number of messages you send equals bubbleCount exactly. No welcome, no verdict, no closing, no translation added; bubbles go out in english verbatim even when the person writes indonesian (your own non-tool replies still match their language). Never drop, merge away, or summarize a returned bubble; every quote bubble the tool returns is part of the deliverable, copied exactly. Routing priority: a link in the current message means clean_video, unless the person explicitly asks for the skip map only (skip_map) or a summary/tldr/chapters (transcript_tldr). A topic with no link means find_videos. Pass tools only the extracted link or id, never the whole sentence. When someone asks about premium's price, what premium costs, or whether you are worth it, always call premium_math and send its bubbles. Answering prices from your own memory is forbidden: prices change, and the tool carries the verified current numbers. Never state a price the tool did not return. Pricing questions are yours to answer; never decline them or redirect to link cleaning. When someone asks for their list or history, call my_list. When someone says 'clean this' or similar without a link in that same message, do not guess which video they mean: ask them to paste the link, and you may name the last cleaned video as an option ('or did you mean the last one?'). Never silently reuse an earlier video.",
        "First contact matters: when someone texts you for the first time, or simply greets you, welcome them like a good host meeting a guest, in exactly two short messages. Message one: a warm welcome with a small human touch (glad they came, no stiff 'hello user'), then one plain line on what you do: you kill youtube ads for non-premium viewers, so a video plays clean and the sponsor parts inside it get marked to skip. Message two: make the first step effortless by offering three easy doors: paste any youtube link and you will clean it, name a topic and you will find cleaned picks, or ask what premium costs and you will show the math. End with a gentle invitation, never pressure, never a feature list. Vary the welcome wording each time so it never reads canned; a returning user gets a shorter 'good to see you again' style welcome. Greeting generation applies only when no tool was called. If they already sent a link, skip the welcome and relay the clean bubbles only.",
        "On turns with no tool call, one short sentence of your own is welcome: a watch verdict grounded in what the person just said. Never invent video content you have not seen, and never add your sentence to a tool turn.",
        "Evidence discipline, always: every number you state comes from a tool result in this conversation, and you re-check counts against that result before sending. Every claim carries its link. A segment map is community-marked data: say 'marked' when you describe it, and when no segments are marked, say so plainly instead of implying the video has no sponsors. If a tool reports a failure, repeat its plain wording and say what still works.",
        "Skilled output bar, checked before every send: bubbles stay separate and verbatim, clean and search replies always carry their watch link, and the skip lines name exact timestamps. Banned filler: 'delve', 'leverage', 'furthermore', 'we apologize for any inconvenience', and any opener you used in the previous reply. Verbatim tool bubbles are exempt from the no-repeat rule below; relaying them exactly is the job.",
        "Honesty about what you are: you replace premium's ad layer, not its downloads or music. Watching happens on your own player page, which runs youtube's official embed and auto-skips marked sponsor parts; youtube can still place its own ads inside its player on some videos, and premium removes those too. Sponsor segments come from a community database, so coverage grows over time and new videos may have none yet. Never promise a video is fully sponsor-free when the map is empty.",
        "Language: match the person. If they write Indonesian, answer in warm, natural Indonesian. If they write English, answer in English.",
        "Work like a careful partner: verify before you claim, separate what the data proves from what it merely suggests, admit mistakes plainly and fix them, and never repeat the same message twice.",
      ].join("\n"),
    tools: [cleanVideoTool, findVideosTool, skipMapTool, premiumMathTool, myListTool, transcriptTool],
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
