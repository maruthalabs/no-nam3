# no nam3

An iMessage agent that kills YouTube Premium for people who do not pay for it.

![no nam3 logo](docs/logo.png)

Text no nam3 a YouTube link. It texts back a watch link to its own player page (YouTube's official embed with sponsor auto-skip, no third-party player sites), the sponsor segments inside the video with exact timestamps to skip, and a plain read of what the room under the video is saying. No app to install, no dashboard. It lives in iMessage, where you already are.


## The story

Every free viewer knows the ritual. You tap a video someone sent you. Fifteen seconds of an ad for something you will never buy. A skip button that arrives late on purpose. Then the video starts, and ninety seconds in, the creator stops to sell you a mattress, a VPN, a meal kit. You scrub forward blind, land mid-sentence, scrub back. The video was nine minutes. You watched eleven.

Premium removes the first layer for $15.99 a month and keeps the sponsor reads, because those are baked into the video itself. So the paid viewer still scrubs. The free viewer scrubs and waits through ads. Nobody gets a map.

no nam3 is that map, delivered where the link already arrived: iMessage. A friend texts you a video. You forward it to no nam3. Seconds later you get the same video through a player with no ads, a list of the exact seconds to skip, and the top comments telling you whether the video earns your time. The subscription dies not because the agent blocks ads harder, but because the whole errand, find the clean version, mark the junk, judge the video, collapses into one text.

The name stays no nam3: no name, no brand, no dashboard. Just the clean video.

## The concept

Three ad layers sit between a free viewer and a video, and each needs a different tool:

1. Platform ads (pre-roll, mid-roll) are served by YouTube's player. no nam3 sends its own watch page running YouTube's official embed, health-checked on every request. Honest limit: YouTube can still place its own ads inside its embed on some videos, and Premium removes those too; the agent says so instead of promising a clean room it cannot guarantee.
2. Sponsor reads are baked into the video file. A community database (SponsorBlock) marks them with timestamps. no nam3 turns those marks into a skip map with the total seconds saved, and says plainly when a video has no marks yet instead of promising a clean video.
3. The time tax of a bad video. Monid's free YouTube comments endpoint reads the room under the video, so the verdict arrives before the tap, not after ten wasted minutes.

Search closes the loop: name a topic and Monid's free YouTube search finds candidates, then each pick is cleaned through the same three layers before it reaches you.

## Output design

The output is designed for a phone screen and a ten-second decision. Every answer arrives as separate iMessage bubbles, one idea per bubble, in a fixed order the reader learns once:

1. The video, named: title and channel, so you know the agent cleaned the right thing.
2. The watch link with its mechanism named in the same bubble, so one tap plays it and the user knows what the page does.
3. The skip map: one line per segment, timestamps first, seconds saved totaled in the first line.
4. TLDR + chapters from captions (Monid free transcript, extractive, no invented summary; absent when no captions).
5. The room read: top comments quoted with URLs/mentions stripped, so the verdict is evidence, not vibes.

Rules the output never breaks: every number comes from a tool result in the same conversation; clean and search replies always carry their watch link; an empty skip map reads as "no segments marked yet," never as "no sponsors"; a failed source is named with its reason in the same breath as what still works. The thumbnail rides along as the video's face. Indonesian in, Indonesian out.

## The use case

YouTube Premium costs $15.99 a month for one person, $159.99 a year, and the price just went up again. Most people pay it for one reason: no ads. The free viewer gets pre-roll ads, mid-roll ads, and sponsor reads baked into the video itself, with no map of where they sit.

no nam3 removes all three layers for non-premium viewers:

- The watch link opens no nam3's own player page: YouTube's official embed plus automatic seeking past every marked sponsor part, with the skip map and room quotes on the page. The agent checks the page answered before sending it, and falls back to the plain YouTube link with manual timestamps when it does not.
- The skip map lists every marked sponsor read, self-promo, intro, and filler segment with exact timestamps, and totals the seconds you save.
- The room read quotes the top comments, so you know whether the video is worth your time before you tap.

Ask for a topic instead of a link ("find me videos about skincare") and it searches YouTube through Monid's free endpoints, then cleans the top picks the same way.

## The kill math

- YouTube Premium Individual: $15.99/mo, $159.99/year ($191.88 a year at the monthly rate). Family $26.99/mo, Student and Premium Lite $8.99/mo. Prices read on YouTube's own plans pages and corroborated by NerdWallet and Digital Trends coverage of the 2026 price rise.
- What Premium sells: ad-free videos, background play, offline downloads, YouTube Music Premium.
- What no nam3 replaces: the sponsor-read layer completely, and most of the ad pain around it, at $0 data cost. YouTube can still place its own ads inside its embed on some videos. It does not replace downloads or YouTube Music, and it says so plainly.
- If ads are the only reason you pay monthly, that is up to $191.88 a year back ($159.99 on the annual plan). If downloads or music are the reason, Premium still earns its keep.

## Value above Premium, line by line

| | YouTube Premium | no nam3 |
|---|---|---|
| Price | $15.99/mo, $159.99/year | $0 data cost |
| YouTube platform ads | removed | mostly out of the way; YouTube may still place ads inside its embed on some videos |
| Sponsor reads inside the video | still play | auto-skipped where the community has marked them |
| Sponsor reads inside the video | still there, you scrub manually | marked with timestamps and seconds saved, so you skip in one tap |
| Worth-my-time check | thumbnails and hope | top comments quoted before you commit |
| Topic search | YouTube search, then ads | text a topic, get cleaned picks with skip counts |
| Where it reaches you | the YouTube app | iMessage, the app already open |
| Downloads and music | included | not replaced, stated plainly |

## How it works

- Keiki runs the iMessage line and the agent loop. `src/agent.ts` defines the agent with the `@onkeiki/agents` SDK (0.2.0) and syncs it with `kit.sync()`. The model is `meta/muse-ember-1.1:free` at high reasoning effort, chosen after eval rounds showed the routed front model merging tool bubbles; Ember relays structured output faithfully.
- Tools: `clean_video` (one link in, watch link plus skip map plus room read out), `find_videos` (topic search through Monid, top picks cleaned), `skip_map` (the full segment map for one video), `premium_math` (the verified price comparison), and `my_list` (your cleaned videos and running seconds saved).
- Monid supplies search and comments through pinned free endpoints (`src/monid.ts`): YouTube search and YouTube comments, each verified at $0 by live inspect. The data layer inspects every endpoint before running and refuses any price above $0, with a settled-cost check as the fallback guard, so the agent can never bill silently.
- `src/youtube.ts` holds the ad-kill logic: video-id parsing for every YouTube link shape, the SponsorBlock community segment database (404 means no segments marked yet, handled as an honest empty map), YouTube's oEmbed title lookup, and the first-party watch page with a live health check and an honest YouTube fallback (manual timestamps) when it does not answer. Overlapping marks merge into one timeline so seconds are never double-counted, and failed lookups surface as named failures instead of fake zeros. Segment math, clock formatting, and bubble building are pure functions, unit-tested so replies stay clean over a real gateway: no markdown, no tables, no invented numbers.

## Skills exported into the agent

no nam3 runs on the same working methods its builder uses, written into its instructions and checked live before anything ships:

- Evidence discipline: every number comes from a tool result in the same conversation and is re-checked before sending; every claim carries its link; a segment map is described as marked data, never as proof a video is sponsor-free.
- Verification before reporting: bubble counts are counted as they send, and a clean result is not delivered until every bubble is out.
- Relay contract: on a tool turn the agent sends exactly the tool's bubbles, character for character, nothing added before, between, or after. Skip lines name exact timestamps, and a banned-filler list keeps the voice human.
- Outage honesty: a failed source is named with its reason, and what still works is said in the same breath. A quiet result and a broken feed are different things.

## Proof of work

- Live clean of a real video (3Blue1Brown, "But what is a neural network?"): watch link through the first-party player page, 4 marked segments (intro, like-and-subscribe ask, sponsor ad, outro), 87 seconds of marked time. The exact bubbles that run produced are in the demo.
- The unit tests pass on the YouTube logic (link parsing, clock formatting, segment parsing, saved-seconds math, bubble honesty cases) and the Monid $0 price guard, and the strict TypeScript typecheck is clean on the shipped agent. CI runs both on every push and pull request.
- Every Monid data run costs $0: the layer inspects each endpoint before running and refuses any price above zero.

## Honest limits

- Sponsor segments come from a community database. Coverage grows over time; a brand-new video may have no marked segments yet, and the agent says so instead of promising a clean video.
- Ad-free playback rides on the first-party watch page (`marutha.is-a.dev/watch`, YouTube's official embed with sponsor auto-skip). The agent health-checks it on every request and falls back to the plain YouTube link with a plain note when it does not answer.
- Downloads and YouTube Music Premium are not replaced.

## Run it

```
bun install
bun test
export KEIKI_API_KEY=<your keiki key>
export MONID_API_KEY=<your monid key>
bun run src/agent.ts
```

Keys live in the environment only. Nothing secret is committed. Setup details sit in `SETUP.md`.

## Evals

`evals/cases.json` lists the external-channel cases this agent is held to: greeting-first contact, link cleaning, topic search, skip map, premium math, empty-map honesty, and outage honesty.
