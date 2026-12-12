# no nam3 contest state

objective: enter the Keiki + Monid "kill a subscription" contest before Saturday midnight PT (2026-12-13 14:59 WIB if the deadline means end of Saturday). prizes are credits: $4,000 / $1,500 / $1,250 plus a free line month for first and second.

verified done (2026-12-11):
- contest post read from X (post 2131207679599116795): $6,750 credits, post demo + GitHub repo on X, tag @onkeiki and @MonidHQ, submit the form in the replies.
- pivot decided on worker review's scored comparison: Brand24 kill (35/40) over Exploding Topics (33/40). Brand24 Individual verified at $249/mo, 3 keywords, 12-hour updates, TikTok from Team $349/mo.
- repo built at ~/workspace/projects/no-nam3-keiki-contest: Keiki agent with 6 tools and an hourly pulse alert, Monid discover-inspect-run data layer with a hard $0 guard, pure logic in src/trends.ts.
- checks green: tsc strict clean, 23 bun tests pass on the trimmed no nam3 logic, prose lint clean on README, live proof replays real Monid TikTok output for solawave (8 mentions, spike alert fires).
- worker review round 1 done at $0: review, alternatives, posts in worker/. round 2 review applied 2026-12-11: reply snapshot and A/E flow repaired, digest now reports only fresh mentions as new, Monid pending runs fail loudly, media rides the first bubble, pulse quota capped at 4 runs/hour, sentiment uses word boundaries, dead TrendKill helpers removed.

remaining:
- submission form: https://forms.gle/uPD9ynYhXwpuWFUZ7 (read 2026-12-11: title "Killed by Claude", four required short-text fields: Name, Email, X post, GitHub; no terms or deadline text on the form; form open). submission values ready except the X post URL: Name Hendry Kun, Email angel.moonshot@gmail.com, GitHub https://github.com/maruthalabs/no-nam3. Monid credits claim: app.monid.ai/?promo=KEIKI20. Keiki free month: onkeiki.link/landing, code MONID-KEIKI. extra rule from the reply: avoid X scraping projects (no nam3 complies). X read verdict 2026-12-11: real co-promoted contest, Monid confirmed it from its own verified account, no wallet or payment red flags; deadline wording stays ambiguous, judging is "real utility and creativity", prizes are credits not cash, no builder entries in quotes yet.
- worker review round 2 review; apply blocker fixes.
- public GitHub repo live 2026-12-11: https://github.com/maruthalabs/no-nam3 (commit 7eb0e9f, 22 files, README verified by read-back). repo creation needed his Chrome because the connector app cannot create repositories.
- Hendry Kun gates: Keiki account signup and plan step (shared iMessage number needs an active plan; Starter promo $1/mo for 3 months, dedicated line $300/mo on Starter, not needed for the shared-number test path), iPhone for the demo recording (his only phone is Android; Keiki falls back to SMS/RCS there, which will not show iMessage bubbles), X post under his account, form submission.
- sync agent to Keiki, enroll demo subscriber (brand solawave, timezone Asia/Jakarta), run evals on the live line, record demo, post, submit form.

next action: collect the browser handoff (form URL, profile checks), then bring Hendry Kun the gate list with the prepared repo.

- Sync landed: agent "no nam3" id 0f97af14-3977-4ef5-9d62-d7bdaab0fd12, 8 tools, brand_pulse alert synced via custom.keiki surrogate helper (bin/sync_agent.py). Text pushed to maruthalabs/no-nam3 (rename confirmed by API ref). Next: verify channel/shared number + secrets UI in dashboard; MONID_API_KEY platform secret still needed for cloud tool execution (user pastes his Monid key into Keiki secrets UI; never in chat). Then evals, demo recording decision (iPhone), X post, form before Sat 15:00 WIB safe target.

- Keiki verification: shared iMessage number +1 (779) 625-1378, join code K-ZKGP5G assigned to no nam3 (agent page Setup tab). Agent page: Saved, 8 tools enabled, model google/gemini-3.5-flash confirmed valid on platform. Secrets live at Settings > Secrets (https://onkeiki.com/settings?tab=secrets), currently empty; MONID_API_KEY paste is Hendry Kun's step. Tests tab exists (phone preview, iMessage) for evals and possible demo recording surface. X thread draft written for @youethereum (demo/x-post-draft.md), pushed.

- ENTRY COMPLETE 2026-12-11 18:12 WIB: thread posted from @youethereum (7 posts; posts 2 and 3 split at paragraph boundaries to fit the free 280-character limit, wording unchanged; @onkeiki and @MonidHQ mentioned in post 1 and the closing post and tagged in media on the proof and kill cards). post 1: https://x.com/youethereum/status/2131336292436943123. form submitted (confirmation "Jawaban Anda telah direkam") with name, email, post link, and repo. thread verified live on post 1 page immediately after posting; a later cloud-browser re-open hit x.com 403, nothing re-posted.

- improvement round 2026-12-12: reddit parser fixed to the live-verified shape (null likes/comments/postedAt kept, 72h conservative age); youtube added as third source via /free/youtube/search (verified live $0, real views/likes/postedAt); brand_brief now returns bubbleCount + sendInstruction and the prompt counts messages; 35 tests pass, tsc clean; synced to Keiki and pushed (80ec792). live retest queued in the chrome session. contest-post reply drafted, awaiting approval.

## 2026-12-12 06:25 WIB: retest failure, fix round, posting approved
- Chrome check: no organizer news; thread 56 views 0 likes; contest-post replies unread (x 403 in fallback browser).
- Retest failed: all three sources down in keiki cloud while monid answers locally. Fix: pinned endpoints (discover round-trip removed), named failure reasons, comments-grounded drafts via monid free comments endpoints (tiktok/youtube/reddit verified $0). 38 tests pass, tsc clean, synced, pushed 2655159.
- Diagnostic retest running (secrets names + tool receipts). worker review model test queued after data fix passes.
- User approved posting both drafts 06:25 WIB; posting job appended to chrome task; update text refreshed to 38 tests + comments collab.

## 2026-12-12 06:33 WIB: plan v3 executing; brand-free direction
- Step 1 done in code: inspect-403 fallback (pinned endpoints + settled-cost guard). Step 2 done: skills exported into agent instructions (evidence discipline, skilled-output bar, banned filler). Synced.
- User direction: no brand named anywhere; samsung dropped. Demo keyword skincare, rival makeup. Public copy scrubbed (thread, proof card, readme, demo script, evals). Proof screenshots + video rebuild from the gate retest bubbles.
- Greeting-first rule added and synced: first contact opens with a fresh greeting, one-line what-it-does, asks the brand.
- Gate retest running: samsung sequence (data-path verdict) + hi/skincare sequence (greeting + skilled bar).

## 2026-12-12 06:47 WIB pivot: YouTube Premium killer
- user direction: brand24 not popular; mention $599 vague (no primary price); kill every ad in the video for non-premium users. chose "build the youtube premium killer now".
- verified: premium $15.99/mo, $159.99/yr (nerdwallet + digital trends on youtube's own pages). sponsorblock segments live (aircAruvnKk: 4 segments, 88s). piped.video + yt.chocolatemoo53.com watch doors 200. oembed live.
- build: src/youtube.ts (parse, segments, doors, bubbles), agent.ts rewritten (clean_video, find_videos, skip_map, premium_math, my_list), 14 youtube tests pass, tsc clean, local live clean proof ok.
- synced to keiki (5 tools). gate test running: hi / link / topic search / premium cost.
- readme + evals rewritten for premium target; pushed 174b0a4. thread v3 drafted.
- brand watchdog code preserved in git history (pre-pivot commits) and /tmp backup.
- pending: gate verdict, worker model test, demo video rebuild, cards re-render, keiki public page tagline update, thread post, form resubmit.

## 2026-12-12 relaunch complete
- gate green on ember 1.1 (:free slug): round 4 six passes + search fix (relay recursive walk) + list count fix.
- thread live: post1 https://x.com/youethereum/status/2131555964893712384 (verified via x-link-reader, video attached), posts 2-5 2131555968861499788 / 2131555976516190214 / 2131555980525908183 / 2131555984443384130.
- contest reply: https://x.com/youethereum/status/2131559047384244638.
- form resubmitted 2026-12-12: "Your response has been recorded." (name Hendry Kun, angel.moonshot@gmail.com, new post1 url, repo).
- record video demo/record/no-nam3-record.mp4 (34.6s, verbatim live-run bubbles) quote-posting in chrome.
- contest watch cron continues until winners announced; deadline outer reading 2026-12-13 14:59 wib.
- record quote post live: https://x.com/youethereum/status/2131568499604803630 (browser-verified with video after reload; public reader shows text, media field empty at read time). first attempt 2131561687333687421 vanished from x without notice; replacement is the live one.
- record quote post deleted by owner 2026-12-12: it duplicated the demo video's content (same bubbles, rendered style). lesson: a record video must be visibly a real screen capture, not a re-render of the same script. thread + contest reply + form stand.
