"""The copy check (TONE-01): every line in the registry, against the tone guide
(docs/product/tone-guide.md). tests/test_copy_lint.py runs it on every build.

A line is checked after filling its placeholders with long but realistic
values, so it still fits a lock screen: title at most 40 characters, body at
most 110. It must not use a banned word, an emotion word or an emoji.
"""

import re

from app.features.notify import registry

# Long but realistic: the longest category label, a 5-digit amount, and so on.
SAMPLE: dict[str, str] = {
    "category": "Food & delivery",
    "amount": "12,500",
    "goal": "Emergency fund",
    "bill": "Electricity bill",
    "merchant": "Croma laptop bag 15i",
    "n": "12",
    "pct": "75",
    "day": "on Wednesday",
    "date": "12 Mar",
    "salary": "85,000",
    "remaining": "40,000",
    "catch_up": "1,250",
}

# From the notification copy's own rules (27 Nov 2026).
BANNED = ("overspent", "failed", "bad", "careless", "warning", "you should", "again")
# Say what CUE saw, not how anyone feels (D21).
EMOTION = (
    "feel", "felt", "feeling", "feelings", "emotion", "emotional", "stress", "stressed", "anxious",
    "anxiety", "guilt", "guilty", "worried", "worry", "upset", "sad", "how are you",
)  # fmt: skip
_EMOJI = re.compile("[\U0001f000-\U0001faff\u2600-\u27bf\ufe0f]")

# Lines kept word for word on purpose (Vineet, 20 Dec 2026: "keep the copy as it
# is"). Each is a known exception; anything new still fails the check.
ALLOWED: dict[tuple[str, str], str] = {
    ("spending_up", "comfort_spender"): "asks 'How are you doing?' (conflict C2)",
    ("large_purchase", "comfort_spender"): "asks how the user felt (conflict C2)",
    ("spending_up", "curator"): "asks whether it 'still feels like money well spent'",
    ("streak_broken", "comfort_spender"): "'starts it again' uses a banned word",
    ("streak_broken", "thrill_chaser"): "'go again' uses a banned word",
    ("bill", "optimizer"): "title can pass 40 characters with a long bill name; falls back to neutral when it does",
}


def _words(text: str, words: tuple[str, ...]) -> list[str]:
    low = text.lower()
    return [w for w in words if re.search(rf"\b{re.escape(w)}\b", low)]


def check_line(line: registry.Line) -> list[str]:
    """The problems with one line; empty when it passes."""
    values = {**SAMPLE, "amount": SAMPLE.get(line.amount)}
    problems = []
    title, body = registry.fill(line.title, values), registry.fill(line.body, values)
    if title is None or body is None:
        problems.append("unknown placeholder")
    else:
        if len(title) > registry.TITLE_MAX:
            problems.append(f"title is {len(title)} characters")
        if len(body) > registry.BODY_MAX:
            problems.append(f"body is {len(body)} characters")
    text = f"{line.title} {line.body}"
    problems += [f"banned word '{w}'" for w in _words(text, BANNED)]
    problems += [f"emotion word '{w}'" for w in _words(text, EMOTION)]
    if _EMOJI.search(text):
        problems.append("emoji")
    return problems


def check_registry() -> dict[tuple[str, str], list[str]]:
    """Every line that fails, apart from the allowed exceptions."""
    out: dict[tuple[str, str], list[str]] = {}
    for situation, voices in registry.situations().items():
        for voice, line in voices.items():
            problems = check_line(line)
            if problems and (situation, voice) not in ALLOWED:
                out[(situation, voice)] = problems
    for i, line in enumerate(registry.log_lines()):
        problems = check_line(line)
        if problems:
            out[("log_reminder", str(i))] = problems
    return out
