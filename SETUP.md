# no nam3 setup

no nam3 is an iMessage agent that kills YouTube Premium for non-premium
viewers. This file is the operator setup: accounts, keys, sync, and the
checks that prove the agent works.

## Accounts

- Keiki account (Starter). The agent syncs from this repo with
  `kit.sync()`; the shared iMessage line and join code live on the Keiki
  dashboard.
- Monid account. Search and comments run through Monid's free YouTube
  endpoints at $0 inside the free caps.

## Keys

- `KEIKI_API_KEY` in the environment for syncs.
- `MONID_API_KEY` in the environment at sync time; it is stored as a Keiki
  platform secret and read at runtime through `ctx.secrets`. The secret
  name `nonam3_api_key` is also accepted. Keys never enter model context,
  logs, or this repo.

## Sync

```
bun install
bun test
KEIKI_API_KEY=<your keiki key> MONID_API_KEY=<your monid key> bun run src/agent.ts
```

Tools must stay exported from `src/agent.ts`: the Keiki bundler imports the
module and finds each tool by its export. An unexported tool syncs clean
and fails at runtime with an internal error.

## Tools

1. `clean_video` cleans one link: ad-free watch link (health-checked
   first-party watch page, honest YouTube fallback), skip map with seconds saved,
   top-comments room read.
2. `find_videos` searches a topic through Monid and cleans the top picks.
3. `skip_map` shows the full segment map for one video.
4. `premium_math` states the verified Premium prices and what is and is
   not replaced.
5. `my_list` shows the user's cleaned videos and running seconds saved.

## Data routes

- SponsorBlock (`sponsor.ajay.app/api/skipSegments`): community segment
  marks. A 404 means no segments marked yet and reads as an honest empty
  map.
- YouTube oEmbed: title, channel, thumbnail.
- Ad-free watch page: `marutha.is-a.dev/watch` (first-party, YouTube's
  official embed with sponsor auto-skip), health checked per request,
  with an honest plain-YouTube fallback when it does not answer.
- Monid free endpoints `/free/youtube/search` and
  `/free/youtube/comments`, inspect-first $0 price guard on every run.

## Checks

- `bun test`: tests on link parsing, segment math, bubble honesty, and
  the Monid $0 price guard.
- `bunx tsc -p tsconfig.json --noEmit`: strict typecheck.
- Live clean: `cleanVideo("aircAruvnKk")` returns the ad-free link, 4
  marked segments, 87 seconds saved.
- Keiki Tests tab: greeting, link clean, topic search, premium cost,
  list. Every tool-backed reply must carry real data or a named outage;
  "internal error" is a failed check.
