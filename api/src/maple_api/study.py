"""Studying a deck: what each card asks, recording answers, and starting over.

Studying runs in the browser, through every card in the deck: cards that need work first,
most-missed first, then the rest shuffled. There is no schedule.

"Needs work": a card whose most recent answer was Again. It clears the next time the card is
answered right. `misses` counts every Again, to rank weak cards. `streak` counts right answers
in a row since the last Again; the browser skips cards with a long streak in some rounds.
Reset clears all three for every card in a deck.

(Cards made before scheduling was removed still carry their old FSRS fields; nothing reads
them any more.)
"""

from __future__ import annotations

from typing import Any

from maple_api import cloze, decks, notes
from maple_api.errors import ApiError


def answer_side(note: dict[str, Any], template: int) -> str:
    """What a card asks the user to recall: the back, the front on a reverse card, or the
    hidden text on a cloze card."""
    if note.get("style") == "cloze":
        return cloze.answer(note["front"], template + 1)
    return note["front"] if template == 1 else note.get("back", "")


def answer(
    owner_id: str, workspace_id: str, deck_id: str, card_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    """Record an answer. {"again": bool} records one; {"again": bool, "undo": true,
    "needsWorkBefore": bool, "streakBefore": int} takes one back. Returns the card's summary
    and what needsWork and streak were before."""
    again = body.get("again")
    if not isinstance(again, bool):
        raise ApiError("invalid_rating", 400)
    undoing = body.get("undo") is True
    decks.deck_item(owner_id, workspace_id, deck_id)
    note_id, template = notes.parse_card_id(card_id)
    key = notes.card_key(workspace_id, deck_id, note_id, template)
    item = notes.cards_table().get_item(Key={"ownerId": owner_id, "cardKey": key}).get("Item")
    if item is None:
        raise ApiError("card_not_found", 404)
    before = bool(item.get("needsWork", False))
    streak_before = int(item.get("streak", 0))

    values: dict[str, Any] = {}
    if undoing:
        restore = body.get("streakBefore", 0)
        if isinstance(restore, bool) or not isinstance(restore, int) or restore < 0:
            raise ApiError("invalid_request", 400, "streakBefore must be a whole number")
        values[":nw"] = bool(body.get("needsWorkBefore", False))
        values[":streak"] = restore
        expr = "SET needsWork = :nw, streak = :streak"
        if again and int(item.get("misses", 0)) > 0:
            expr += " ADD misses :minus"
            values[":minus"] = -1
    else:
        values[":nw"] = again
        values[":streak"] = 0 if again else streak_before + 1
        expr = "SET needsWork = :nw, streak = :streak" + (" ADD misses :one" if again else "")
        if again:
            values[":one"] = 1
    res = notes.cards_table().update_item(
        Key={"ownerId": owner_id, "cardKey": key},
        UpdateExpression=expr,
        ConditionExpression="attribute_exists(cardKey)",
        ExpressionAttributeValues=values,
        ReturnValues="ALL_NEW",
    )
    return {
        "card": notes.public_card(res["Attributes"]),
        "needsWorkBefore": before,
        "streakBefore": streak_before,
    }


def reset(owner_id: str, workspace_id: str, deck_id: str) -> dict[str, Any]:
    """Start the deck fresh: forget which cards need work, how often each was missed and how
    many right answers in a row each has.
    The cards themselves stay. Returns how many cards had something to forget."""
    decks.deck_item(owner_id, workspace_id, deck_id)
    items = notes._query_prefix(
        notes.cards_table(), owner_id, "cardKey", notes.prefix(workspace_id, deck_id)
    )
    changed = [
        i for i in items if i.get("needsWork") or int(i.get("misses", 0)) or int(i.get("streak", 0))
    ]
    for item in changed:
        notes.cards_table().update_item(
            Key={"ownerId": owner_id, "cardKey": item["cardKey"]},
            UpdateExpression="SET needsWork = :no, misses = :zero, streak = :zero",
            ConditionExpression="attribute_exists(cardKey)",
            ExpressionAttributeValues={":no": False, ":zero": 0},
        )
    return {"cleared": len(changed)}
