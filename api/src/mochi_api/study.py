"""Studying a deck: the queue of cards to review now, and FSRS reviews.

Queue, in order:
  1. learning and relearning cards that are due
  2. review cards that are due, weakest first: cards whose last answer was Again ("needs
     work"), then the most-missed, then the least likely to be remembered now
  3. new cards, up to the deck's new cards per day (default 20), counted per local day
  4. learning cards due within LEARN_AHEAD, so a short step doesn't end the session early

The server runs FSRS (open-spaced-repetition `fsrs`, default parameters, 90% desired
retention) and is the only place a card's schedule changes.

"Needs work": a card whose most recent answer, in Study or Practice, was Again. It clears the
next time the card is answered right. `misses` counts every Again, to rank weak cards.
Practice records these without changing the schedule.
"""

from __future__ import annotations

import json
import random
from datetime import UTC, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError
from fsrs import Card, Rating, Scheduler, State

from mochi_api import cloze, decks, notes
from mochi_api.errors import ApiError

CHOICES = 4  # multiple-choice options per card
LEARN_AHEAD = timedelta(minutes=20)
SCHEDULER = Scheduler()


def utc_iso(dt: datetime) -> str:
    """Sortable UTC timestamps for the byDue index: 2026-12-14T09:30:00Z."""
    return dt.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def local_today(tz_name: str | None, now: datetime) -> str:
    """The user's local date, for the new-cards-per-day limit. Unknown zones fall back to UTC."""
    try:
        tz = ZoneInfo(tz_name) if tz_name else UTC
    except (ZoneInfoNotFoundError, ValueError):
        tz = UTC
    return now.astimezone(tz).date().isoformat()


def _query_index(index: str, key_name: str, key_value: str, sort=None, limit=None):
    cond = Key(key_name).eq(key_value)
    if sort is not None:
        cond = cond & sort
    kwargs: dict[str, Any] = {"IndexName": index, "KeyConditionExpression": cond}
    if limit is not None:
        kwargs["Limit"] = limit
    items: list[dict[str, Any]] = []
    while True:
        res = notes.cards_table().query(**kwargs)
        items += res.get("Items", [])
        if limit is not None or "LastEvaluatedKey" not in res:
            return items[:limit] if limit is not None else items
        kwargs["ExclusiveStartKey"] = res["LastEvaluatedKey"]


def intervals(card: Card, now: datetime) -> dict[str, str]:
    """When the card would next be due for each rating (shown on the buttons)."""
    out = {}
    for rating in Rating:
        nxt, _ = Scheduler(enable_fuzzing=False).review_card(
            Card.from_dict(card.to_dict()), rating, now
        )
        out[str(rating.value)] = utc_iso(nxt.due)
    return out


def answer_side(note: dict[str, Any], template: int) -> str:
    """What a card asks the user to recall: the back, the front on a reverse card, or the
    hidden text on a cloze card."""
    if note.get("style") == "cloze":
        return cloze.answer(note["front"], template + 1)
    return note["front"] if template == 1 else note.get("back", "")


def _key(text: str) -> str:
    return " ".join(text.split()).casefold()


def choices(
    owner_id: str,
    workspace_id: str,
    deck_id: str,
    note: dict[str, Any],
    template: int,
    rng: random.Random | None = None,
) -> list[str] | None:
    """Multiple-choice options: the card's answer plus CHOICES - 1 answers from other notes
    in the deck, shuffled. None when the deck doesn't have enough different answers, so
    the card is studied with "Show answer" instead."""
    rng = rng or random.SystemRandom()
    correct = answer_side(note, template)
    if not correct.strip():
        return None
    others = notes._query_prefix(
        notes.notes_table(), owner_id, "noteKey", notes.prefix(workspace_id, deck_id)
    )
    pool: dict[str, str] = {}
    for other in others:
        if other["noteId"] == note["noteId"]:
            continue
        # Options come from cards of the same kind: deletions for cloze, backs or fronts
        # otherwise.
        if note.get("style") == "cloze":
            texts = cloze.all_answers(other["front"]) if other.get("style") == "cloze" else []
        elif other.get("style") == "cloze":
            texts = []
        else:
            texts = [answer_side(other, template)]
        for text in texts:
            if text.strip() and _key(text) != _key(correct):
                pool.setdefault(_key(text), text)
    if len(pool) < CHOICES - 1:
        return None
    picked = rng.sample(sorted(pool.values()), CHOICES - 1) + [correct]
    rng.shuffle(picked)
    return picked


def weakness(item: dict[str, Any], now: datetime) -> tuple[Any, ...]:
    """Sort key putting the weakest cards first."""
    return (
        not item.get("needsWork", False),
        -int(item.get("misses", 0)),
        SCHEDULER.get_card_retrievability(notes.fsrs_card(item), now),
        item.get("due", ""),
    )


def study_state(
    owner_id: str,
    workspace_id: str,
    deck_id: str,
    tz_name: str | None,
    now: datetime | None = None,
    first: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """The counts left and the next card. `first` (a card item) is shown next whatever the
    queue order: after an undo, the card that was undone comes back."""
    now = now or datetime.now(UTC)
    deck = decks.deck_item(owner_id, workspace_id, deck_id)
    partition = notes.deck_partition(owner_id, workspace_id, deck_id)

    reviewed = _query_index(
        "byDue", "dueKey", partition, Key("due").lte(utc_iso(now + LEARN_AHEAD))
    )
    learning_now, review_now, learning_ahead = [], [], []
    for item in reviewed:
        due = item["due"]
        state = notes.fsrs_card(item).state
        if state == State.Review:
            if due <= utc_iso(now):
                review_now.append(item)
        elif due <= utc_iso(now):
            learning_now.append(item)
        else:
            learning_ahead.append(item)

    new_left = max(
        decks.new_per_day(deck) - decks.new_done_today(deck, local_today(tz_name, now)), 0
    )
    new_cards = _query_index("byNew", "newKey", partition, limit=new_left) if new_left else []

    queue = (
        sorted(learning_now, key=lambda i: i["due"])
        + sorted(review_now, key=lambda i: weakness(i, now))
        + new_cards
        + sorted(learning_ahead, key=lambda i: i["due"])
    )
    counts = {
        "new": len(new_cards),
        "learning": len(learning_now) + len(learning_ahead),
        "review": len(review_now),
    }
    if first is not None:
        if not any(i["cardKey"] == first["cardKey"] for i in queue):
            status = notes.card_status(first)
            counts[
                "new" if status == "new" else "review" if status == "review" else "learning"
            ] += 1
        queue = [first] + [i for i in queue if i["cardKey"] != first["cardKey"]]

    next_card = None
    if queue:
        item = queue[0]
        note = notes._note_item(owner_id, workspace_id, deck_id, item["noteId"])
        card = notes.fsrs_card(item)
        next_card = {
            **notes.public_card(item),
            "style": note["style"],
            "fields": {"front": note["front"], "back": note.get("back", "")},
            "tags": list(note.get("tags", [])),
            "intervals": intervals(card, now),
            "choices": choices(owner_id, workspace_id, deck_id, note, int(item["template"])),
        }

    # Nothing to study: when the next learning or review card comes due.
    next_due = None
    if not queue:
        upcoming = _query_index("byDue", "dueKey", partition, Key("due").gt(utc_iso(now)), limit=1)
        next_due = upcoming[0]["due"] if upcoming else None

    return {"counts": counts, "card": next_card, "nextDueAt": next_due, "now": utc_iso(now)}


def review(
    owner_id: str,
    workspace_id: str,
    deck_id: str,
    card_id: str,
    body: dict[str, Any],
    now: datetime | None = None,
) -> dict[str, Any]:
    """Record a rating (1 Again, 2 Hard, 3 Good, 4 Easy), then return the next study state."""
    now = now or datetime.now(UTC)
    rating_value = body.get("rating")
    if rating_value not in (1, 2, 3, 4):
        raise ApiError("invalid_rating", 400)
    duration = body.get("durationMs")
    duration = (
        int(duration) if isinstance(duration, (int, float)) and 0 <= duration < 86_400_000 else None
    )
    tz_name = body.get("tz") if isinstance(body.get("tz"), str) else None

    decks.deck_item(owner_id, workspace_id, deck_id)
    note_id, template = notes.parse_card_id(card_id)
    key = notes.card_key(workspace_id, deck_id, note_id, template)
    res = notes.cards_table().get_item(Key={"ownerId": owner_id, "cardKey": key})
    if "Item" not in res:
        raise ApiError("card_not_found", 404)
    item = res["Item"]
    before = notes.fsrs_card(item)
    was_new = before.last_review is None

    after, log = SCHEDULER.review_card(before, Rating(rating_value), now, duration)
    missed = rating_value == 1
    update = (
        "SET fsrs = :after, dueKey = :dk, due = :due, lastReview = :now, needsWork = :nw"
        " ADD reps :one"
        + (", lapses :one" if before.state == State.Review and missed else "")
        + (", misses :one" if missed else "")
        + (" REMOVE newKey, newOrder" if was_new else "")
    )
    try:
        notes.cards_table().update_item(
            Key={"ownerId": owner_id, "cardKey": key},
            UpdateExpression=update,
            # Two taps (or two tabs) must not review the same state twice.
            ConditionExpression="fsrs = :before",
            ExpressionAttributeValues={
                ":after": json.dumps(after.to_dict()),
                ":before": item["fsrs"],
                ":dk": notes.deck_partition(owner_id, workspace_id, deck_id),
                ":due": utc_iso(after.due),
                ":now": utc_iso(now),
                ":one": 1,
                ":nw": missed,
            },
        )
    except ClientError as err:
        if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise ApiError("card_changed", 409) from err
        raise

    notes.reviews_table().put_item(
        Item={
            "ownerId": owner_id,
            "logKey": f"{key}#{now.astimezone(UTC).isoformat(timespec='microseconds')}",
            "workspaceId": workspace_id,
            "deckId": deck_id,
            "noteId": note_id,
            "template": template,
            "rating": rating_value,
            "reviewedAt": utc_iso(now),
            **({"durationMs": duration} if duration is not None else {}),
            # Everything undo needs to put the card back as it was.
            "fsrsBefore": item["fsrs"],
            "fsrsAfter": json.dumps(after.to_dict()),
            "lapsed": before.state == State.Review and missed,
            "missed": missed,
            "needsWorkBefore": bool(item.get("needsWork", False)),
            **({"newOrder": item["newOrder"]} if was_new and "newOrder" in item else {}),
            **({"lastReviewBefore": item["lastReview"]} if "lastReview" in item else {}),
            **({"newDay": local_today(tz_name, now)} if was_new else {}),
            "stateBefore": int(before.state),
            "stateAfter": int(after.state),
            "dueAfter": utc_iso(after.due),
            "fsrsLog": json.dumps(log.to_dict()),
        }
    )
    if was_new:
        decks.count_new_started(owner_id, workspace_id, deck_id, local_today(tz_name, now))

    return study_state(owner_id, workspace_id, deck_id, tz_name, now)


def undo(
    owner_id: str,
    workspace_id: str,
    deck_id: str,
    card_id: str,
    body: dict[str, Any],
    now: datetime | None = None,
) -> dict[str, Any]:
    """Take back a card's latest review: restore its schedule, delete the log entry, and
    return the study state with that card next. Refused (409 undo_unavailable) when the
    card changed since, or when the review predates undo support."""
    now = now or datetime.now(UTC)
    tz_name = body.get("tz") if isinstance(body.get("tz"), str) else None
    decks.deck_item(owner_id, workspace_id, deck_id)
    note_id, template = notes.parse_card_id(card_id)
    key = notes.card_key(workspace_id, deck_id, note_id, template)

    res = notes.reviews_table().query(
        KeyConditionExpression=Key("ownerId").eq(owner_id) & Key("logKey").begins_with(key + "#"),
        ScanIndexForward=False,
        Limit=1,
    )
    logs = res.get("Items", [])
    if not logs or "fsrsBefore" not in logs[0]:
        raise ApiError("undo_unavailable", 409)
    log = logs[0]

    before = Card.from_dict(json.loads(log["fsrsBefore"]))
    was_new = before.last_review is None
    values: dict[str, Any] = {
        ":before": log["fsrsBefore"],
        ":after": log["fsrsAfter"],
        ":one": 1,
    }
    sets = ["fsrs = :before"]
    removes: list[str] = []
    adds = ["reps :minus"]
    values[":minus"] = -1
    if log.get("lapsed"):
        adds.append("lapses :minus")
    if log.get("missed"):
        adds.append("misses :minus")
    if "needsWorkBefore" in log:
        sets.append("needsWork = :nwb")
        values[":nwb"] = bool(log["needsWorkBefore"])
    if was_new:
        # Back to a new card: out of the due index, into the new-card index.
        removes += ["dueKey", "due", "lastReview"]
        sets += ["newKey = :nk", "newOrder = :no"]
        values[":nk"] = notes.deck_partition(owner_id, workspace_id, deck_id)
        values[":no"] = log.get("newOrder") or f"{template}#{notes.order_stamp()}#{note_id}"
    else:
        sets.append("due = :due")
        values[":due"] = utc_iso(before.due)
        if "lastReviewBefore" in log:
            sets.append("lastReview = :lr")
            values[":lr"] = log["lastReviewBefore"]
    expr = "SET " + ", ".join(sets) + " ADD " + ", ".join(adds)
    if removes:
        expr += " REMOVE " + ", ".join(removes)
    values.pop(":one")
    try:
        res = notes.cards_table().update_item(
            Key={"ownerId": owner_id, "cardKey": key},
            UpdateExpression=expr,
            # Only if nothing has happened to the card since that review.
            ConditionExpression="fsrs = :after",
            ExpressionAttributeValues=values,
            ReturnValues="ALL_NEW",
        )
    except ClientError as err:
        if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise ApiError("undo_unavailable", 409) from err
        raise

    notes.reviews_table().delete_item(Key={"ownerId": owner_id, "logKey": log["logKey"]})
    if was_new and log.get("newDay"):
        decks.uncount_new_started(owner_id, workspace_id, deck_id, log["newDay"])
    return study_state(owner_id, workspace_id, deck_id, tz_name, now, first=res["Attributes"])


def new_card_item(owner_id: str, workspace_id: str, deck_id: str, card_id: str | None):
    """The card to show first when opening study right after adding it: only a card of this
    deck that hasn't been studied yet. Anything else (a bad ID, a card already reviewed in
    another tab) is ignored, and the queue goes in its usual order."""
    if not card_id:
        return None
    try:
        note_id, template = notes.parse_card_id(card_id)
    except ApiError:
        return None
    key = notes.card_key(workspace_id, deck_id, note_id, template)
    item = notes.cards_table().get_item(Key={"ownerId": owner_id, "cardKey": key}).get("Item")
    if item is None or notes.card_status(item) != "new":
        return None
    return item


def practice(
    owner_id: str, workspace_id: str, deck_id: str, card_id: str, body: dict[str, Any]
) -> dict[str, Any]:
    """Record a Practice answer for "needs work" without touching the schedule.
    {"again": bool} records an answer; {"again": bool, "undo": true, "needsWorkBefore": bool}
    takes one back. Returns the card's summary and what needsWork was before."""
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

    values: dict[str, Any] = {}
    if undoing:
        values[":nw"] = bool(body.get("needsWorkBefore", False))
        expr = "SET needsWork = :nw"
        if again and int(item.get("misses", 0)) > 0:
            expr += " ADD misses :minus"
            values[":minus"] = -1
    else:
        values[":nw"] = again
        expr = "SET needsWork = :nw" + (" ADD misses :one" if again else "")
        if again:
            values[":one"] = 1
    res = notes.cards_table().update_item(
        Key={"ownerId": owner_id, "cardKey": key},
        UpdateExpression=expr,
        ConditionExpression="attribute_exists(cardKey)",
        ExpressionAttributeValues=values,
        ReturnValues="ALL_NEW",
    )
    return {"card": notes.public_card(res["Attributes"]), "needsWorkBefore": before}
