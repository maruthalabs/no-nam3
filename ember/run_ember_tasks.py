#!/usr/bin/env python3
"""Ember 1.1 worker tasks for the TrendKill contest build (OpenRouter free route, $0).

Three bounded jobs, run in parallel threads, saved as markdown reports:
1. adversarial review of the agent code and README (judge's-eye defects)
2. scored shortlist of alternative subscriptions to kill (beat or confirm the pick)
3. X submission post drafts and demo voiceover lines

Ember output is a lead, never proof. The main agent source-checks every claim
that reaches the user.
"""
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
    body = json.dumps(
        {"model": MODEL, "messages": [{"role": "user", "content": prompt}]}
    ).encode()
    request = urllib.request.Request(
        ENDPOINT, data=body, headers={"Content-Type": "application/json"}
    )
    add_surrogate_to_request(request, "custom.openrouter", allowed_hosts=["openrouter.ai"])
    start = time.time()
    with urllib.request.build_opener(NoRedirect()).open(request, timeout=600) as response:
        data = read_json_response(response)
    text = data["choices"][0]["message"]["content"]
    return text, data.get("usage", {}), time.time() - start


def read(rel: str) -> str:
    return (ROOT / rel).read_text()


CONTEST = (
    "Contest: Keiki + Monid give $6,750 in credits for the best iMessage agents that kill a "
    "subscription. Build a replacement for a paid subscription as an iMessage agent using Keiki "
    "+ Monid. Post a demo video + GitHub repo on X, tag @onkeiki and @MonidHQ, submit a form. "
    "Deadline Saturday midnight PT. Judging favors: one specific painful subscription, the agent "
    "texting the user first like a human assistant, a short visually clear iMessage demo with "
    "rich content (voice notes, polls, link cards), and a working repo that handles real inbound "
    "messages without formatting glitches."
)


def task_review() -> tuple[str, str]:
    prompt = (
        f"You are a harsh contest judge and senior code reviewer. {CONTEST}\n\n"
        "Review the submission below. Return markdown with exactly these sections:\n"
        "1. Verdict in 3 sentences: would this place, and why.\n"
        "2. Defects: every concrete bug, weak claim, or demo risk you can find, each with the "
        "file and line-level detail. Mark each as blocker, major, or minor.\n"
        "3. Judge objections: the 5 hardest questions a judge would ask, with a one-line answer "
        "the builder could give.\n"
        "4. Fixes ranked by payoff per hour of work.\n"
        "Do not invent API behavior you cannot see in the code. If a claim in the README is not "
        "supported by the code, flag it.\n\n"
        f"=== README.md ===\n{read('README.md')}\n\n"
        f"=== src/agent.ts ===\n{read('src/agent.ts')}\n\n"
        f"=== src/trends.ts ===\n{read('src/trends.ts')}\n\n"
        f"=== src/monid.ts ===\n{read('src/monid.ts')}\n\n"
        f"=== demo/demo-script.md ===\n{read('demo/demo-script.md')}"
    )
    return "review", prompt


def task_alternatives() -> tuple[str, str]:
    prompt = (
        f"You are a contest strategist. {CONTEST}\n\n"
        "The current pick kills Exploding Topics Pro ($39-$249/mo trend-research dashboard plus "
        "$59/mo TikTok add-on) with a proactive iMessage trend scout for online sellers, using "
        "Monid free TikTok/Reddit endpoints.\n\n"
        "Produce 8 alternative subscriptions to kill. For each: the product and its real monthly "
        "price (state the price you believe and mark it UNVERIFIED if unsure), the specific pain, "
        "the proactive iMessage behavior, which Monid-style data tools it needs, how visual the "
        "45-second demo is, and build difficulty in one day. Score each 1-10 on pain, proactivity, "
        "demo clarity, and one-day buildability. End with a ranked table and a verdict: keep the "
        "current pick or switch, and why. Return markdown only."
    )
    return "alternatives", prompt


def task_posts() -> tuple[str, str]:
    prompt = (
        f"You are a launch copywriter. {CONTEST}\n\n"
        "The agent is TrendKill: it texts online sellers first every morning with the 3 trends "
        "rising in their niche, scored from live TikTok and Reddit signals via Monid. Reply 1 "
        "writes a 30-second ad script. Reply T1 tracks a trend and texts again when it moves 25%+. "
        "It kills Exploding Topics Pro at $39-$249/mo plus a $59/mo TikTok add-on; TrendKill's "
        "data runs at $0 inside Monid's free caps.\n\n"
        "Write: (a) 3 variants of the X submission post, each under 260 characters, tagging "
        "@onkeiki and @MonidHQ, each leading with the kill and the price contrast, no hype words "
        "like game-changer or revolutionary; (b) a 5-line voiceover script for a 45-second demo "
        "video, one line per shot, plain spoken English; (c) 5 one-line answers to skeptical "
        "replies (cost, accuracy, spam risk, why not a dashboard, what if data is wrong). "
        "Return markdown only."
    )
    return "posts", prompt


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
    except Exception as e:  # noqa: BLE001 - report, never hide
        return f"{name}: error {type(e).__name__}: {e}"


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=3) as pool:
        for result in pool.map(run, [task_review, task_alternatives, task_posts]):
            print(result, flush=True)
