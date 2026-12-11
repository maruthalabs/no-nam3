# no nam3

An iMessage agent that kills the brand-monitoring subscription.

![no nam3 proof of work: the iMessage thread, use case, flow, and test evidence](docs/no-nam3-proof.png)

![no nam3 proof of work, second half: the kill comparison and the proof panel](docs/no-nam3-proof-2.png)

## The use case

A small brand or marketplace seller cannot watch TikTok, Reddit, and YouTube all day. The dashboard they pay for checks in every 12 hours. A complaint or a viral praise post is noticed long after the moment to respond has passed.

no nam3 watches for them. It checks every hour, texts first when a mention starts spreading, and turns one tap into a ready response draft. The owner never opens a dashboard. Everything happens in iMessage, where they already are.

Brand24's entry plan costs $249 a month for 3 keywords and 2,000 mentions. It updates only every 12 hours. TikTok stays out until the $349 Team plan. A small brand can be getting ratioed for half a day before its paid dashboard notices.

no nam3 texts first instead. It checks TikTok, Reddit, and YouTube every hour through Monid. The moment a mention of your brand starts spreading, you get a text with the post, its pace, and a sentiment read. Reply `A` and it drafts your response from the post's actual words.

Every morning at 7am local time it sends the overnight digest. The digest counts the mentions, splits them by sentiment, and puts the strongest ones first. Name a competitor once and every digest carries one plain comparison line: their mention volume and complaint balance against yours. Ask how the week went and it recaps the stretch: totals, sentiment balance, whether volume is rising or cooling, and the strongest mention.

## The kill math

- Brand24 Individual: $249/mo on monthly billing ($199/mo billed annually), 3 keywords, 2,000 mentions/mo, updates every 12 hours, TikTok only from Team at $349/mo. Prices from Brand24 pricing summaries checked against brand24.com/pricing.
- no nam3 data: Monid free social endpoints at $0 per call inside the free caps (50/hour, 200/day shared). The data layer inspects every endpoint before running and refuses any run priced above $0 (with a settled-cost check as the fallback guard), so the agent can never bill silently. The hourly pulse checks the brand across three sources, plus the competitor when one is set: at most 6 search runs an hour, 144 a day, inside the free tier. Comment reads run only when a draft or brief asks for them.
- Speed: Brand24's entry tier refreshes every 12 hours. no nam3 checks hourly and texts on the spike, not on a dashboard visit.

## Value above Brand24, line by line

| | Brand24 Individual | Brand24 Team | Brand24 Pro | no nam3 |
|---|---|---|---|---|
| Price | $249/mo ($199 annual) | $349/mo ($299 annual) | $499/mo ($399 annual) | $0 data cost |
| Update speed | every 12 hours | every 12 hours | real-time | hourly checks, texts first on a spike |
| TikTok | not included | included | included | included |
| Reddit + YouTube | included | included | included | included |
| Where it reaches you | web dashboard, reports | web dashboard, reports | web dashboard, reports | iMessage, the app already open |
| Response draft | none; you write it | none; you write it | AI assistant in dashboard | one tap (reply A), grounded in the post and its top comments |
| Reads the comments | engagement counts | engagement counts | engagement counts | top comments quoted; the draft answers the room's real question |
| Competitor line | presence score in reports | presence score in reports | presence score in reports | one plain comparison line in every digest |

Prices and plan gates read on brand24.com/pricing (checked 2026-12-11 and again 2026-12-12). Brand24 covers more sources overall (news, blogs, X, podcasts) and deeper analytics; no nam3 wins where a small seller lives: speed to the phone, TikTok without the $349 tier, and a draft ready to send instead of a dashboard to visit.

## How it works

- Keiki runs the iMessage line, the agent loop, and the team inbox. `src/agent.ts` defines the agent with the `@onkeiki/agents` SDK (0.2.0) and syncs it with `kit.sync()`.
- Proactive sends are a Keiki scheduled alert (`no_nam3_pulse`). It runs hourly: at the seller's local 7am it sends the digest, and on other hours it texts immediately when a new mention spikes (4x the median pace, or negative and moving). Seen mentions are deduplicated per subscriber so nothing alerts twice. Every proactive burst stays inside Keiki's limit of 3 sends since the recipient's last reply.
- Tools: `mention_digest` (strongest mentions, stored as a snapshot), `resolve_reply` (maps `A`, `I`, digits, `check x`, and `stop` to the exact mentions the seller saw), `draft_context` (the strongest mention plus a response angle), `track_brand`, `track_competitor` (the rival compared in every digest), `weekly_recap` (the week's totals and trend), `set_alerts`, and `check_brand`.
- Monid supplies all data through six pinned free endpoints (`src/monid.ts`), each verified at $0 by live inspect: TikTok, Reddit, and YouTube search, plus the comments endpoint for each. Search feeds the hourly watch; comments feed the draft, so a response answers what the room under the post is actually asking. The price guard inspects before every run and refuses any price above $0; where a network refuses the inspect call itself, only the pinned endpoints may run, and the settled cost must read $0 or the data is refused. A source that fails is named in the digest with its reason; it never reads as a quiet night.
- `src/trends.ts` holds the pure logic: source-normalized momentum (each source's median mention counts as 100, so TikTok view counts cannot drown Reddit), a plain sentiment lexicon that always reports a read rather than a certainty, spike detection, mention deduplication, and reply parsing. It is unit-tested so replies stay clean over a real gateway: no markdown, no tables, no invented numbers.

## Skills exported into the agent

no nam3 runs on the same working methods its builder uses, written into its instructions and checked live before anything ships:

- Evidence discipline: every number comes from a tool result in the same conversation and is re-checked before sending; every mention claim carries its link; sentiment is a read with a reason, never a verdict.
- Verification before reporting: bubble counts are counted as they send, and a brief is not delivered until every bubble is out.
- Skilled drafting craft: the exact detail first, one concrete remedy, a human close, varied openers, and a banned-filler list. A draft that could fit any brand is rewritten until only this seller could send it.
- Outage honesty: a failed source is named with its reason. A quiet day and a broken feed are different things.

## Proof of work

- 39 of 39 unit tests pass on the ranking, sentiment, spike, dedupe, competitor comparison, weekly recap, and formatting logic, including negative cases: substring sentiment traps, duplicate URLs, zero-engagement mentions, outage wording, and the digest freshness rule.
- The strict TypeScript typecheck is clean on the shipped agent.
- `demo/live-proof.ts` replays real Monid TikTok output from a live capture: 8 mentions ranked, the strongest at pace index 59,677 with 1,606,890 likes, and the spike alert fires. The screenshots above show the exact bubbles that run produced.
- Every data run costs $0: the Monid layer inspects each endpoint before running and refuses any price above zero, and a run that never completes fails loudly instead of reading as a quiet night.

## Run it

```
bun install
bun test
KEIKI_API_KEY=... MONID_API_KEY=... bun run src/agent.ts
MONID_API_KEY=... bun run src/proactive.ts --brand solawave
bun run demo/live-proof.ts
```

`demo/live-proof.ts` replays real Monid TikTok output through the shipped ranking and formatting code. Keys live in the environment only. Nothing secret is committed.

## Evals

`evals/cases.json` lists the external-channel cases this agent is held to. They cover the spike alert, draft pick, inspect pick, and ignore. They also cover the live check, empty-signal honesty, and outage honesty. No double alerts, stop, and a format-glitch scan close the list.

Built for the Keiki + Monid "kill a subscription" contest.

## Setup

The full setup, character, model routing, output modes, tools, data rules, and honest limits, lives in [SETUP.md](SETUP.md), mirrored from the Keiki dashboard.

## Sources

- Keiki: https://x.com/onkeiki and https://onkeiki.com. Monid: https://x.com/MonidHQ and https://monid.ai.
- Brand24 plan prices, keyword and mention caps, 12-hour updates, TikTok from Team: https://planable.io/blog/brand24-alternatives/ and https://www.stork.ai/en/brand24 (both checked against brand24.com/pricing).
- Keiki shared iMessage number for testing before a dedicated line: https://onkeiki.com/content/how-do-i-build-an-imessage-agent-without-managing-phone-lines-myself.
- Keiki SDK surface used here: `@onkeiki/agents` 0.2.0 type definitions shipped in the installed package, plus https://onkeiki.com/docs/sdk.
- Monid free TikTok endpoint shape and caps: live inspect and run responses from api.monid.ai, captured in the demo fixtures.
