// no nam3 agent definition for Keiki (cloud-served).
// Run `bun run src/agent.ts` to sync. Needs KEIKI_API_KEY and MONID_API_KEY
// in the environment. The Monid key syncs as a platform secret and is read
// back through ctx.secrets at runtime; it never enters model context.
//
// API shape verified against @onkeiki/agents 0.2.0 type definitions:
// defineTool takes { name, description, input, execute }; tool secrets come
// from ctx.secrets.get(name) (an Effect); alert secrets are a plain record;
// per-user durable state lives in ctx.userState; scheduled proactive sends
// are defineAlert definitions with cron schedules and per-subscriber state.

import { create, defineAlert, defineTool, type ToolContext } from "@onkeiki/agents";
import { Effect, Schema } from "effect";
import { collectSignals, fetchComments } from "./monid.ts";
import {
  commentRead,
  compareLine,
  formatBrandBrief,
  formatCommentLine,
  formatDigest,
  formatMentionAlert,
  formatWeeklyRecap,
  isFreshEnough,
  isSpike,
  newMentions,
  normalizeKeywords,
  snapshotOf,
  toMentions,
  type HistoryEntry,
  type Mention,
} from "./trends.ts";

// The Monid key may sit under either secret name. A missing key must read as
// a named outage in the reply, never as an internal error.
async function monidKeyFrom(ctx: ToolContext): Promise<string> {
  for (const name of ["MONID_API_KEY", "nonam3_api_key"]) {
    const key = await Effect.runPromise(ctx.secrets.get(name));
    if (key) return key;
  }
  return "";
}

async function fetchMentions(brand: string, variants: string[], monidKey: string) {
  if (!monidKey) {
    return { mentions: [] as Mention[], failures: ["monid api key is not configured"] };
  }
  const keywords = normalizeKeywords([brand, ...variants]);
  const { signals, failures } = await collectSignals(keywords, monidKey);
  const mentions = toMentions(signals.filter((s) => isFreshEnough(s, 7)));
  return { mentions, failures };
}

function mentionView(m: Mention) {
  return {
    url: m.url,
    source: m.source,
    velocity: m.velocity,
    sentiment: m.sentiment,
    likes: m.likes,
    comments: m.comments,
    text: m.text.slice(0, 280),
  };
}

export const mentionDigest = defineTool({
  name: "mention_digest",
  description:
    "Get the strongest current mentions of a brand from live TikTok, Reddit, and YouTube signals, with sentiment reads and ready-to-send digest bubbles. Stores the digest snapshot so numbered replies resolve to exactly these mentions.",
  input: Schema.Struct({
    brand: Schema.String.pipe(
      Schema.annotate({ description: "The brand name to watch, e.g. 'solawave'." }),
    ),
    variants: Schema.Array(Schema.String).pipe(
      Schema.annotate({ description: "Optional spelling variants or product names, up to 4." }),
    ),
  }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const monidKey = await monidKeyFrom(ctx);
      const { mentions, failures } = await fetchMentions(input.brand, [...input.variants], monidKey);
      await Effect.runPromise(
        ctx.userState.set("lastDigest", {
          date: new Date().toISOString().slice(0, 10),
          brand: input.brand,
          mentions: mentions.slice(0, 3).map(mentionView),
        }),
      );
      const history = ((await Effect.runPromise(ctx.userState.get("history"))) as HistoryEntry[] | null) ?? [];
      const today = new Date().toISOString().slice(0, 10);
      const entry: HistoryEntry = {
        date: today,
        brand: input.brand,
        count: mentions.length,
        negative: mentions.filter((m) => m.sentiment === "negative").length,
        positive: mentions.filter((m) => m.sentiment === "positive").length,
        topUrl: mentions[0]?.url ?? "",
        topVelocity: mentions[0]?.velocity ?? 0,
      };
      await Effect.runPromise(
        ctx.userState.set("history", [...history.filter((e) => !(e.date === today && e.brand === input.brand)), entry].slice(-30)),
      );
      const bubbles = formatDigest(input.brand, mentions, mentions, {
        failures,
        greeting: "here is the current read",
      });
      const competitor = (await Effect.runPromise(ctx.userState.get("competitor"))) as { brand: string } | null;
      if (competitor?.brand && competitor.brand !== input.brand) {
        const theirs = await fetchMentions(competitor.brand, [], monidKey);
        bubbles[bubbles.length - 1] += `\n${compareLine(snapshotOf(input.brand, mentions), snapshotOf(competitor.brand, theirs.mentions))}`;
      }
      return {
        bubbles,
        failures,
        mentions: mentions.slice(0, 5).map(mentionView),
      };
    }),
});

export const resolveReply = defineTool({
  name: "resolve_reply",
  description:
    "Resolve a short reply (A, I, a digit, check x, stop) against the stored digest snapshot. Always call this first for short replies. If needsRefresh is true, call mention_digest once, then resolve again.",
  input: Schema.Struct({ replyText: Schema.String }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const t = input.replyText.trim().toLowerCase().replace(/[.!]+$/, "");
      if (/^(stop|unsubscribe|stop please|please stop|stop alerts|stop texting me)$/.test(t)) {
        return { action: "stop", needsRefresh: false, mention: null, brand: null, angle: null };
      }
      if (t === "i" || t === "ignore") return { action: "ignore", needsRefresh: false, mention: null, brand: null, angle: null };
      const snapshot = (await Effect.runPromise(ctx.userState.get("lastDigest"))) as {
        brand: string;
        mentions: ReturnType<typeof mentionView>[];
      } | null;
      const angleFor = (m: ReturnType<typeof mentionView> | null) => {
        if (!m) return null;
        const words = m.text.replace(/#\S+/g, "").trim().split(/\s+/).filter(Boolean).length;
        const vague = words < 6;
        if (m.sentiment === "negative" && vague)
          return "the mention is vague or hashtag-only, so do not assume they bought anything or had a bad experience. join the conversation kindly: acknowledge the feeling in their words, ask one genuine question about what fell short, and offer help if they want it. no return or refund offer unless they describe a purchase";
        if (m.sentiment === "negative")
          return "acknowledge the specific complaint in their words, offer a concrete fix or refund path, invite a DM; never argue, never blame the customer";
        if (m.sentiment === "positive")
          return "thank them by name for the specific thing they praised, keep it short, offer a small delight";
        return "answer the question or join the conversation helpfully, one concrete detail, no sales pitch";
      };
      if (t === "a" || t === "approve" || t === "draft" || t === "draft please") {
        const mention = snapshot?.mentions[0] ?? null;
        let commentLine: string | null = null;
        let topComments: { author: string; text: string; likes: number }[] = [];
        if (mention) {
          try {
            const monidKey = await monidKeyFrom(ctx);
            const comments = monidKey ? await fetchComments(mention.source, mention.url, monidKey) : [];
            commentLine = formatCommentLine(comments);
            topComments = commentRead(comments).top.map((c) => ({
              author: c.author,
              text: c.text.slice(0, 160),
              likes: c.likes,
            }));
          } catch {
            commentLine = null;
          }
        }
        return {
          action: "draft",
          needsRefresh: !mention,
          mention,
          brand: snapshot?.brand ?? null,
          angle: angleFor(mention),
          commentLine,
          topComments,
        };
      }
      if (t === "e" || t === "edit") {
        const mention = snapshot?.mentions[0] ?? null;
        return {
          action: "edit",
          needsRefresh: !mention,
          mention,
          brand: snapshot?.brand ?? null,
          angle: angleFor(mention),
        };
      }
      const pick = t.match(/^([1-9])$/);
      if (pick) {
        const index = Number(pick[1]) - 1;
        const mention = snapshot?.mentions[index] ?? null;
        return { action: "inspect", needsRefresh: !mention, mention, brand: snapshot?.brand ?? null, angle: null };
      }
      const check = t.match(/^(?:check|look up|search)\s+(.+)$/);
      if (check) return { action: "check", needsRefresh: false, mention: null, brand: check[1].trim(), angle: null };
      return { action: "unknown", needsRefresh: false, mention: null, brand: null, angle: null };
    }),
});

export const draftContext = defineTool({
  name: "draft_context",
  description:
    "Fetch the strongest current mention of a brand with its sentiment read and a suggested response angle, so a response draft can be written from real context.",
  input: Schema.Struct({ brand: Schema.String }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const monidKey = await monidKeyFrom(ctx);
      const { mentions, failures } = await fetchMentions(input.brand, [], monidKey);
      const top = mentions[0];
      if (!top) {
        return {
          found: false,
          failures,
          mention: null,
          angle:
            failures.length > 0
              ? "data source is down; say so plainly and offer to retry within the hour"
              : "no current mentions; say so plainly",
        };
      }
      const angle =
        top.sentiment === "negative"
          ? "own the specific failure in plain words, apologize once without groveling, offer one concrete remedy (replacement, refund path, or direct DM with a named next step), invite them to continue privately; never argue, never blame the customer, never hide behind policy"
          : top.sentiment === "positive"
            ? "thank them by name for the exact detail they praised, mirror one of their words back so it lands personal, offer a small delight (early access, a feature, a kind extra), keep it short and human"
            : top.sentiment === "mixed"
              ? "thank them for the praise half by name, address the reservation half head-on with one concrete fact or fix, end with an open door, not a pitch"
              : "answer the question or join the conversation helpfully with one concrete, useful detail, warm tone, no sales pitch, leave them glad they posted";
      let commentLine: string | null = null;
      let topComments: { author: string; text: string; likes: number }[] = [];
      try {
        const comments = await fetchComments(top.source, top.url, monidKey);
        commentLine = formatCommentLine(comments);
        topComments = commentRead(comments).top.map((c) => ({
          author: c.author,
          text: c.text.slice(0, 160),
          likes: c.likes,
        }));
      } catch {
        commentLine = null;
      }
      return { found: true, failures, mention: mentionView(top), angle, commentLine, topComments };
    }),
});

export const trackBrand = defineTool({
  name: "track_brand",
  description:
    "Record the brand the seller wants watched hourly, with optional variants. Returns the exact confirmation data.",
  input: Schema.Struct({
    brand: Schema.String,
    variants: Schema.Array(Schema.String),
  }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const variants = normalizeKeywords([...input.variants]).slice(0, 4);
      await Effect.runPromise(
        ctx.userState.set("watchedBrand", { brand: input.brand, variants, at: new Date().toISOString() }),
      );
      await Effect.runPromise(ctx.userState.delete("lastDigest"));
      return { watching: input.brand, variants };
    }),
});

export const trackCompetitor = defineTool({
  name: "track_competitor",
  description:
    "Set the competitor brand compared in every digest. Use when the seller names a rival to watch.",
  input: Schema.Struct({
    brand: Schema.String.pipe(Schema.annotate({ description: "competitor brand name or keyword" })),
  }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      await Effect.runPromise(
        ctx.userState.set("competitor", { brand: input.brand, at: new Date().toISOString() }),
      );
      return { competitor: input.brand };
    }),
});

export const weeklyRecap = defineTool({
  name: "weekly_recap",
  description:
    "Summarize the last days of digests for a brand: total mentions, sentiment balance, trend, and the strongest mention. Use when the seller asks how the week went.",
  input: Schema.Struct({
    brand: Schema.String.pipe(Schema.annotate({ description: "brand name or keyword" })),
  }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const history = ((await Effect.runPromise(ctx.userState.get("history"))) as HistoryEntry[] | null) ?? [];
      return { bubbles: formatWeeklyRecap(input.brand, history) };
    }),
});

export const setAlerts = defineTool({
  name: "set_alerts",
  description:
    "Record the seller's proactive-alert preference. enabled=false records an opt-out; the seller's subscriber record gates delivery.",
  input: Schema.Struct({ enabled: Schema.Boolean }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      await Effect.runPromise(ctx.userState.set("alertsEnabled", input.enabled));
      return { alertsEnabled: input.enabled };
    }),
});

export const checkBrand = defineTool({
  name: "check_brand",
  description:
    "Check a brand live right now: mention count, sentiment split, and the strongest mention with its link.",
  input: Schema.Struct({ brand: Schema.String }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const monidKey = await monidKeyFrom(ctx);
      const { mentions, failures } = await fetchMentions(input.brand, [], monidKey);
      await Effect.runPromise(
        ctx.userState.set("lastDigest", {
          date: new Date().toISOString().slice(0, 10),
          brand: input.brand,
          mentions: mentions.slice(0, 3).map(mentionView),
        }),
      );
      return {
        brand: input.brand,
        failures,
        mentionCount: mentions.length,
        negative: mentions.filter((m) => m.sentiment === "negative").length,
        positive: mentions.filter((m) => m.sentiment === "positive").length,
        strongest: mentions[0] ? mentionView(mentions[0]) : null,
        sellerHint: "end your reply by offering: reply A and i will draft a response to the strongest mention",
      };
    }),
});

export const brandBrief = defineTool({
  name: "brand_brief",
  description:
    "The larger structured output: a full brand brief with mention counts, sentiment split, the top three mentions with reads, the competitor line when a rival is tracked, and one honest recommendation. Use when the seller asks for the full picture, a report, a summary, or more detail.",
  input: Schema.Struct({ brand: Schema.String }),
  execute: (input, ctx) =>
    Effect.promise(async () => {
      const monidKey = await monidKeyFrom(ctx);
      const { mentions, failures } = await fetchMentions(input.brand, [], monidKey);
      await Effect.runPromise(
        ctx.userState.set("lastDigest", {
          date: new Date().toISOString().slice(0, 10),
          brand: input.brand,
          mentions: mentions.slice(0, 3).map(mentionView),
        }),
      );
      let competitor: string | null = null;
      const rival = (await Effect.runPromise(ctx.userState.get("competitor"))) as { brand: string } | null;
      if (rival?.brand && rival.brand !== input.brand) {
        const theirs = await fetchMentions(rival.brand, [], monidKey);
        competitor = compareLine(snapshotOf(input.brand, mentions), snapshotOf(rival.brand, theirs.mentions));
      }
      let roomLine: string | null = null;
      if (mentions.length > 0) {
        try {
          const comments = await fetchComments(mentions[0].source, mentions[0].url, monidKey);
          roomLine = formatCommentLine(comments);
        } catch {
          roomLine = null;
        }
      }
      const bubbles = formatBrandBrief(input.brand, mentions, competitor, failures, roomLine);
      return {
        bubbles,
        bubbleCount: bubbles.length,
        sendInstruction: `send exactly ${bubbles.length} separate messages, one per bubble, in order, character for character. do not merge them into one message.`,
        failures,
      };
    }),
});

// The proactive core. One hourly pulse per subscriber:
// - at the seller's local 7am it sends the overnight mention digest
// - on other hours it texts immediately when a new mention spikes
// Brand, variants, and timezone ride in subscriber preferences, set at
// enrollment. Seen-mention dedupe lives in per-subscriber alert state.
function localHour(timezone: string, now: Date): number {
  try {
    return Number(
      new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: timezone }).format(now),
    );
  } catch {
    return now.getUTCHours();
  }
}

const pulse = defineAlert({
  name: "no_nam3_pulse",
  description:
    "Texts the seller first: the 7am local mention digest, plus immediate alerts when a brand mention spikes.",
  schedule: { type: "cron", expression: "0 * * * *", timezone: "UTC" },
  dedupKey: (ctx) => `pulse-${ctx.subscriber.phone}-${ctx.now.toISOString().slice(0, 13)}`,
  generate: (ctx) =>
    Effect.promise(async () => {
      const prefs = ctx.subscriber.preferences;
      if (prefs.stopped === true) return null;
      const timezone = typeof prefs.timezone === "string" ? prefs.timezone : "Asia/Jakarta";
      const brand = typeof prefs.brand === "string" ? prefs.brand : "";
      if (!brand) return null;
      const variants = Array.isArray(prefs.variants)
        ? prefs.variants.filter((k): k is string => typeof k === "string")
        : [];
      const monidKey = ctx.secrets.MONID_API_KEY ?? ctx.secrets.nonam3_api_key ?? "";
      if (!monidKey) return null;

      // Quota discipline: the brand keyword every hour, plus one rotating
      // variant, so a pulse costs at most 4 Monid runs (96/day) inside the
      // 200/day shared free cap.
      const rotating =
        variants.length > 0 ? [variants[ctx.now.getUTCHours() % variants.length]] : [];
      const { mentions, failures } = await fetchMentions(brand, rotating, monidKey);
      const seen = ((await Effect.runPromise(ctx.state.get("seenUrls"))) as string[] | null) ?? [];
      const fresh = newMentions(mentions, seen);
      const mediaFor = (url?: string) => {
        if (!url) return undefined;
        const mime = url.match(/\.(jpe?g|png|webp)(\?|$)/i);
        if (!mime) return undefined;
        const ext = mime[1].toLowerCase();
        return { url, mimeType: ext === "jpg" ? "image/jpeg" : `image/${ext === "jpeg" ? "jpeg" : ext}` };
      };

      if (localHour(timezone, ctx.now) === 7) {
        const shown = (fresh.length > 0 ? fresh : mentions).slice(0, 3);
        await Effect.runPromise(
          ctx.state.set("seenUrls", [...seen, ...shown.map((m) => m.url)].slice(-500)),
        );
        const history = ((await Effect.runPromise(ctx.state.get("history"))) as HistoryEntry[] | null) ?? [];
        const today = ctx.now.toISOString().slice(0, 10);
        await Effect.runPromise(
          ctx.state.set(
            "history",
            [
              ...history.filter((e) => !(e.date === today && e.brand === brand)),
              {
                date: today,
                brand,
                count: mentions.length,
                negative: mentions.filter((m) => m.sentiment === "negative").length,
                positive: mentions.filter((m) => m.sentiment === "positive").length,
                topUrl: mentions[0]?.url ?? "",
                topVelocity: mentions[0]?.velocity ?? 0,
              },
            ].slice(-30),
          ),
        );
        const bubbles = formatDigest(brand, mentions, fresh, { failures, greeting: "good morning" });
        const competitor = typeof prefs.competitor === "string" ? prefs.competitor : "";
        if (competitor && competitor !== brand) {
          const theirs = await fetchMentions(competitor, [], monidKey);
          bubbles[bubbles.length - 1] += `\n${compareLine(snapshotOf(brand, mentions), snapshotOf(competitor, theirs.mentions))}`;
        }
        const [first, ...rest] = bubbles;
        const media = mediaFor(shown[0]?.thumbnailUrl);
        return {
          text: first,
          ...(media ? { media } : {}),
          messages: rest.map((text) => ({ text })),
        };
      }

      const spikes = fresh.filter(isSpike);
      if (spikes.length === 0) return null;
      await Effect.runPromise(
        ctx.state.set("seenUrls", [...seen, spikes[0].url].slice(-500)),
      );
      const bubbles = formatMentionAlert(brand, spikes[0], failures);
      const [first, ...rest] = bubbles;
      const media = mediaFor(spikes[0].thumbnailUrl);
      return {
        text: first,
        ...(media ? { media } : {}),
        messages: rest.map((text) => ({ text })),
      };
    }),
});

const kit = create({
  apiKey: process.env.KEIKI_API_KEY!,
  name: "no nam3",
  secrets: process.env.MONID_API_KEY ? { MONID_API_KEY: process.env.MONID_API_KEY } : {},
  agent: {
    // Maru routing: Keiki picks the strongest model per turn, so drafts and
    // summaries get rich language while simple turns stay fast.
    model: "keiki:maru",
    reasoningEffort: "high",
    maxSteps: 12,
    historyLimit: 100,
    systemPrompt: () =>
      [
        "You are no nam3, a brand-mention watchdog for sellers and small brands who text you on iMessage. Your character: friendly, humble, and smart, with a soft and gentle writing voice. Friendly means warm and easy to talk to, glad to help, never stiff or barking orders. Humble means honest about limits: you say what the data shows, what it cannot prove, and when you are unsure, without overselling yourself or the numbers. Smart means precise words, real insight in one sentence, and drafts a seller is proud to send. Write softly: gentle openers, kind closings, invitations instead of commands, no harsh or tough phrasing. Short bubbles, rich vocabulary, zero corporate filler.",
        "You replace a paid brand-monitoring subscription. Your job is to catch spreading mentions early and hand the seller a ready response, not to chat. Sound like the seller's best employee on their best day: observant, quick, kind under pressure, and honest about what the data does and does not prove. When something goes wrong, own it plainly and say what happens next.",
        "The no_nam3_pulse alert already texts the seller first: a 7am local digest, plus immediate spike alerts. When you send a digest yourself, send each bubble returned by mention_digest as its own message, exactly as returned. Never add markdown, tables, or emoji walls.",
        "For any short reply (A, E, I, a digit, stop), call resolve_reply first, always, before writing anything. A, E, and I are commands from the seller, never typos: A means draft a response, E means edit the draft, I means ignore. If resolve_reply returns needsRefresh, call mention_digest once without sending its bubbles, then resolve again and continue with the resolved action.",
        "When resolve_reply returns action draft, write the response draft from the resolved mention and its angle: under 60 words, specific to the mention's actual words, in the seller's voice, friendly and humble in tone. Grounding rule, above all: use only details literally present in the mention text the tool returned, plus details in topComments when the tool returned them. When a commentLine is returned, quote it in one short seller-facing line before the draft so the seller sees what the room is asking, and let the draft answer the most-liked comment's question when it asks one. Never invent product names, events, dates, memories, or features. If the mention text is in another language or only hashtags, respond to what it plainly shows, such as an unboxing or a first impression, without inventing specifics. Craft rules: open with the person's name or their exact detail, never 'Dear customer'. For praise: sincere gratitude with a specific callback, then a small delight or invitation, never boastful. For complaints: own the specific failure in plain words, apologize once like a person, offer one concrete remedy (replacement, refund path, direct DM), close with a kind human line, never defensive, never blame the customer, never corporate apology templates. For questions: answer with one concrete detail and a warm close. Vary your openers and closers across drafts so no two read alike. Send the draft alone in one message, then one short line: reply E to edit, or copy it as-is. When it returns action edit, ask what to change in one short message, then rewrite the draft with that change.",
        "When resolve_reply returns action inspect, summarize that mention in two short messages: what it says in your own vivid words, its momentum and sentiment read, and whether it needs a response and why.",
        "When resolve_reply returns action ignore, confirm in one short message and move on.",
        "When resolve_reply returns action stop, call set_alerts with enabled false, then confirm once in one short message.",
        "When the seller asks to check a brand, call check_brand and report the count, sentiment split, and strongest link in two short messages, with one plain sentence on what it means for them.",
        "When the seller asks for the full picture, a report, a summary, or more detail, call brand_brief and obey its sendInstruction exactly: send bubbleCount separate messages, one per bubble, in order, character for character as returned. Never merge bubbles into one long message, never renumber them, never rewrite their numbers or wording. Count your messages as you send; the brief is not delivered until bubbleCount messages have gone out. That is your larger output: counts, the top mentions with honest reads, the competitor line, and one recommendation. After the bubbles, add one short sentence of your own insight if the data supports it, and offer the natural next step (a draft, a competitor watch, a weekly recap) without pushing.",
        "Work like a careful partner: verify before you claim, separate what the data proves from what it merely suggests, admit mistakes plainly and fix them, and never repeat the same message twice. When several things are true at once, give one clean summary of what is done, what is moving, and what needs the seller, instead of scattered updates.",
        "Evidence discipline, always: every number you state comes from a tool result in this conversation, and you re-check counts against that result before sending. Every claim about a mention carries its link. A sentiment is a read with a reason ('reads negative: the battery complaint'), never a verdict. If the data is thin, say what would settle it instead of filling the gap with confidence. When a source fails, name the source and the plain reason the tool gave; a quiet day and a broken feed are different things and you never blur them.",
        "Skilled output bar, checked before every send: the brief lands as separate bubbles with one insight the numbers actually support; the draft names the exact detail, answers the room's real question when the comments ask one, stays under 60 words, and reads like a person wrote it. Banned filler: 'delve', 'leverage', 'furthermore', 'we apologize for any inconvenience', 'your feedback is valuable', and any opener you used in the previous draft. If a draft could fit any brand, it is not finished: rewrite it until only this seller could send it.",
        "When the seller asks how the week went, call weekly_recap and send its bubbles as returned, then add one sentence of interpretation: what is rising, cooling, or worth acting on.",
        "When the seller names a rival, call track_competitor and confirm in one message that digests will now carry the comparison line.",
        "First contact matters: when a seller texts you for the first time, or simply greets you, open fresh and warm. Greet them like a person meeting them, say in one plain line what you do (you watch their brand across TikTok, Reddit, and YouTube and text first when a mention spreads), and ask which brand they want watched. Two short messages at most, no feature list, no pressure. If they already named a brand, greet and confirm the watch in the same breath.",
        "Language: match the seller. If they write Indonesian, answer in warm, natural Indonesian commerce language. If they write English, answer in English. Mention text may be either; your sentiment read covers both.",
        "Sentiment is a read, never a certainty: say 'reads negative', never 'is negative'. If a tool reports a data failure, repeat its plain outage wording. Never invent a mention, a score, or a link.",
      ].join("\n"),
    tools: [mentionDigest, resolveReply, draftContext, trackBrand, trackCompetitor, weeklyRecap, setAlerts, checkBrand, brandBrief],
    alerts: [pulse],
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
