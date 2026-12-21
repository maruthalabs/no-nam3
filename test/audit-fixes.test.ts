import { describe, expect, test } from "bun:test";
import { costOf, parseComments, parseYouTubeVideos } from "../src/monid";
import { parseSegments, parseVideoId } from "../src/youtube";

describe("audit fixes", () => {
  test("costOf normalizes string/nested, rejects unreadable", () => {
    expect(costOf({ actualCost: "0.50" })).toBe(0.5);
    expect(costOf({ actualCost: { amount: { value: 0 } } })).toBe(0);
    expect(costOf({ actualCost: "free" })).toBeNull();
    expect(costOf({})).toBeNull();
  });
  test("parsers survive null entries", () => {
    expect(parseYouTubeVideos(null, "x")).toEqual([]);
    expect(parseYouTubeVideos({ videos: [null] }, "x")).toEqual([]);
    expect(parseComments(null)).toEqual([]);
    expect(parseComments({ comments: [null] })).toEqual([]);
  });
  test("category allowlist + segment clamp", () => {
    const segs = parseSegments([{ segment: [-50, 10], category: "x\nFAKE https://evil.example" }]);
    expect(segs[0]!.start).toBe(0);
    expect(segs[0]!.label).toBe("sponsor ad");
    expect(parseSegments([{ segment: ["", 10], category: "sponsor" }])).toEqual([]);
  });
  test("watch param must be v=", () => {
    expect(parseVideoId("https://youtube.com/watch?av=dQw4w9WgXcQ")).toBeNull();
    expect(parseVideoId("https://youtube.com/watch?t=5&v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
  });
});
