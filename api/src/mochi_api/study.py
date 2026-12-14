"""Studying a deck: the queue of cards to review now, and FSRS reviews.

Queue, in order:
  1. learning and relearning cards that are due
  2. review cards that are due (oldest first)
  3. new cards, up to NEW_PER_DAY started per deck per local day (in the order added)
  4. learning cards due within LEARN_AHEAD, so a short step doesn't end the session early

The server runs FSRS (open-spaced-repetition `fsrs`, default parameters, 90% desired
retention) and is the only place a card's schedule changes.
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

from mochi_api import decks, notes
from mochi_api.errors import ApiError

NEW_PER_DAY = 20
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
    """What a card asks the user to recall: the back, or the front on a reverse card."""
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
        text = answer_side(other, template)
        if text.strip() and _key(text) != _key(correct):
            pool.setdefault(_key(text), text)
    if len(pool) < CHOICES - 1:
        return None
    picked = rng.sample(sorted(pool.values()), CHOICES - 1) + [correct]
    rng.shuffle(picked)
    return picked


def study_state(
    owner_id: str, workspace_id: str, deck_id: str, tz_name: str | None, now: datetime | None = None
) -> dict[str, Any]:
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

    new_left = max(NEW_PER_DAY - decks.new_done_today(deck, local_today(tz_name, now)), 0)
    new_cards = _query_index("byNew", "newKey", partition, limit=new_left) if new_left else []

    queue = (
        sorted(learning_now, key=lambda i: i["due"])
        + sorted(review_now, key=lambda i: i["due"])
        + new_cards
        + sorted(learning_ahead, key=lambda i: i["due"])
    )
    counts = {
        "new": len(new_cards),
        "learning": len(learning_now) + len(learning_ahead),
        "review": len(review_now),
    }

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
    update = (
        "SET fsrs = :after, dueKey = :dk, due = :due, lastReview = :now ADD reps :one"
        + (", lapses :one" if before.state == State.Review and rating_value == 1 else "")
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
            "stateBefore": int(before.state),
            "stateAfter": int(after.state),
            "dueAfter": utc_iso(after.due),
            "fsrsLog": json.dumps(log.to_dict()),
        }
    )
    if was_new:
        decks.count_new_started(owner_id, workspace_id, deck_id, local_today(tz_name, now))

    return study_state(owner_id, workspace_id, deck_id, tz_name, now)
