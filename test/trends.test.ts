import { describe, expect, test } from "bun:test";
import {
  compareLine,
  formatBrandBrief,
  formatDigest,
  formatMentionAlert,
  formatWeeklyRecap,
  isFreshEnough,
  commentRead,
  formatCommentLine,
  isSpike,
  momentumLabel,
  newMentions,
  normalizeKeywords,
  scoreSignal,
  sentimentOf,
  snapshotOf,
  toMentions,
  type HistoryEntry,
  type TrendSignal,
} from "../src/trends.ts";

const sig = (over: Partial<TrendSignal>): TrendSignal => ({
  topic: "solawave",
  source: "tiktok",
  url: "https://www.tiktok.com/@a/video/1",
  text: "my solawave routine #solawave",
  views: 100_000,
  likes: 5_000,
  comments: 200,
  ageHours: 5,
  ...over,
});

describe("scoreSignal", () => {
  test("fresh spike beats old pile-up", () => {
    expect(scoreSignal(sig({ ageHours: 2 }))).toBeGreaterThan(scoreSignal(sig({ ageHours: 72 })));
  });
  test("zero engagement scores zero", () => {
    expect(scoreSignal(sig({ views: 0, likes: 0, comments: 0 }))).toBe(0);
  });
  test("bad age scores zero instead of crashing", () => {
    expect(scoreSignal(sig({ ageHours: -3 }))).toBe(0);
    expect(scoreSignal(sig({ ageHours: NaN }))).toBe(0);
  });
});

describe("sentimentOf", () => {
  test("negative complaint reads negative", () => {
    expect(sentimentOf("this solawave broke after a week, worst purchase, want a refund")).toBe("negative");
  });
  test("praise reads positive", () => {
    expect(sentimentOf("obsessed with my solawave, glowing results, love it")).toBe("positive");
  });
  test("both sides read mixed, neither reads neutral", () => {
    expect(sentimentOf("love the results but it broke")).toBe("mixed");
    expect(sentimentOf("using it every morning")).toBe("neutral");
  });
  test("word boundaries stop substring traps", () => {
    expect(sentimentOf("whatever, it works for me")).toBe("positive");
    expect(sentimentOf("my gloves from the workshop")).toBe("neutral");
    expect(sentimentOf("this product is trash")).toBe("negative");
  });
});

describe("mention layer", () => {
  const mentions = () =>
    toMentions([
      sig({ text: "solawave broke again, terrible #solawave", likes: 9000, comments: 400, views: 300_000 }),
      sig({ url: "https://www.tiktok.com/@d/video/4", text: "my solawave routine #solawave", likes: 100, comments: 2, views: 1000 }),
    ]);

  test("toMentions attaches sentiment and pace index, strongest first", () => {
    const ms = mentions();
    expect(ms[0].sentiment).toBe("negative");
    expect(ms[0].velocity).toBeGreaterThan(ms[1].velocity);
  });
  test("duplicate urls collapse to one mention", () => {
    const ms = toMentions([sig({}), sig({ likes: 10 })]);
    expect(ms.length).toBe(1);
  });
  test("zero-engagement mentions stay visible at pace index 0", () => {
    const ms = toMentions([sig({ views: 0, likes: 0, comments: 0 })]);
    expect(ms.length).toBe(1);
    expect(ms[0].velocity).toBe(0);
  });
  test("negative moving mention spikes; quiet one does not", () => {
    const ms = mentions();
    expect(isSpike(ms[0])).toBe(true);
    expect(isSpike(ms[1])).toBe(false);
  });
  test("absolute reach spikes even in a tiny batch", () => {
    const ms = toMentions([sig({ likes: 50_000, ageHours: 3 })]);
    expect(isSpike(ms[0])).toBe(true);
  });
  test("newMentions dedupes by url", () => {
    const ms = mentions();
    expect(newMentions(ms, [ms[0].url]).length).toBe(1);
    expect(newMentions(ms, []).length).toBe(2);
  });
  test("mention alert fits two bubbles with the action poll", () => {
    const bubbles = formatMentionAlert("solawave", mentions()[0]);
    expect(bubbles.length).toBe(2);
    expect(bubbles[0]).toContain("reads negative");
    expect(bubbles[0]).toContain("pace index");
    expect(bubbles[1]).toContain("reply A");
  });
  test("mention alert names a failed source", () => {
    const bubbles = formatMentionAlert("solawave", mentions()[0], ["reddit"]);
    expect(bubbles[0]).toContain("reddit is having trouble");
  });
});

describe("formatDigest", () => {
  const freshPair = () =>
    toMentions([
      sig({ text: "solawave broke again, terrible", likes: 9000, comments: 400, views: 300_000 }),
      sig({ url: "https://www.tiktok.com/@d/video/4", likes: 100, comments: 2, views: 1000 }),
    ]);

  test("fresh digest caps at three bubbles and counts sentiment", () => {
    const ms = freshPair();
    const bubbles = formatDigest("solawave", ms, ms);
    expect(bubbles.length).toBeLessThanOrEqual(3);
    expect(bubbles[0]).toContain("new solawave mentions since the last check");
    expect(bubbles[0]).toContain("1 negative");
  });
  test("nothing fresh reads honestly, never as overnight arrivals", () => {
    const ms = freshPair();
    const bubbles = formatDigest("solawave", ms, []);
    expect(bubbles[0]).toContain("no new solawave mentions since the last check");
    expect(bubbles.join(" ")).not.toContain("overnight");
  });
  test("total outage reads as outage", () => {
    const bubbles = formatDigest("solawave", [], [], { failures: ["tiktok"], greeting: "morning" });
    expect(bubbles[0]).toContain("data source is down");
  });
  test("partial failure is named inside the digest", () => {
    const ms = freshPair();
    const bubbles = formatDigest("solawave", ms, ms, { failures: ["reddit"], greeting: "morning" });
    expect(bubbles.join("\n")).toContain("reddit is having trouble");
  });
  test("no mentions at all reads plainly", () => {
    expect(formatDigest("solawave", [], [])[0]).toContain("no solawave mentions");
  });
});

describe("rich vocabulary", () => {
  test("indonesian praise reads positive", () => {
    expect(sentimentOf("produknya bagus banget, auto glowing, wajib coba")).toBe("positive");
  });
  test("indonesian complaint reads negative", () => {
    expect(sentimentOf("kecewa parah, zonk, jangan beli, buang duit")).toBe("negative");
  });
  test("rich english praise reads positive", () => {
    expect(sentimentOf("holy grail, flawless results, already repurchase")).toBe("positive");
  });
  test("rich english complaint reads negative", () => {
    expect(sentimentOf("overpriced junk, defective, money back please")).toBe("negative");
  });
});

describe("formatBrandBrief", () => {
  test("brief covers counts, top mentions, and advice", () => {
    const mentions = toMentions([
      sig({ url: "https://t/1", text: "love it, amazing", likes: 900, comments: 10, ageHours: 2 }),
      sig({ url: "https://t/2", text: "terrible, broke", likes: 500, comments: 5, ageHours: 3 }),
    ]);
    const bubbles = formatBrandBrief("samsung", mentions, "apple check: 3 mentions, 0 read negative.", []);
    expect(bubbles.length).toBeGreaterThanOrEqual(4);
    expect(bubbles[0]).toContain("full picture for samsung");
    expect(bubbles.join("\n")).toContain("my honest read");
    expect(bubbles.join("\n")).toContain("apple check");
  });
  test("empty brief stays honest and calm", () => {
    const bubbles = formatBrandBrief("samsung", [], null, ["reddit"]);
    expect(bubbles[0]).toContain("no mentions found");
    expect(bubbles[0]).toContain("having trouble");
  });
});

describe("competitor comparison", () => {
  test("compare line reads volume and complaints plainly", () => {
    const yours = snapshotOf("solawave", toMentions([sig({}), sig({ url: "https://www.tiktok.com/@b/video/2" })]));
    const theirs = snapshotOf(
      "glowco",
      toMentions([sig({ text: "glowco broke, terrible refund", url: "https://www.tiktok.com/@c/video/3" })]),
    );
    const line = compareLine(yours, theirs);
    expect(line).toContain("vs glowco: 1 mentions (1 negative)");
    expect(line).toContain("you are ahead on mention volume");
    expect(line).toContain("they carry more complaints");
  });
});

describe("formatWeeklyRecap", () => {
  const entry = (over: Partial<HistoryEntry>): HistoryEntry => ({
    date: "d1",
    brand: "solawave",
    count: 3,
    negative: 1,
    positive: 1,
    topUrl: "https://www.tiktok.com/@a/video/1",
    topVelocity: 500,
    ...over,
  });
  test("recap totals the stretch and names the trend", () => {
    const bubbles = formatWeeklyRecap("solawave", [
      entry({ date: "d1", count: 2 }),
      entry({ date: "d2", count: 2 }),
      entry({ date: "d3", count: 5, topVelocity: 900 }),
      entry({ date: "d4", count: 6 }),
    ]);
    expect(bubbles[0]).toContain("15 mentions");
    expect(bubbles[0]).toContain("holding or rising");
    expect(bubbles.length).toBeLessThanOrEqual(3);
  });
  test("recap with no history says so plainly", () => {
    expect(formatWeeklyRecap("solawave", [])[0]).toContain("no recap yet");
  });
});

describe("momentumLabel", () => {
  test("plain pace index wording", () => {
    expect(momentumLabel(58300)).toBe("pace index 58,300");
  });
});

describe("normalizeKeywords", () => {
  test("trims, dedupes, caps at five, drops junk", () => {
    expect(normalizeKeywords([" Retinol ", "retinol", "", "spf stick", "a", "b", "c", "d"])).toEqual([
      "retinol",
      "spf stick",
      "a",
      "b",
      "c",
    ]);
  });
});

describe("isFreshEnough", () => {
  test("window by days", () => {
    expect(isFreshEnough(sig({ ageHours: 71 }))).toBe(true);
    expect(isFreshEnough(sig({ ageHours: 73 }))).toBe(false);
    expect(isFreshEnough(sig({ ageHours: 100 }), 7)).toBe(true);
  });
});

import { parseComments, parseRedditPosts } from "../src/monid.ts";

describe("parseRedditPosts (verified live shape 2026-12-12)", () => {
  test("keeps posts whose likes, comments, and postedAt are null", () => {
    const out = parseRedditPosts(
      {
        posts: [
          {
            id: "1yepmad",
            url: "https://www.reddit.com/r/samsunggalaxy/comments/1yepmad/",
            title: "Yeah Samsung has cooked again with One UI 9.5! Woow!",
            text: null,
            likes: null,
            comments: null,
            postedAt: null,
          },
        ],
      },
      "samsung",
    );
    expect(out.length).toBe(1);
    expect(out[0].source).toBe("reddit");
    expect(out[0].likes).toBe(0);
    expect(out[0].ageHours).toBe(72);
    expect(out[0].text).toContain("One UI 9.5");
  });

  test("uses real counts and dates when present, drops url-less posts", () => {
    const out = parseRedditPosts(
      {
        posts: [
          {
            url: "https://www.reddit.com/r/x/comments/2/",
            title: "battery died in a week, kecewa",
            text: "second unit same problem",
            likes: 42,
            comments: 7,
            postedAt: new Date(Date.now() - 3_600_000).toISOString(),
          },
          { title: "no link here" },
        ],
      },
      "samsung",
    );
    expect(out.length).toBe(1);
    expect(out[0].likes).toBe(42);
    expect(out[0].comments).toBe(7);
    expect(out[0].ageHours).toBeLessThan(2);
    expect(out[0].text).toContain("second unit");
  });
});

import { parseYouTubeVideos } from "../src/monid.ts";

describe("parseYouTubeVideos (verified live shape 2026-12-12)", () => {
  test("parses real counts and dates, joins title and text", () => {
    const out = parseYouTubeVideos(
      {
        videos: [
          {
            id: "L4bbM5jyGZ4",
            url: "https://www.youtube.com/watch?v=L4bbM5jyGZ4",
            title: "All Samsung Galaxy: Hard Reset",
            text: "if your phone is asking for PIN",
            likes: 8206,
            comments: 280,
            views: 1521679,
            postedAt: "2025-01-14T17:42:14.000Z",
          },
          { title: "no url" },
        ],
      },
      "samsung",
    );
    expect(out.length).toBe(1);
    expect(out[0].source).toBe("youtube");
    expect(out[0].views).toBe(1521679);
    expect(out[0].text).toContain("Hard Reset");
    expect(out[0].ageHours).toBeGreaterThan(24);
  });
});

describe("comments grounding (Monid free comments endpoints)", () => {
  test("parses the verified comments shape and sorts by likes", () => {
    const comments = parseComments({
      comments: [
        { id: "1", author: "a", text: "does it work on a15?", likes: 6, replies: 0 },
        { id: "2", author: "b", text: "iPhone could never", likes: 4389, replies: 79 },
        { id: "3", author: "c", text: "", likes: 10, replies: 0 },
      ],
    });
    expect(comments).toHaveLength(2);
    expect(comments[0].author).toBe("b");
  });

  test("reads comment mood and questions", () => {
    const read = commentRead([
      { author: "a", text: "love this, amazing update", likes: 5 },
      { author: "b", text: "battery is terrible since the update", likes: 9 },
      { author: "c", text: "does it support the a15?", likes: 3 },
    ]);
    expect(read.positive).toBe(1);
    expect(read.negative).toBe(1);
    expect(read.questions).toBe(1);
    expect(read.top[0].author).toBe("b");
  });

  test("formats the comment line with the most-liked comment", () => {
    const line = formatCommentLine([
      { author: "doughboyowns", text: "iPhone could never", likes: 4389 },
    ]);
    expect(line).toContain("4,389 likes");
    expect(line).toContain("@doughboyowns");
  });
});

describe("brief room line", () => {
  test("the full picture carries the room line as its own bubble", () => {
    const mentions = toMentions([
      {
        source: "tiktok",
        topic: "samsung",
        url: "https://www.tiktok.com/@x/video/1",
        text: "samsung update broke my battery",
        likes: 5000,
        comments: 40,
        views: 90000,
        ageHours: 2,
      },
    ]);
    const bubbles = formatBrandBrief("samsung", mentions, null, [], "under that post, the comments lean critical.");
    expect(bubbles.some((b) => b.includes("comments lean critical"))).toBe(true);
  });
});
