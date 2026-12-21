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

import { parseAllVideoRefs } from "../src/youtube";

describe("parseAllVideoRefs", () => {
  test("multiple links in order, deduped, kinds kept", () => {
    const refs = parseAllVideoRefs(
      "watch https://youtu.be/dQw4w9WgXcQ then https://www.youtube.com/shorts/abc123XYZ-_ and again https://youtube.com/watch?v=dQw4w9WgXcQ",
    );
    expect(refs).toEqual([
      { id: "dQw4w9WgXcQ", kind: "video" },
      { id: "abc123XYZ-_", kind: "short" },
    ]);
  });
  test("caps at 5, ignores lookalikes, bare id works", () => {
    const many = Array.from({ length: 7 }, (_, i) => `https://youtu.be/video${i}AAAAA`).join(" ");
    expect(parseAllVideoRefs(many)).toHaveLength(5);
    expect(parseAllVideoRefs("https://notyoutube.com/watch?v=dQw4w9WgXcQ")).toEqual([]);
    expect(parseAllVideoRefs("dQw4w9WgXcQ")).toEqual([{ id: "dQw4w9WgXcQ", kind: "video" }]);
    expect(parseAllVideoRefs("no links here")).toEqual([]);
  });
});
