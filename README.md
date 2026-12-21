# no nam3

iMessage agent: YouTube link in, ad-free watch link and sponsor skip map out.

## What it does

- Cleans one or more YouTube links per message (up to 3): watch link, marked sponsor segments, seconds saved.
- Topic search via Monid's free YouTube endpoints, top picks cleaned the same way.
- Skip map, transcript TLDR + chapters, saved list, Premium price math.
- Every Monid call is price-guarded: inspect must read $0, settled cost must read $0, or the data is refused.
- Segment data: SponsorBlock community database. Playback: first-party watch page running YouTube's official embed.

## Quick start

```sh
bun install
bun test
bun run typecheck
```

Sync to Keiki (needs the keys below):

```sh
KEIKI_API_KEY=... MONID_API_KEY=... bun run sync
```

## Config

| Key | Where | Purpose |
|---|---|---|
| `KEIKI_API_KEY` | sync environment | Keiki agent sync (`kit.sync()`) |
| `MONID_API_KEY` | sync environment, stored as Keiki secret | Monid search/comments/transcript at runtime |

No keys in source. `.env.example` lists the names only.

## Layout

- `src/agent.ts` — Keiki agent + tools (`clean_video`, `find_videos`, `skip_map`, `transcript_tldr`, `premium_math`, `my_list`)
- `src/youtube.ts` — link parsing, SponsorBlock segments, watch-page health check, reply bubbles
- `src/monid.ts` — Monid client with the $0 price guard
- `test/` — bun tests; `evals/` — reply-quality cases

## Honesty rules

- Empty skip map reads "none marked yet", never "no sponsors".
- Fallbacks are named in the reply (watch page down, search route down, segments unavailable).
- Numbers in replies come from tool results only; Premium prices carry their check date.
