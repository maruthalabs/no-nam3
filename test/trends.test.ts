import { describe, expect, test } from "bun:test";
import {
  formatDigest,
  formatMentionAlert,
  isFreshEnough,
  isSpike,
  momentumLabel,
  newMentions,
  normalizeKeywords,
  scoreSignal,
  sentimentOf,
  toMentions,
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
    expect(sentimentOf("taking out the trash, whatever works")).toBe("positive");
    expect(sentimentOf("my gloves from the workshop")).toBe("neutral");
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
    expect(bubbles[0]).toContain("reddit is down");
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
    expect(bubbles.join("\n")).toContain("reddit is down");
  });
  test("no mentions at all reads plainly", () => {
    expect(formatDigest("solawave", [], [])[0]).toContain("no solawave mentions");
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
