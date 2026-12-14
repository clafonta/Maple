"""Decks inside a workspace.

DynamoDB table keyed by (ownerId, deckKey), where deckKey is "<workspaceId>#<deckId>", so one
query by owner and key prefix lists a workspace's decks, and every read is scoped to the
signed-in user. Decks are flat within a workspace: per docs/anki-interop.md §3.1 an Anki
top-level deck maps to a workspace and its sub-decks to decks, so names are unique within a
workspace (ignoring case) for imports to match.
"""

from __future__ import annotations

import os
import re
import uuid
from functools import cache
from typing import Any

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from mochi_api import workspaces
from mochi_api.accounts import now_iso
from mochi_api.errors import ApiError

MAX_DECKS = 200
MAX_NAME = 100
MAX_DESCRIPTION = 280
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
_ID = re.compile(r"^[0-9a-f]{32}$")


@cache
def table():
    import boto3

    return boto3.resource("dynamodb").Table(os.environ["DECKS_TABLE"])


def clean_name(raw: Any) -> str:
    if not isinstance(raw, str):
        raise ApiError("invalid_deck_name", 400)
    name = " ".join(raw.split())
    if not name or len(name) > MAX_NAME or _CONTROL.search(name):
        raise ApiError("invalid_deck_name", 400)
    return name


def clean_description(raw: Any) -> str:
    if raw is None:
        return ""
    if not isinstance(raw, str):
        raise ApiError("invalid_description", 400)
    text = raw.strip()
    if len(text) > MAX_DESCRIPTION or re.search(r"[\x00-\x09\x0b-\x1f\x7f]", text):
        raise ApiError("invalid_description", 400)
    return text


def deck_key(workspace_id: str, deck_id: str) -> str:
    return f"{workspace_id}#{deck_id}"


DEFAULT_NEW_PER_DAY = 20
MAX_NEW_PER_DAY = 9999


def new_per_day(item: dict[str, Any]) -> int:
    """How many new cards this deck introduces per day (Anki's default is 20 too)."""
    return int(item.get("newPerDay", DEFAULT_NEW_PER_DAY))


def clean_new_per_day(raw: Any) -> int:
    # bool is an int in Python; true/false isn't a number of cards.
    if isinstance(raw, bool) or not isinstance(raw, int) or not 0 <= raw <= MAX_NEW_PER_DAY:
        raise ApiError("invalid_new_per_day", 400)
    return raw


def public(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": item["deckId"],
        "workspaceId": item["workspaceId"],
        "name": item["name"],
        "description": item.get("description", ""),
        "cardCount": max(int(item.get("cardCount", 0)), 0),
        "newPerDay": new_per_day(item),
        "createdAt": item["createdAt"],
        "updatedAt": item.get("updatedAt", item["createdAt"]),
    }


def _in_workspace(owner_id: str, workspace_id: str, tbl) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    kwargs: dict[str, Any] = {
        "KeyConditionExpression": Key("ownerId").eq(owner_id)
        & Key("deckKey").begins_with(f"{workspace_id}#")
    }
    while True:
        res = tbl.query(**kwargs)
        items += res.get("Items", [])
        if "LastEvaluatedKey" not in res:
            return items
        kwargs["ExclusiveStartKey"] = res["LastEvaluatedKey"]


def _name_taken(items: list[dict[str, Any]], name: str, except_deck: str | None = None) -> bool:
    folded = name.casefold()
    return any(i["name"].casefold() == folded and i["deckId"] != except_deck for i in items)


def list_decks(owner_id: str, workspace_id: str, tbl=None, ws_tbl=None) -> list[dict[str, Any]]:
    """The workspace's decks, sorted by name. 404 if the workspace isn't the owner's."""
    workspaces.get_workspace(owner_id, workspace_id, ws_tbl)
    items = _in_workspace(owner_id, workspace_id, tbl or table())
    return [public(i) for i in sorted(items, key=lambda i: i["name"].casefold())]


def create_deck(
    owner_id: str, workspace_id: str, body: dict[str, Any], tbl=None, ws_tbl=None
) -> dict[str, Any]:
    tbl = tbl or table()
    workspaces.get_workspace(owner_id, workspace_id, ws_tbl)
    name = clean_name(body.get("name"))
    description = clean_description(body.get("description"))
    existing = _in_workspace(owner_id, workspace_id, tbl)
    if len(existing) >= MAX_DECKS:
        raise ApiError("deck_limit", 409)
    if _name_taken(existing, name):
        raise ApiError("deck_name_taken", 409)
    now = now_iso()
    deck_id = uuid.uuid4().hex
    item = {
        "ownerId": owner_id,
        "deckKey": deck_key(workspace_id, deck_id),
        "workspaceId": workspace_id,
        "deckId": deck_id,
        "name": name,
        "description": description,
        "cardCount": 0,
        "createdAt": now,
        "updatedAt": now,
    }
    tbl.put_item(Item=item, ConditionExpression="attribute_not_exists(deckKey)")
    return public(item)


def get_deck(owner_id: str, workspace_id: str, deck_id: str, tbl=None) -> dict[str, Any]:
    tbl = tbl or table()
    workspaces.valid_id(workspace_id)
    if not _ID.match(deck_id):
        raise ApiError("deck_not_found", 404)
    res = tbl.get_item(Key={"ownerId": owner_id, "deckKey": deck_key(workspace_id, deck_id)})
    if "Item" not in res:
        raise ApiError("deck_not_found", 404)
    return public(res["Item"])


def update_deck(
    owner_id: str, workspace_id: str, deck_id: str, body: dict[str, Any], tbl=None
) -> dict[str, Any]:
    """Change a deck's name, description and/or new cards per day."""
    tbl = tbl or table()
    current = get_deck(owner_id, workspace_id, deck_id, tbl)
    sets, values = ["updatedAt = :now"], {":now": now_iso()}
    names: dict[str, str] = {}
    if "name" in body:
        name = clean_name(body["name"])
        if name.casefold() != current["name"].casefold() and _name_taken(
            _in_workspace(owner_id, workspace_id, tbl), name, except_deck=deck_id
        ):
            raise ApiError("deck_name_taken", 409)
        sets.append("#n = :name")
        values[":name"] = name
        names["#n"] = "name"
    if "description" in body:
        sets.append("description = :description")
        values[":description"] = clean_description(body["description"])
    if "newPerDay" in body:
        sets.append("newPerDay = :npd")
        values[":npd"] = clean_new_per_day(body["newPerDay"])
    if len(sets) == 1:
        raise ApiError("invalid_request", 400, "nothing to change")
    try:
        res = tbl.update_item(
            Key={"ownerId": owner_id, "deckKey": deck_key(workspace_id, deck_id)},
            UpdateExpression="SET " + ", ".join(sets),
            ConditionExpression="attribute_exists(deckKey)",
            ExpressionAttributeValues=values,
            **({"ExpressionAttributeNames": names} if names else {}),
            ReturnValues="ALL_NEW",
        )
    except ClientError as err:
        if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise ApiError("deck_not_found", 404) from err
        raise
    return public(res["Attributes"])


def deck_item(owner_id: str, workspace_id: str, deck_id: str, tbl=None) -> dict[str, Any]:
    """The stored deck (with its counters); 404 if it isn't the owner's."""
    tbl = tbl or table()
    workspaces.valid_id(workspace_id)
    if not _ID.match(deck_id):
        raise ApiError("deck_not_found", 404)
    res = tbl.get_item(Key={"ownerId": owner_id, "deckKey": deck_key(workspace_id, deck_id)})
    if "Item" not in res:
        raise ApiError("deck_not_found", 404)
    return res["Item"]


def adjust_card_count(owner_id: str, workspace_id: str, deck_id: str, delta: int, tbl=None):
    if delta:
        (tbl or table()).update_item(
            Key={"ownerId": owner_id, "deckKey": deck_key(workspace_id, deck_id)},
            UpdateExpression="ADD cardCount :d",
            ExpressionAttributeValues={":d": delta},
        )


def new_done_today(item: dict[str, Any], today: str) -> int:
    """New cards started today in this deck (the counter resets each local day)."""
    return int(item.get("newDone", 0)) if item.get("newDay") == today else 0


def count_new_started(owner_id: str, workspace_id: str, deck_id: str, today: str, tbl=None):
    """Record that a new card was reviewed for the first time today."""
    tbl = tbl or table()
    key = {"ownerId": owner_id, "deckKey": deck_key(workspace_id, deck_id)}
    try:
        tbl.update_item(
            Key=key,
            UpdateExpression="ADD newDone :one",
            ConditionExpression="newDay = :today",
            ExpressionAttributeValues={":one": 1, ":today": today},
        )
    except ClientError as err:
        if err.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
        tbl.update_item(
            Key=key,
            UpdateExpression="SET newDay = :today, newDone = :one",
            ExpressionAttributeValues={":one": 1, ":today": today},
        )


def uncount_new_started(owner_id: str, workspace_id: str, deck_id: str, day: str, tbl=None):
    """Undo of a new card's first review: give back one of that day's new cards."""
    try:
        (tbl or table()).update_item(
            Key={"ownerId": owner_id, "deckKey": deck_key(workspace_id, deck_id)},
            UpdateExpression="ADD newDone :minus",
            ConditionExpression="newDay = :day AND newDone > :zero",
            ExpressionAttributeValues={":minus": -1, ":day": day, ":zero": 0},
        )
    except ClientError as err:
        if err.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
