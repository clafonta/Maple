"""Notes and the cards they make.

A note holds the fields (Front, Back, and an optional image for each side: frontImage and
backImage, see media.py), tags and a card style; the style decides its cards:
  basic           -> card 0: Front, then Back
  basic_reversed  -> card 0 as above, plus card 1: Back, then Front
  cloze           -> Front is the text with {{c1::...}} deletions and Back is "Back Extra";
                     one card per cloze number N, with template N - 1

Tables (keyed by owner, so every read is scoped to the signed-in user):
  notes    (ownerId, noteKey "<ws>#<deck>#<note>")
  cards    (ownerId, cardKey "<ws>#<deck>#<note>#<template>"), with needsWork (the last
           answer was Again), misses (every Again) and streak (right answers in a row)
  reviews  (ownerId, logKey "<cardKey>#<reviewed at>"): rating history from when Maple
           scheduled reviews. Nothing is added any more; a card's entries are deleted with it.
Cards made back then also carry FSRS fields (fsrs, due, dueKey, newKey, ...) and sit in the
byDue and byNew indexes; nothing reads them now.
"""

from __future__ import annotations

import os
import re
import uuid
from datetime import UTC, datetime
from functools import cache
from typing import Any

from boto3.dynamodb.conditions import Key

from maple_api import cloze, decks, media, workspaces
from maple_api.accounts import now_iso
from maple_api.errors import ApiError

STYLES = ("basic", "basic_reversed", "cloze")
MAX_FIELD = 5000
MAX_TAGS = 30
MAX_TAG = 60
_ID = re.compile(r"^[0-9a-f]{32}$")
_BAD_CHARS = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")  # control characters except tab and newline


@cache
def notes_table():
    import boto3

    return boto3.resource("dynamodb").Table(os.environ["NOTES_TABLE"])


@cache
def cards_table():
    import boto3

    return boto3.resource("dynamodb").Table(os.environ["CARDS_TABLE"])


@cache
def reviews_table():
    import boto3

    return boto3.resource("dynamodb").Table(os.environ["REVIEWS_TABLE"])


# ------------------------------------------------------------------ validation


def clean_style(raw: Any) -> str:
    if raw not in STYLES:
        raise ApiError("invalid_style", 400)
    return raw


def clean_field(raw: Any, field: str, required: bool) -> str:
    if raw is None:
        raw = ""
    if not isinstance(raw, str):
        raise ApiError(f"invalid_{field}", 400)
    text = raw.replace("\r\n", "\n").strip()
    if len(text) > MAX_FIELD or _BAD_CHARS.search(text):
        raise ApiError(f"invalid_{field}", 400)
    if required and not text:
        raise ApiError(f"{field}_required", 400)
    return text


def clean_tags(raw: Any) -> list[str]:
    """Tags: no spaces (whitespace inside a tag becomes _), unique ignoring case."""
    if raw is None:
        return []
    if isinstance(raw, str):
        raw = raw.split()
    if not isinstance(raw, list) or not all(isinstance(t, str) for t in raw):
        raise ApiError("invalid_tags", 400)
    tags: list[str] = []
    seen: set[str] = set()
    for t in raw:
        tag = "_".join(t.split())
        if not tag:
            continue
        if len(tag) > MAX_TAG or _BAD_CHARS.search(tag):
            raise ApiError("invalid_tags", 400)
        if tag.casefold() not in seen:
            seen.add(tag.casefold())
            tags.append(tag)
    if len(tags) > MAX_TAGS:
        raise ApiError("invalid_tags", 400)
    return tags


IMAGE_FIELDS = ("frontImage", "backImage")


def clean_image(raw: Any) -> str | None:
    """An image id (media.py), or None for no image."""
    if raw in (None, ""):
        return None
    if not isinstance(raw, str) or not _ID.match(raw):
        raise ApiError("invalid_image", 400)
    return raw


def clean_note(body: dict[str, Any], current: dict[str, Any] | None = None) -> dict[str, Any]:
    """Validated note content from a request body (on update, missing keys keep their value).
    frontImage and backImage are None when the side has no image."""
    cur = current or {}
    style = clean_style(body.get("style", cur.get("style", "basic")))
    fields = body.get("fields") or {}
    if not isinstance(fields, dict):
        raise ApiError("invalid_request", 400, "fields must be an object")
    images = {f: clean_image(fields.get(f, cur.get(f))) for f in IMAGE_FIELDS}
    # A side needs text or an image; cloze text always needs its deletions.
    front = clean_field(
        fields.get("front", cur.get("front")),
        "front",
        required=style == "cloze" or not images["frontImage"],
    )
    # The reversed card asks with the Back, so it needs one.
    back = clean_field(
        fields.get("back", cur.get("back")),
        "back",
        required=style == "basic_reversed" and not images["backImage"],
    )
    if style == "cloze":
        nums = cloze.numbers(front)
        if not nums:
            raise ApiError("cloze_required", 400)
        if nums[0] < 1 or nums[-1] > cloze.MAX_CLOZE:
            raise ApiError("invalid_cloze", 400)
        if not all(cloze.answer(front, n) for n in nums):
            raise ApiError("empty_cloze", 400)
    tags = clean_tags(body["tags"]) if "tags" in body else cur.get("tags", [])
    return {"style": style, "front": front, "back": back, "tags": tags, **images}


def _stored(content: dict[str, Any]) -> dict[str, Any]:
    """Note content as stored: sides without an image have no image attribute."""
    return {k: v for k, v in content.items() if not (k in IMAGE_FIELDS and v is None)}


def _image_ids(item: dict[str, Any]) -> list[str]:
    return [item[f] for f in IMAGE_FIELDS if item.get(f)]


def templates(content: dict[str, Any]) -> list[int]:
    """The cards a note makes, by template number."""
    if content["style"] == "cloze":
        return [n - 1 for n in cloze.numbers(content["front"])]
    return [0, 1] if content["style"] == "basic_reversed" else [0]


def valid_note_id(note_id: str) -> str:
    if not _ID.match(note_id):
        raise ApiError("note_not_found", 404)
    return note_id


def parse_card_id(card_id: str) -> tuple[str, int]:
    """Card IDs are "<noteId>-<template>" (template 0-99)."""
    m = re.match(r"^([0-9a-f]{32})-(\d{1,2})$", card_id)
    if not m:
        raise ApiError("card_not_found", 404)
    return m.group(1), int(m.group(2))


# ------------------------------------------------------------------ shapes


def prefix(workspace_id: str, deck_id: str) -> str:
    return f"{workspace_id}#{deck_id}#"


def deck_partition(owner_id: str, workspace_id: str, deck_id: str) -> str:
    return f"{owner_id}#{workspace_id}#{deck_id}"


def card_key(workspace_id: str, deck_id: str, note_id: str, template: int) -> str:
    return f"{prefix(workspace_id, deck_id)}{note_id}#{template}"


def public_card(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": f"{item['noteId']}-{item['template']}",
        "template": int(item["template"]),
        # The last answer was Again; misses counts every Again.
        "needsWork": bool(item.get("needsWork", False)),
        "misses": int(item.get("misses", 0)),
        # Right answers in a row since the last Again.
        "streak": int(item.get("streak", 0)),
    }


def public_note(item: dict[str, Any], card_items: list[dict[str, Any]]) -> dict[str, Any]:
    fields: dict[str, Any] = {"front": item["front"], "back": item.get("back", "")}
    images: dict[str, str] = {}
    for f, side in (("frontImage", "front"), ("backImage", "back")):
        if item.get(f):
            fields[f] = item[f]
            images[side] = media.url(item["ownerId"], item["workspaceId"], item[f])
    return {
        "id": item["noteId"],
        "deckId": item["deckId"],
        "style": item["style"],
        "fields": fields,
        "images": images,
        "tags": list(item.get("tags", [])),
        "cards": [public_card(c) for c in sorted(card_items, key=lambda c: int(c["template"]))],
        "createdAt": item["createdAt"],
        "updatedAt": item.get("updatedAt", item["createdAt"]),
    }


def order_stamp() -> str:
    """Microsecond UTC time, so notes added in the same second keep their order."""
    return datetime.now(UTC).isoformat(timespec="microseconds")


def new_card_item(
    owner_id: str, workspace_id: str, deck_id: str, note_id: str, template: int, now: str
) -> dict[str, Any]:
    return {
        "ownerId": owner_id,
        "cardKey": card_key(workspace_id, deck_id, note_id, template),
        "workspaceId": workspace_id,
        "deckId": deck_id,
        "noteId": note_id,
        "template": template,
        "needsWork": False,
        "misses": 0,
        "streak": 0,
        "createdAt": now,
    }


# ------------------------------------------------------------------ queries


def _query_prefix(tbl, owner_id: str, key_name: str, key_prefix: str) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    kwargs: dict[str, Any] = {
        "KeyConditionExpression": Key("ownerId").eq(owner_id)
        & Key(key_name).begins_with(key_prefix)
    }
    while True:
        res = tbl.query(**kwargs)
        items += res.get("Items", [])
        if "LastEvaluatedKey" not in res:
            return items
        kwargs["ExclusiveStartKey"] = res["LastEvaluatedKey"]


def _note_item(owner_id: str, workspace_id: str, deck_id: str, note_id: str) -> dict[str, Any]:
    res = notes_table().get_item(
        Key={"ownerId": owner_id, "noteKey": f"{prefix(workspace_id, deck_id)}{note_id}"}
    )
    if "Item" not in res:
        raise ApiError("note_not_found", 404)
    return res["Item"]


def _note_cards(owner_id: str, workspace_id: str, deck_id: str, note_id: str):
    return _query_prefix(
        cards_table(), owner_id, "cardKey", f"{prefix(workspace_id, deck_id)}{note_id}#"
    )


# ------------------------------------------------------------------ operations


def list_notes(owner_id: str, workspace_id: str, deck_id: str) -> list[dict[str, Any]]:
    """The deck's notes with their cards, newest first."""
    decks.get_deck(owner_id, workspace_id, deck_id)
    p = prefix(workspace_id, deck_id)
    notes = _query_prefix(notes_table(), owner_id, "noteKey", p)
    by_note: dict[str, list[dict[str, Any]]] = {}
    for c in _query_prefix(cards_table(), owner_id, "cardKey", p):
        by_note.setdefault(c["noteId"], []).append(c)
    notes.sort(key=lambda n: n.get("addedAt", n["createdAt"]), reverse=True)
    return [public_note(n, by_note.get(n["noteId"], [])) for n in notes]


def get_note(owner_id: str, workspace_id: str, deck_id: str, note_id: str) -> dict[str, Any]:
    decks.get_deck(owner_id, workspace_id, deck_id)
    valid_note_id(note_id)
    item = _note_item(owner_id, workspace_id, deck_id, note_id)
    return public_note(item, _note_cards(owner_id, workspace_id, deck_id, note_id))


def create_note(
    owner_id: str, workspace_id: str, deck_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    decks.get_deck(owner_id, workspace_id, deck_id)
    content = clean_note(body)
    for image_id in _image_ids(content):
        media.keep(owner_id, workspace_id, image_id)
    now = now_iso()
    note_id = uuid.uuid4().hex
    item = {
        "ownerId": owner_id,
        "noteKey": f"{prefix(workspace_id, deck_id)}{note_id}",
        "workspaceId": workspace_id,
        "deckId": deck_id,
        "noteId": note_id,
        **_stored(content),
        "addedAt": order_stamp(),  # sub-second, for a stable newest-first list
        "createdAt": now,
        "updatedAt": now,
    }
    card_items = [
        new_card_item(owner_id, workspace_id, deck_id, note_id, t, now) for t in templates(content)
    ]
    notes_table().put_item(Item=item)
    with cards_table().batch_writer() as batch:
        for c in card_items:
            batch.put_item(Item=c)
    decks.adjust_card_count(owner_id, workspace_id, deck_id, len(card_items))
    return public_note(item, card_items)


def update_note(
    owner_id: str, workspace_id: str, deck_id: str, note_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    """Change fields, tags or style. Switching styles adds or removes the reverse card."""
    decks.get_deck(owner_id, workspace_id, deck_id)
    valid_note_id(note_id)
    current = _note_item(owner_id, workspace_id, deck_id, note_id)
    content = clean_note(body, current)
    old_images = set(_image_ids(current))
    for image_id in _image_ids(content):
        if image_id not in old_images:
            media.keep(owner_id, workspace_id, image_id)
    now = now_iso()
    names = {"#s": "style", "#f": "front", "#b": "back", "#t": "tags", "#u": "updatedAt"}
    values = {
        ":s": content["style"],
        ":f": content["front"],
        ":b": content["back"],
        ":t": content["tags"],
        ":now": now,
    }
    sets = ["#s = :s", "#f = :f", "#b = :b", "#t = :t", "#u = :now"]
    removes = []
    for f in IMAGE_FIELDS:
        names[f"#{f}"] = f
        if content[f]:
            sets.append(f"#{f} = :{f}")
            values[f":{f}"] = content[f]
        else:
            removes.append(f"#{f}")
    res = notes_table().update_item(
        Key={"ownerId": owner_id, "noteKey": current["noteKey"]},
        # Placeholders for every name: "back" is a DynamoDB reserved word.
        UpdateExpression="SET "
        + ", ".join(sets)
        + (" REMOVE " + ", ".join(removes) if removes else ""),
        ExpressionAttributeNames=names,
        ExpressionAttributeValues=values,
        ReturnValues="ALL_NEW",
    )
    # Images taken off the note go too.
    media.delete(owner_id, workspace_id, sorted(old_images - set(_image_ids(content))))
    card_items = _note_cards(owner_id, workspace_id, deck_id, note_id)
    wanted = set(templates(content))
    if (current["style"] == "cloze") != (content["style"] == "cloze"):
        # Cloze cards and front/back cards ask different things: replace these cards.
        have: set[int] = set()
        removed = card_items
    else:
        have = {int(c["template"]) for c in card_items}
        removed = [c for c in card_items if int(c["template"]) not in wanted]
    added = [
        new_card_item(owner_id, workspace_id, deck_id, note_id, t, now)
        for t in sorted(wanted - have)
    ]
    with cards_table().batch_writer() as batch:
        for c in added:
            batch.put_item(Item=c)
        for c in removed:
            batch.delete_item(Key={"ownerId": owner_id, "cardKey": c["cardKey"]})
    for c in removed:
        _delete_reviews(owner_id, c["cardKey"] + "#")
    decks.adjust_card_count(owner_id, workspace_id, deck_id, len(added) - len(removed))
    kept = [c for c in card_items if c not in removed] + added
    return public_note(res["Attributes"], kept)


def delete_note(owner_id: str, workspace_id: str, deck_id: str, note_id: str) -> None:
    """Delete the note, its cards and any old review history."""
    decks.get_deck(owner_id, workspace_id, deck_id)
    valid_note_id(note_id)
    item = _note_item(owner_id, workspace_id, deck_id, note_id)
    card_items = _note_cards(owner_id, workspace_id, deck_id, note_id)
    with cards_table().batch_writer() as batch:
        for c in card_items:
            batch.delete_item(Key={"ownerId": owner_id, "cardKey": c["cardKey"]})
    _delete_reviews(owner_id, f"{prefix(workspace_id, deck_id)}{note_id}#")
    notes_table().delete_item(Key={"ownerId": owner_id, "noteKey": item["noteKey"]})
    media.delete(owner_id, workspace_id, _image_ids(item))
    decks.adjust_card_count(owner_id, workspace_id, deck_id, -len(card_items))


def _delete_reviews(owner_id: str, log_prefix: str) -> None:
    logs = _query_prefix(reviews_table(), owner_id, "logKey", log_prefix)
    with reviews_table().batch_writer() as batch:
        for log in logs:
            batch.delete_item(Key={"ownerId": owner_id, "logKey": log["logKey"]})


def _delete_prefix(tbl, owner_id: str, key_name: str, key_prefix: str) -> int:
    """Delete every item of the owner's whose key starts with key_prefix."""
    items = _query_prefix(tbl, owner_id, key_name, key_prefix)
    with tbl.batch_writer() as batch:
        for item in items:
            batch.delete_item(Key={"ownerId": owner_id, key_name: item[key_name]})
    return len(items)


def delete_workspace(owner_id: str, workspace_id: str) -> dict[str, int]:
    """Delete a workspace and everything in it: decks, notes, cards, images and old review history.
    Contents go first and the workspace last, so if this stops partway the workspace is still
    listed and deleting it again finishes the job. Returns how many decks and cards went."""
    workspaces.get_workspace(owner_id, workspace_id)
    ws_prefix = f"{workspace_id}#"
    cards = _delete_prefix(cards_table(), owner_id, "cardKey", ws_prefix)
    _delete_prefix(notes_table(), owner_id, "noteKey", ws_prefix)
    _delete_prefix(reviews_table(), owner_id, "logKey", ws_prefix)
    deck_count = _delete_prefix(decks.table(), owner_id, "deckKey", ws_prefix)
    media.delete_workspace(owner_id, workspace_id)
    workspaces.table().delete_item(Key={"ownerId": owner_id, "workspaceId": workspace_id})
    return {"decks": deck_count, "cards": cards}


# ------------------------------------------------------------------ moving a deck


def _rekey(item: dict[str, Any], old: str, new: str, *fields: str) -> dict[str, Any]:
    """A copy of the item with `old` swapped for `new` at the start of each key field."""
    out = dict(item)
    for f in fields:
        if isinstance(out.get(f), str) and out[f].startswith(old):
            out[f] = new + out[f][len(old) :]
    return out


def move_deck(owner_id: str, workspace_id: str, deck_id: str, to_workspace: str) -> dict[str, Any]:
    """Move a deck, with its notes, cards, progress and images, to another of the owner's
    workspaces; it keeps its id. A name the other workspace already uses becomes "Name (2)".

    Everything is written to the new workspace first, the deck itself last, and only then
    removed from the old one, the deck last again: if this stops partway the deck is never
    lost (at worst it shows in both), and moving it again finishes the job."""
    workspaces.get_workspace(owner_id, to_workspace)
    deck = decks.deck_item(owner_id, workspace_id, deck_id)
    if to_workspace == workspace_id:
        return decks.public(deck)
    existing = decks.in_workspace(owner_id, to_workspace)
    if len([d for d in existing if d["deckId"] != deck_id]) >= decks.MAX_DECKS:
        raise ApiError("deck_limit", 409)

    old, new = prefix(workspace_id, deck_id), prefix(to_workspace, deck_id)
    old_part = deck_partition(owner_id, workspace_id, deck_id)
    new_part = deck_partition(owner_id, to_workspace, deck_id)
    note_items = _query_prefix(notes_table(), owner_id, "noteKey", old)
    card_items = _query_prefix(cards_table(), owner_id, "cardKey", old)
    logs = _query_prefix(reviews_table(), owner_id, "logKey", old)

    media.copy(owner_id, workspace_id, to_workspace, [i for n in note_items for i in _image_ids(n)])
    with notes_table().batch_writer() as batch:
        for n in note_items:
            batch.put_item(Item={**_rekey(n, old, new, "noteKey"), "workspaceId": to_workspace})
    with cards_table().batch_writer() as batch:
        for c in card_items:
            moved = _rekey(c, old, new, "cardKey")
            # Old scheduling indexes, if the card has them: keyed by the deck's partition.
            moved = _rekey(moved, old_part, new_part, "dueKey", "newKey")
            batch.put_item(Item={**moved, "workspaceId": to_workspace})
    with reviews_table().batch_writer() as batch:
        for log in logs:
            batch.put_item(Item={**_rekey(log, old, new, "logKey"), "workspaceId": to_workspace})
    moved_deck = {
        **deck,
        "deckKey": decks.deck_key(to_workspace, deck_id),
        "workspaceId": to_workspace,
        "name": decks.free_name(existing, deck["name"], except_deck=deck_id),
        "updatedAt": now_iso(),
    }
    decks.table().put_item(Item=moved_deck)

    with cards_table().batch_writer() as batch:
        for c in card_items:
            batch.delete_item(Key={"ownerId": owner_id, "cardKey": c["cardKey"]})
    with notes_table().batch_writer() as batch:
        for n in note_items:
            batch.delete_item(Key={"ownerId": owner_id, "noteKey": n["noteKey"]})
    with reviews_table().batch_writer() as batch:
        for log in logs:
            batch.delete_item(Key={"ownerId": owner_id, "logKey": log["logKey"]})
    media.delete(owner_id, workspace_id, [i for n in note_items for i in _image_ids(n)])
    decks.table().delete_item(Key={"ownerId": owner_id, "deckKey": deck["deckKey"]})
    return decks.public(moved_deck)


# ------------------------------------------------------------------ adding notes in bulk


def add_notes(
    owner_id: str, workspace_id: str, deck_id: str, style: str, rows: list[dict[str, Any]]
) -> int:
    """Add several notes at once, in batched writes (the starter workspaces). Each row is
    {"front", "back", "tags"?}, checked as for one note. Returns how many cards were made."""
    decks.get_deck(owner_id, workspace_id, deck_id)
    now = now_iso()
    new_notes: list[dict[str, Any]] = []
    new_cards: list[dict[str, Any]] = []
    for row in rows:
        content = clean_note({"style": style, "fields": row, "tags": row.get("tags", [])})
        note_id = uuid.uuid4().hex
        new_notes.append(
            {
                "ownerId": owner_id,
                "noteKey": f"{prefix(workspace_id, deck_id)}{note_id}",
                "workspaceId": workspace_id,
                "deckId": deck_id,
                "noteId": note_id,
                **_stored(content),
                "addedAt": order_stamp(),
                "createdAt": now,
                "updatedAt": now,
            }
        )
        new_cards += [
            new_card_item(owner_id, workspace_id, deck_id, note_id, t, now)
            for t in templates(content)
        ]
    with notes_table().batch_writer() as batch:
        for item in new_notes:
            batch.put_item(Item=item)
    with cards_table().batch_writer() as batch:
        for c in new_cards:
            batch.put_item(Item=c)
    decks.adjust_card_count(owner_id, workspace_id, deck_id, len(new_cards))
    return len(new_cards)


MAX_IMPORT = 50  # notes per import request, to stay well inside the API's time limit


def import_notes(
    owner_id: str, workspace_id: str, deck_id: str, body: dict[str, Any]
) -> dict[str, int]:
    """Add up to MAX_IMPORT notes at once (importing a Maple deck file). Each is checked as for
    one note, images included; nothing is saved unless all of them pass."""
    decks.get_deck(owner_id, workspace_id, deck_id)
    rows = body.get("notes")
    if not isinstance(rows, list) or not rows or len(rows) > MAX_IMPORT:
        raise ApiError("invalid_import", 400)
    contents = [clean_note(row if isinstance(row, dict) else {}) for row in rows]
    image_ids = [i for content in contents for i in _image_ids(content)]
    if len(set(image_ids)) != len(image_ids):
        raise ApiError("invalid_image", 400, "each image can be on one note")
    for image_id in image_ids:
        media.keep(owner_id, workspace_id, image_id)
    now = now_iso()
    new_notes: list[dict[str, Any]] = []
    new_cards: list[dict[str, Any]] = []
    for content in contents:
        note_id = uuid.uuid4().hex
        new_notes.append(
            {
                "ownerId": owner_id,
                "noteKey": f"{prefix(workspace_id, deck_id)}{note_id}",
                "workspaceId": workspace_id,
                "deckId": deck_id,
                "noteId": note_id,
                **_stored(content),
                "addedAt": order_stamp(),
                "createdAt": now,
                "updatedAt": now,
            }
        )
        new_cards += [
            new_card_item(owner_id, workspace_id, deck_id, note_id, t, now)
            for t in templates(content)
        ]
    with notes_table().batch_writer() as batch:
        for item in new_notes:
            batch.put_item(Item=item)
    with cards_table().batch_writer() as batch:
        for c in new_cards:
            batch.put_item(Item=c)
    decks.adjust_card_count(owner_id, workspace_id, deck_id, len(new_cards))
    return {"notes": len(new_notes), "cards": len(new_cards)}
