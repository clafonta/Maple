"""Moving a deck to another workspace: its notes, cards, progress and images go with it."""

import boto3

from maple_api import notes
from tests.test_cards import add, call
from tests.test_images import exists, rek, tags, upload  # noqa: F401


def other_workspace(name="Archive", sub="user-1"):
    return call("POST", "/workspaces", {"name": name}, sub=sub)[1]["workspace"]["id"]


def test_move_takes_notes_progress_and_images(deck):
    base, ws, d = deck
    to = other_workspace()
    add(base, "hablar", "to speak")
    img = upload(ws)
    status, body = call(
        "POST",
        f"{base}/notes",
        {
            "style": "basic_reversed",
            "fields": {"front": "comer", "back": "to eat", "backImage": img},
        },
    )
    assert status == 201, body
    card = body["note"]["cards"][0]["id"]
    assert call("POST", f"{base}/cards/{card}/answer", {"again": True})[0] == 200

    status, body = call("POST", f"{base}/move", {"workspaceId": to})
    assert status == 200, body
    assert body["deck"] == {
        **body["deck"],
        "id": d,
        "workspaceId": to,
        "name": "Verbs",
        "cardCount": 3,
    }

    # Gone from the old workspace, image included.
    assert call("GET", f"/workspaces/{ws}/decks")[1]["decks"] == []
    assert call("GET", base)[0] == 404
    assert not exists(f"img/user-1/{ws}/{img}")
    # All there in the new one, with the same ids and progress.
    moved = call("GET", f"/workspaces/{to}/decks/{d}/notes")[1]["notes"]
    assert sorted(n["fields"]["front"] for n in moved) == ["comer", "hablar"]
    comer = next(n for n in moved if n["fields"]["front"] == "comer")
    assert comer["cards"][0]["needsWork"] is True and comer["cards"][0]["misses"] == 1
    assert f"/{to}/{img}" in comer["images"]["back"]
    assert tags(f"img/user-1/{to}/{img}") == {"moderation": "passed"}  # still checked
    # Studying and editing work there.
    new_base = f"/workspaces/{to}/decks/{d}"
    assert call("POST", f"{new_base}/cards/{card}/answer", {"again": False})[0] == 200
    assert call("PATCH", f"{new_base}/notes/{comer['id']}", {"tags": ["food"]})[0] == 200


def test_a_taken_name_gets_a_number(deck):
    base, _ws, _d = deck
    to = other_workspace()
    call("POST", f"/workspaces/{to}/decks", {"name": "verbs"})
    status, body = call("POST", f"{base}/move", {"workspaceId": to})
    assert status == 200 and body["deck"]["name"] == "Verbs (2)"


def test_move_is_checked(deck):
    base, ws, _d = deck
    # Same workspace: nothing changes.
    assert call("POST", f"{base}/move", {"workspaceId": ws})[1]["deck"]["workspaceId"] == ws
    assert call("POST", f"{base}/move", {})[0] == 400
    # Someone else's workspace, or someone else's deck.
    theirs = other_workspace("Theirs", sub="user-2")
    assert call("POST", f"{base}/move", {"workspaceId": theirs})[0] == 404
    mine = other_workspace()
    assert call("POST", f"{base}/move", {"workspaceId": mine}, sub="user-2")[0] == 404


def test_a_move_that_stopped_partway_finishes(deck, monkeypatch):
    base, ws, d = deck
    add(base, "hablar", "to speak")
    img = upload(ws)
    call("POST", f"{base}/notes", {"fields": {"front": "agua", "back": "water", "frontImage": img}})
    to = other_workspace()
    # Stop just before the old deck item is deleted: the deck shows in both workspaces.
    real = notes.decks.table

    class Stop(Exception):
        pass

    class Table:
        def __init__(self, t):
            self.t = t

        def __getattr__(self, name):
            return getattr(self.t, name)

        def delete_item(self, **kwargs):
            raise Stop

    monkeypatch.setattr(notes.decks, "table", lambda: Table(real()))
    try:
        call("POST", f"{base}/move", {"workspaceId": to})
    except Stop:
        pass
    monkeypatch.setattr(notes.decks, "table", real)
    assert [x["id"] for x in call("GET", f"/workspaces/{to}/decks")[1]["decks"]] == [d]

    # Moving again finishes, even though the old image is already gone.
    status, body = call("POST", f"{base}/move", {"workspaceId": to})
    assert status == 200, body
    assert body["deck"]["name"] == "Verbs" and body["deck"]["cardCount"] == 2
    assert call("GET", f"/workspaces/{ws}/decks")[1]["decks"] == []
    assert len(call("GET", f"/workspaces/{to}/decks/{d}/notes")[1]["notes"]) == 2
    assert boto3.client("s3").head_object(Bucket="media", Key=f"img/user-1/{to}/{img}")
