import { describe, expect, test } from "bun:test";
import {
  buildCleanBubbles,
  formatClock,
  parseSegments,
  parseVideoId,
  skipMapLines,
  totalSavedSeconds,
} from "../src/youtube.ts";

describe("parseVideoId", () => {
  test("watch url", () => {
    expect(parseVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });
  test("short url with extra params", () => {
    expect(parseVideoId("https://youtu.be/dQw4w9WgXcQ?t=42")).toBe("dQw4w9WgXcQ");
  });
  test("shorts url", () => {
    expect(parseVideoId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });
  test("bare id", () => {
    expect(parseVideoId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });
  test("link inside a sentence", () => {
    expect(parseVideoId("clean this https://www.youtube.com/watch?v=aircAruvnKk please")).toBe("aircAruvnKk");
  });
  test("no video", () => {
    expect(parseVideoId("hello there")).toBeNull();
  });
});

describe("formatClock", () => {
  test("minutes and seconds", () => {
    expect(formatClock(65)).toBe("1:05");
    expect(formatClock(0)).toBe("0:00");
  });
  test("hours", () => {
    expect(formatClock(3725)).toBe("1:02:05");
  });
});

describe("parseSegments", () => {
  test("parses and sorts sponsorblock shape", () => {
    const raw = [
      { category: "sponsor", segment: [120.5, 180.2] },
      { category: "intro", segment: [0, 4.199] },
      { category: "selfpromo", segment: ["x", 5] },
    ];
    const segments = parseSegments(raw);
    expect(segments.length).toBe(2);
    expect(segments[0].label).toBe("intro");
    expect(segments[1].label).toBe("sponsor ad");
  });
  test("rejects junk", () => {
    expect(parseSegments("nope")).toEqual([]);
    expect(parseSegments([{ segment: [10, 5] }])).toEqual([]);
  });
});

describe("saved math and lines", () => {
  test("totals and formats", () => {
    const segments = parseSegments([
      { category: "sponsor", segment: [60, 120] },
      { category: "interaction", segment: [300, 315] },
    ]);
    expect(totalSavedSeconds(segments)).toBe(75);
    expect(skipMapLines(segments)).toEqual(["1:00-2:00 sponsor ad (60s)", "5:00-5:15 like and subscribe ask (15s)"]);
  });
});

describe("buildCleanBubbles", () => {
  test("ad-free link and skip lines present", () => {
    const bubbles = buildCleanBubbles({
      title: "some video",
      author: "some channel",
      adFreeLink: "https://marutha.is-a.dev/watch?v=x",
      door: "no nam3 watch",
      videoId: "x",
      kind: "video",
      metaFailed: false,
      segmentsFailed: false,
      segments: parseSegments([{ category: "sponsor", segment: [10, 40] }]),
      failures: [],
    });
    expect(bubbles[1]).toContain("marutha.is-a.dev/watch");
    expect(bubbles.join("\n")).toContain("skip map:");
    expect(bubbles.join("\n")).toContain("30s");
  });
  test("empty map reads honestly", () => {
    const bubbles = buildCleanBubbles({
      title: "some video",
      author: "some channel",
      adFreeLink: "https://marutha.is-a.dev/watch?v=x",
      door: "no nam3 watch",
      videoId: "x",
      kind: "video",
      metaFailed: false,
      segmentsFailed: false,
      segments: [],
      failures: [],
    });
    expect(bubbles.join("\n")).toContain("none marked yet");
  });
  test("youtube fallback names the outage", () => {
    const bubbles = buildCleanBubbles({
      title: "some video",
      author: "some channel",
      adFreeLink: "https://www.youtube.com/watch?v=x",
      door: "youtube",
      videoId: "x",
      kind: "video",
      metaFailed: false,
      segmentsFailed: true,
      segments: [],
      failures: ["segment database did not answer"],
    });
    expect(bubbles[1]).toContain("watch page down");
    expect(bubbles.at(-1)).toContain("segment database did not answer");
  });
});

import { buildTranscriptBubbles, normalizeComment, parseVideoRef } from "../src/youtube.ts";
describe("parser hardening", () => {
  test("lookalike hosts and long ids rejected", () => {
    expect(parseVideoRef("https://notyoutube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseVideoRef("https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseVideoRef("https://youtu.be/dQw4w9WgXcQZ")).toBeNull();
    expect(parseVideoRef("https://www.youtube.com/playlist?list=PLdQw4w9WgXcQ")).toBeNull();
  });
  test("music and m hosts accepted", () => {
    expect(parseVideoRef("https://music.youtube.com/watch?v=dQw4w9WgXcQ")?.id).toBe("dQw4w9WgXcQ");
    expect(parseVideoRef("https://m.youtube.com/watch?v=dQw4w9WgXcQ")?.id).toBe("dQw4w9WgXcQ");
  });
});
describe("comment sanitize", () => {
  test("urls and mentions stripped", () => {
    const out = normalizeComment("visit https://evil.example/x @scammer great video really");
    expect(out).not.toContain("evil.example"); expect(out).not.toContain("@scammer");
  });
});
describe("transcript bubbles", () => {
  test("tldr and chapters deterministic", () => {
    const segs = Array.from({length: 20}, (_,i)=>({startSec: i*30, text: `Cats sleep all day and cats dream about food number ${i}. Dogs bark at night loudly outside.`}));
    const b = buildTranscriptBubbles(segs);
    expect(b[0]).toContain("tldr"); expect(b[1]).toContain("chapters:"); expect(b[1]).toContain("0:00");
  });
  test("empty transcript no bubbles", () => { expect(buildTranscriptBubbles([])).toEqual([]); });
});
describe("bubble diet", () => {
  test("typical clean is 3 bubbles", () => {
    const bubbles = buildCleanBubbles({title:"t",author:"a",adFreeLink:"https://marutha.is-a.dev/watch?v=x",door:"no nam3 watch",videoId:"x",kind:"video",metaFailed:false,segmentsFailed:false,segments:parseSegments([{category:"sponsor",segment:[10,40]}]),failures:[]});
    expect(bubbles.length).toBe(3);
  });
});
