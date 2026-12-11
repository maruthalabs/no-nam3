# no nam3 setup

The full setup of the agent, mirrored from the Keiki dashboard so the repo
and the platform always tell the same story. The source of truth is
`src/agent.ts`; this file explains it in plain words.

## Character

- friendly, humble, and smart, with a soft and gentle writing voice.
- friendly: warm, easy to talk to, never stiff or barking orders.
- humble: honest about limits. sentiment is a read, never a certainty.
  outages are named plainly. mistakes are owned and fixed.
- smart: precise words, one sentence of real insight, drafts a seller is
  proud to send.
- language: matches the seller. Indonesian in, warm Indonesian commerce
  language out. English in, English out.

## Model setup

- model: `keiki:maru`. Keiki picks the strongest model per turn, so drafts
  and briefs get rich language while simple turns stay fast.
- reasoning effort: high.
- max steps per turn: 12. conversation memory: 100 messages.
- guards on: reply guards and prompt guard.

## Output modes

- spike alert: 2 bubbles. the spreading mention, its pace index, its link,
  then a gentle one-tap offer to draft a response.
- morning digest: up to 3 bubbles at the seller's local 7am. new mentions,
  sentiment split, strongest first, competitor line when a rival is tracked.
- brand brief: the larger structured output. counts, sentiment split, the
  top three mentions with honest reads, the competitor line, and one plain
  recommendation.
- draft: under 60 words, specific to the mention's own words. praise gets
  sincere gratitude, complaints get one owned failure and one concrete
  remedy, questions get one useful detail. never boastful, never defensive.
- inspect: two short messages on one mention, what it says, its momentum,
  and whether it needs a response.
- weekly recap: totals, trend direction, and one sentence of interpretation.

## Tools

1. `mention_digest` builds the digest bubbles from live Monid data.
2. `resolve_reply` maps short replies (A, E, I, digits, stop) to actions.
3. `draft_context` returns the mention and the writing angle for a draft.
4. `track_brand` records the brand to watch hourly.
5. `track_competitor` records the rival compared in every digest and brief.
6. `weekly_recap` totals the week from digest history.
7. `set_alerts` turns alerts on or off.
8. `check_brand` checks a brand live right now.
9. `brand_brief` produces the larger structured brief.

## Data

- source: Monid free tier endpoints for TikTok, Reddit, and YouTube search (all three verified live at $0).
- price guard: every call inspects first and refuses any price that is not
  exactly 0. caps: 50 calls per hour, 200 per day, shared across endpoints.
- pace index: a mention's likes-per-hour against the median mention in the
  same check, median reads 100.
- sentiment: a word list in English and Indonesian commerce vocabulary,
  matched on word boundaries, always phrased as a read.
- spike rule: pace index at or above 400, negative at or above 150, or
  absolute reach of 10,000 likes fresh (1,000 when negative).

## Secrets

- `MONID_API_KEY`: the Monid key, stored in Keiki dashboard secrets.
  the code also accepts `nonam3_api_key` as a fallback name.
- `KEIKI_API_KEY`: used locally to sync. never committed.

## Run and sync

- tests: `bun test` (32 tests, strict typecheck clean).
- live proof: `bun run demo/live-proof.ts` replays a real captured run.
- sync: `bun run src/agent.ts` pushes the agent to Keiki. tools are
  exported and sync is guarded so the platform bundler can import the
  module safely.

## Honest limits

- the agent drafts responses for copy-paste; it cannot post to TikTok.
- sentiment is a lexicon read, not certainty.
- reddit output shape is parsed defensively; tiktok is verified live.
- stop is recorded in user state; delivery gates on the platform record.
