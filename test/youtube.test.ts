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
    expect(bubbles.join("\n")).toContain("30s of marked time");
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
    expect(bubbles[1]).toContain("my watch page did not answer");
    expect(bubbles.at(-1)).toContain("segment database did not answer");
  });
});
