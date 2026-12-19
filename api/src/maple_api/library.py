"""The published Library: decks an admin copied from their own workspace for everyone to add.

Anyone can read it (GET /library, no sign-in). Only members of the user pool's "admins"
group can publish, update or remove a deck: the group comes from the access token's
cognito:groups claim, which API Gateway's authorizer has already verified. Nobody joins
the group from the app; it's managed in Cognito.

A published deck is a copy, keyed by the deck it came from, so publishing the same deck
again updates it. It keeps the cards' text and style; images stay in the admin's workspace.
The Library decks built into the app (src/lib/library.ts) are separate and stay as they are.
"""

from __future__ import annotations

import json
import os
from functools import cache
from typing import Any

from maple_api import decks, notes
from maple_api.accounts import now_iso
from maple_api.errors import ApiError

ADMIN_GROUP = "admins"
TOPICS = ("Languages", "Geography", "Science", "Math", "History", "Technology")
MAX_CARDS = 1000
# A DynamoDB item holds 400 KB; leave room for the other attributes.
MAX_BYTES = 350_000


@cache
def table():
    import boto3

    return boto3.resource("dynamodb").Table(os.environ["LIBRARY_TABLE"])


def groups(claims: dict[str, Any]) -> set[str]:
    """The user's Cognito groups. API Gateway passes a list claim as a string: "[admins other]"."""
    raw = claims.get("cognito:groups")
    if isinstance(raw, list):
        return {str(g) for g in raw}
    if not isinstance(raw, str):
        return set()
    return {g for g in raw.strip("[]").replace(",", " ").split() if g}


def is_admin(claims: dict[str, Any]) -> bool:
    return ADMIN_GROUP in groups(claims)


def public(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": item["deckId"],
        "topic": item["topic"],
        "name": item["name"],
        "description": item.get("description", ""),
        "cards": item.get("cards", []),
        "publishedAt": item.get("publishedAt"),
        "updatedAt": item.get("updatedAt"),
    }


def list_decks(tbl=None) -> list[dict[str, Any]]:
    tbl = tbl or table()
    items: list[dict[str, Any]] = []
    kwargs: dict[str, Any] = {}
    while True:
        page = tbl.scan(**kwargs)
        items += page.get("Items", [])
        if "LastEvaluatedKey" not in page:
            break
        kwargs["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    items.sort(key=lambda i: (TOPICS.index(i["topic"]) if i["topic"] in TOPICS else 99, i["name"]))
    return [public(i) for i in items]


def _cards(owner_id: str, workspace_id: str, deck_id: str) -> tuple[list[list[str]], int]:
    """The deck's cards as [front, back] or [front, back, style], oldest first, and how many
    were left out because a side had only an image."""
    items = notes._query_prefix(
        notes.notes_table(), owner_id, "noteKey", notes.prefix(workspace_id, deck_id)
    )
    items.sort(key=lambda n: n.get("addedAt", n["createdAt"]))
    cards: list[list[str]] = []
    skipped = 0
    for n in items:
        style = n.get("style", "basic")
        front, back = n.get("front", ""), n.get("back", "")
        if not front.strip() or (style == "basic_reversed" and not back.strip()):
            skipped += 1
            continue
        cards.append([front, back] if style == "basic" else [front, back, style])
    return cards, skipped


def publish(owner_id: str, workspace_id: str, deck_id: str, body: dict[str, Any]) -> dict[str, Any]:
    """Copy one of the admin's decks into the Library, or update the copy made before."""
    deck = decks.get_deck(owner_id, workspace_id, deck_id)
    topic = body.get("topic")
    if topic not in TOPICS:
        raise ApiError("invalid_topic", 400)
    name = decks.clean_name(body.get("name", deck["name"]))
    description = decks.clean_description(body.get("description", deck.get("description", "")))
    cards, skipped = _cards(owner_id, workspace_id, deck_id)
    if not cards:
        raise ApiError("nothing_to_publish", 400)
    if len(cards) > MAX_CARDS or len(json.dumps(cards)) > MAX_BYTES:
        raise ApiError("deck_too_large", 400)
    now = now_iso()
    tbl = table()
    before = tbl.get_item(Key={"deckId": deck_id}).get("Item")
    item = {
        "deckId": deck_id,
        "topic": topic,
        "name": name,
        "description": description,
        "cards": cards,
        "publishedBy": owner_id,
        "source": f"{workspace_id}#{deck_id}",
        "publishedAt": before["publishedAt"] if before else now,
        "updatedAt": now,
    }
    tbl.put_item(Item=item)
    return {"deck": public(item), "skipped": skipped, "updated": before is not None}


def unpublish(library_id: str) -> None:
    res = table().delete_item(Key={"deckId": library_id}, ReturnValues="ALL_OLD")
    if "Attributes" not in res:
        raise ApiError("library_deck_not_found", 404)
