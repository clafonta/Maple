"""Bulk import of notes (from a Mochi deck file)."""

import pytest

from mochi_api import media
from tests.test_cards import call, deck_count
from tests.test_images import upload


@pytest.fixture(autouse=True)
def rek(monkeypatch):
    class Fake:
        def detect_moderation_labels(self, **_):
            return {"ModerationLabels": []}

    monkeypatch.setattr(media, "rekognition", lambda: Fake())


def test_import_adds_notes_cards_and_images(deck):
    base, ws, _ = deck
    img = upload(ws)
    rows = [
        {"style": "basic", "fields": {"front": "hablar", "back": "to speak"}, "tags": ["verbs"]},
        {"style": "basic_reversed", "fields": {"front": "", "frontImage": img, "back": "France"}},
        {"style": "cloze", "fields": {"front": "{{c1::Madrid}} is in {{c2::Spain}}", "back": ""}},
    ]
    status, body = call("POST", f"{base}/notes/import", {"notes": rows})
    assert (status, body) == (201, {"notes": 3, "cards": 5})
    assert deck_count(base) == 5
    notes = call("GET", f"{base}/notes")[1]["notes"]
    flag = next(n for n in notes if n["fields"].get("frontImage"))
    assert flag["images"]["front"].startswith("http")
    assert sorted(len(n["cards"]) for n in notes) == [1, 2, 2]


def test_import_is_all_or_nothing(deck):
    base, _, _ = deck
    rows = [
        {"style": "basic", "fields": {"front": "ok", "back": "fine"}},
        {"style": "basic", "fields": {"front": "", "back": "no front"}},
    ]
    assert call("POST", f"{base}/notes/import", {"notes": rows})[0] == 400
    assert call("GET", f"{base}/notes")[1]["notes"] == []


def test_import_limits(deck):
    base, ws, _ = deck
    one = {"style": "basic", "fields": {"front": "a", "back": "b"}}
    assert call("POST", f"{base}/notes/import", {"notes": []})[1]["error"] == "invalid_import"
    assert call("POST", f"{base}/notes/import", {"notes": [one] * 51})[0] == 400
    assert call("POST", f"{base}/notes/import", {"notes": [one] * 50})[0] == 201
    # An image can only be on one note, and must have been checked.
    img = upload(ws)
    rows = [{"style": "basic", "fields": {"front": "", "frontImage": img, "back": "x"}}] * 2
    assert call("POST", f"{base}/notes/import", {"notes": rows})[1]["error"] == "invalid_image"
    unchecked = upload(ws, checked=False)
    rows = [{"style": "basic", "fields": {"front": "", "frontImage": unchecked, "back": "x"}}]
    assert call("POST", f"{base}/notes/import", {"notes": rows})[1]["error"] == "invalid_image"
    # Someone else's deck.
    assert call("POST", f"{base}/notes/import", {"notes": [one]}, sub="user-2")[0] == 404
