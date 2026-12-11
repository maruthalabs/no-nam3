#!/usr/bin/env python3
"""Ember round 2: judge-review of the BrandPulse pivot + final X post drafts."""
import json
import sys
import time
import urllib.request
import urllib.error
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")
from dynamic_credentials import add_surrogate_to_request, read_json_response

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "ember"
MODEL = "meta/muse-ember-1.1:free"
ENDPOINT = "https://openrouter.ai/api/v1/chat/completions"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise RuntimeError("redirect refused, verify the endpoint")


def call_ember(prompt: str) -> tuple[str, dict, float]:
    body = json.dumps({"model": MODEL, "messages": [{"role": "user", "content": prompt}]}).encode()
    request = urllib.request.Request(ENDPOINT, data=body, headers={"Content-Type": "application/json"})
    add_surrogate_to_request(request, "custom.openrouter", allowed_hosts=["openrouter.ai"])
    start = time.time()
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=600) as response:
        data = read_json_response(response)
    return data["choices"][0]["message"]["content"], data.get("usage", {}), time.time() - start


def read(rel: str) -> str:
    return (ROOT / rel).read_text()


CONTEST = (
    "Contest: Keiki + Monid give $6,750 in credits for the best iMessage agents that kill a "
    "subscription. Build a replacement for a paid subscription as an iMessage agent using Keiki "
    "+ Monid. Post a demo video + GitHub repo on X, tag @onkeiki and @MonidHQ, submit a form. "
    "Deadline Saturday midnight PT. Judging favors: one specific painful subscription, the agent "
    "texting the user first like a human assistant, a short visually clear iMessage demo with "
    "rich content (voice notes, polls, link cards), and a working repo that handles real inbound "
    "messages without formatting glitches. Keiki line limits: 7,000 sends/day, 50 new "
    "conversations/day, at most 2 messages to someone who never replied and 3 since their last reply."
)


def task_review() -> tuple[str, str]:
    prompt = (
        f"You are a harsh contest judge and senior code reviewer. {CONTEST}\n\n"
        "This is round 2. Round 1 killed Exploding Topics; the builder pivoted to killing Brand24 "
        "after your alternatives report scored it higher. Review the pivoted submission below. "
        "Return markdown with exactly these sections:\n"
        "1. Verdict in 3 sentences: would this place now, and why.\n"
        "2. Remaining defects: every concrete bug, weak claim, or demo risk, each marked blocker, "
        "major, or minor, with file-level detail.\n"
        "3. The 3 hardest judge questions left, with a one-line answer each.\n"
        "4. Fixes ranked by payoff per hour, only ones doable before Sunday 14:59 WIB.\n"
        "Do not invent API behavior you cannot see in the code.\n\n"
        f"=== README.md ===\n{read('README.md')}\n\n"
        f"=== src/agent.ts ===\n{read('src/agent.ts')}\n\n"
        f"=== src/trends.ts ===\n{read('src/trends.ts')}\n\n"
        f"=== src/monid.ts ===\n{read('src/monid.ts')}\n\n"
        f"=== demo/demo-script.md ===\n{read('demo/demo-script.md')}"
    )
    return "review2", prompt


def task_posts() -> tuple[str, str]:
    prompt = (
        f"You are a launch copywriter. {CONTEST}\n\n"
        "The agent is BrandPulse: it watches a brand on TikTok and Reddit through Monid, texts the "
        "owner first when a mention starts spreading (pace, sentiment read, link), drafts the "
        "response on a one-tap reply, and sends a 7am local digest. It kills Brand24 Individual: "
        "$249/mo, 3 keywords, updates every 12 hours, TikTok excluded until the $349 Team plan. "
        "BrandPulse checks hourly at $0 inside Monid free caps.\n\n"
        "Write: (a) 3 variants of the X submission post, each under 260 characters, tagging "
        "@onkeiki and @MonidHQ, leading with the kill and the 12-hour-vs-hourly contrast, no hype "
        "words; (b) a 5-line voiceover script for the 45-second demo, plain spoken English; "
        "(c) 5 one-line answers to skeptical replies (cost, accuracy of sentiment, spam risk, why "
        "not Brand24's dashboard, what if the draft is wrong). Return markdown only."
    )
    return "posts2", prompt


def run(task) -> str:
    name, prompt = task()
    try:
        text, usage, elapsed = call_ember(prompt)
        path = OUT / f"ember-{name}-2026-12-11.md"
        path.write_text(
            f"# Ember task: {name}\n\nmodel: {MODEL}\nelapsed_seconds: {elapsed:.1f}\n"
            f"usage: {json.dumps(usage)}\n\n{text}\n"
        )
        return f"{name}: ok, {elapsed:.0f}s, {len(text)} chars -> {path}"
    except urllib.error.HTTPError as e:
        return f"{name}: http_error {e.code}: {e.read().decode(errors='replace')[:500]}"
    except Exception as e:  # noqa: BLE001
        return f"{name}: error {type(e).__name__}: {e}"


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=2) as pool:
        for result in pool.map(run, [task_review, task_posts]):
            print(result, flush=True)
