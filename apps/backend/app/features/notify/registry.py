"""The notification copy registry (NOTIF-03): copy.json, loaded once.

Copy is picked by the user's current archetype at send time; anyone without a
result gets the neutral line. A line whose placeholders can't all be filled
(CUE doesn't know that fact), whose condition isn't true, or that runs past the
lock-screen limits after filling falls back to the neutral line, and if that
fails too, nothing is sent: silence beats a wrong number.
"""

import json
import re
from dataclasses import dataclass
from functools import cache
from pathlib import Path

TITLE_MAX = 40
BODY_MAX = 110
NEUTRAL = "neutral"
_FIELD = re.compile(r"\{([a-z_]+)\}")
_PATH = Path(__file__).with_name("copy.json")


@dataclass(frozen=True)
class Line:
    title: str
    body: str
    # The fact that fills {amount}: most lines use "amount", a few a related number.
    amount: str = "amount"
    # A flag that must be true to send this line (e.g. savings_untouched).
    requires: str | None = None


@cache
def _data() -> dict:
    return json.loads(_PATH.read_text(encoding="utf-8"))


@cache
def situations() -> dict[str, dict[str, Line]]:
    return {
        name: {voice: Line(**line) for voice, line in voices.items()}
        for name, voices in _data()["situations"].items()
    }


@cache
def log_lines() -> tuple[Line, ...]:
    return tuple(Line(**line) for line in _data()["log_reminder"])


def fields(text: str) -> set[str]:
    return set(_FIELD.findall(text))


def fill(text: str, facts: dict[str, str | None]) -> str | None:
    """The text with every {field} filled, or None when a fact is missing."""
    missing = False

    def one(m: re.Match) -> str:
        nonlocal missing
        value = facts.get(m.group(1))
        if value is None or value == "":
            missing = True
            return ""
        return value

    out = _FIELD.sub(one, text)
    return None if missing else out


def fill_line(line: Line, facts: dict[str, str | None], flags: dict[str, bool]) -> tuple[str, str] | None:
    if line.requires and not flags.get(line.requires):
        return None
    values = {**facts, "amount": facts.get(line.amount)}
    title, body = fill(line.title, values), fill(line.body, values)
    if title is None or body is None or len(title) > TITLE_MAX or len(body) > BODY_MAX:
        return None
    return title, body


def render(
    situation: str, slug: str | None, facts: dict[str, str | None], flags: dict[str, bool]
) -> tuple[str, str, str | None] | None:
    """(title, body, archetype voice or None for neutral), or None to send nothing."""
    voices = situations()[situation]
    for voice in ((slug, NEUTRAL) if slug else (NEUTRAL,)):
        line = voices.get(voice)
        if line is None:
            continue
        copy = fill_line(line, facts, flags)
        if copy is not None:
            return copy[0], copy[1], None if voice == NEUTRAL else voice
    return None
