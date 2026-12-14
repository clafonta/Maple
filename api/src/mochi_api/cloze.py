"""Cloze deletions, written as in Anki (docs/anki-interop.md §4):
    The capital of {{c1::France}} is {{c2::Paris::city}}.
Each cloze number makes one card (template = number - 1). On card N, the cN deletions are
hidden (showing the hint, if any) and the other deletions show their text.
"""

from __future__ import annotations

import re

MAX_CLOZE = 100
# {{c<n>::text}} or {{c<n>::text::hint}}; text can't contain "}}" and nothing nests.
CLOZE = re.compile(r"\{\{c(\d+)::(.*?)(?:::(.*?))?\}\}", re.DOTALL)


def numbers(text: str) -> list[int]:
    """The cloze numbers used in a text, sorted."""
    return sorted({int(m.group(1)) for m in CLOZE.finditer(text)})


def answer(text: str, number: int) -> str:
    """What card `number` hides: its deletions' text, joined when there are several."""
    parts = [m.group(2).strip() for m in CLOZE.finditer(text) if int(m.group(1)) == number]
    return ", ".join(p for p in parts if p)


def all_answers(text: str) -> list[str]:
    """Every deletion's text, for multiple-choice options from other notes."""
    return [m.group(2).strip() for m in CLOZE.finditer(text) if m.group(2).strip()]


def plain(text: str) -> str:
    """The text with the cloze markup removed."""
    return CLOZE.sub(lambda m: m.group(2), text)
