import { afterEach, describe, expect, test } from "bun:test";
import { parseComments, parseYouTubeVideos, runFree } from "../src/monid.ts";

// The $0 price guard is the money-critical logic in this repo: Monid runs
// must never bill. These tests mock fetch and drive runFree directly.

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Handler = (path: string) => { status?: number; body: unknown };

function mockFetch(handler: Handler): string[] {
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input);
    const path = url.replace("https://api.monid.ai", "");
    calls.push(path);
    const { status = 200, body } = handler(path);
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return calls;
}

describe("runFree $0 price guard", () => {
  test("refuses when inspect price is above $0 and never runs", async () => {
    const calls = mockFetch((path) => {
      if (path === "/v1/inspect") return { body: { price: { amount: { value: 0.01 } } } };
      return { body: { status: "COMPLETED", output: {}, actualCost: 0.01 } };
    });
    await expect(runFree("/free/youtube/search", { query: "x" }, "key")).rejects.toThrow(
      "not 0",
    );
    expect(calls).toEqual(["/v1/inspect"]);
  });

  test("refuses when settled actualCost is above $0", async () => {
    mockFetch((path) => {
      if (path === "/v1/inspect") return { body: { price: { amount: { value: 0 } } } };
      return { body: { status: "COMPLETED", output: { videos: [] }, actualCost: 0.5 } };
    });
    await expect(runFree("/free/youtube/search", { query: "x" }, "key")).rejects.toThrow(
      "actualCost",
    );
  });

  test("pinned endpoint: inspect 403 falls back to settled-cost check and succeeds at $0", async () => {
    mockFetch((path) => {
      if (path === "/v1/inspect") return { status: 403, body: { error: "forbidden" } };
      return { body: { status: "COMPLETED", output: { videos: [] }, actualCost: 0 } };
    });
    const out = await runFree("/free/youtube/search", { query: "x" }, "key");
    expect(out).toEqual({ videos: [] });
  });

  test("pinned endpoint: inspect 403 with no readable settled cost refuses unguarded data", async () => {
    mockFetch((path) => {
      if (path === "/v1/inspect") return { status: 403, body: { error: "forbidden" } };
      return { body: { status: "COMPLETED", output: { videos: [] } } };
    });
    await expect(runFree("/free/youtube/search", { query: "x" }, "key")).rejects.toThrow(
      "refusing unguarded data",
    );
  });

  test("non-pinned endpoint: inspect failure refuses before running", async () => {
    const calls = mockFetch((path) => {
      if (path === "/v1/inspect") return { status: 403, body: { error: "forbidden" } };
      return { body: { status: "COMPLETED", output: {}, actualCost: 0 } };
    });
    await expect(runFree("/paid/endpoint", {}, "key")).rejects.toThrow("HTTP 403");
    expect(calls).toEqual(["/v1/inspect"]);
  });

  test("missing key refuses", async () => {
    await expect(runFree("/free/youtube/search", {}, "")).rejects.toThrow("MONID_API_KEY");
  });
});

describe("parsers", () => {
  test("parseYouTubeVideos keeps urls, drops url-less, clamps negatives", () => {
    const out = parseYouTubeVideos(
      {
        videos: [
          { url: "https://youtube.com/watch?v=a", title: "t", views: -5, likes: 3 },
          { title: "no url" },
        ],
      },
      "kw",
    );
    expect(out.length).toBe(1);
    expect(out[0]?.views).toBe(0);
    expect(out[0]?.source).toBe("youtube");
  });

  test("parseComments sorts by likes and drops empty text", () => {
    const out = parseComments({
      comments: [
        { author: "a", text: "low", likes: 1 },
        { author: "b", text: "  ", likes: 99 },
        { author: "c", text: "high", likes: 10 },
      ],
    });
    expect(out.map((c) => c.text)).toEqual(["high", "low"]);
  });
});
import { parseTranscript } from "../src/monid.ts";
describe("parseTranscript", () => {
  test("startMs shape", () => {
    const t = parseTranscript({language:"en",segments:[{startMs:65000,durationMs:2000,text:"hello world"},{startMs:0,text:"intro here"}]});
    expect(t.segments[0]?.startSec).toBe(0); expect(t.segments[1]?.startSec).toBe(65);
  });
  test("junk safe", () => { expect(parseTranscript(null).segments).toEqual([]); });
});
