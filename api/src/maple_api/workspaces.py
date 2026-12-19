"""Workspaces: each user (phone number) owns one or more, where their decks will live.

DynamoDB table keyed by (ownerId, workspaceId); ownerId is the Cognito user's sub, taken
from the verified access token, so a user can only ever read or change their own.
"""

from __future__ import annotations

import os
import re
import uuid
from datetime import UTC, datetime
from functools import cache
from typing import Any

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from maple_api.accounts import now_iso
from maple_api.errors import ApiError

MAX_WORKSPACES = 25
MAX_NAME = 60
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
_ID = re.compile(r"^[0-9a-f]{32}$")


@cache
def table():
    import boto3

    return boto3.resource("dynamodb").Table(os.environ["WORKSPACES_TABLE"])


def clean_name(raw: Any) -> str:
    """Trim and collapse whitespace; 1 to 60 characters, no control characters."""
    if not isinstance(raw, str):
        raise ApiError("invalid_name", 400)
    name = " ".join(raw.split())
    if not name or len(name) > MAX_NAME or _CONTROL.search(name):
        raise ApiError("invalid_name", 400)
    return name


def valid_id(workspace_id: str) -> str:
    if not _ID.match(workspace_id):
        raise ApiError("workspace_not_found", 404)
    return workspace_id


# ------------------------------------------------------------------ repetition
# How Study brings cards back, per workspace (the browser applies them; see src/lib/study.ts):
#   againGap     "Again" puts a card back this many cards later
#   knownStreak  right answers in a row before a card counts as known
#   knownRarest  a known card still shows at least 1 round in this many (1 = every round)
REPETITION_DEFAULTS = {"againGap": 3, "knownStreak": 3, "knownRarest": 5}
REPETITION_RANGES = {"againGap": (1, 10), "knownStreak": (2, 10), "knownRarest": (1, 10)}


def repetition(item: dict[str, Any]) -> dict[str, int]:
    """The workspace's settings, with the defaults for any it hasn't saved."""
    saved = item.get("repetition") or {}
    return {k: int(saved.get(k, d)) for k, d in REPETITION_DEFAULTS.items()}


def clean_repetition(body: Any) -> dict[str, int]:
    """All three settings, whole numbers within their ranges."""
    if not isinstance(body, dict):
        raise ApiError("invalid_repetition", 400)
    out: dict[str, int] = {}
    for k, (low, high) in REPETITION_RANGES.items():
        v = body.get(k)
        if isinstance(v, bool) or not isinstance(v, int) or not low <= v <= high:
            raise ApiError("invalid_repetition", 400, f"{k} must be a whole number {low}-{high}")
        out[k] = v
    return out


def set_repetition(
    owner_id: str, workspace_id: str, body: Any, tbl=None
) -> tuple[dict[str, Any], int]:
    """Save the settings for this workspace or, with "everyWorkspace": true, for all of the
    owner's workspaces. Returns this workspace and how many were updated."""
    tbl = tbl or table()
    settings = clean_repetition(body)
    get_workspace(owner_id, workspace_id, tbl)  # 404 for someone else's or a missing one
    every = isinstance(body, dict) and body.get("everyWorkspace") is True
    ids = [i["workspaceId"] for i in _all(owner_id, tbl)] if every else [workspace_id]
    now = now_iso()
    updated: dict[str, Any] = {}
    for ws in ids:
        try:
            res = tbl.update_item(
                Key={"ownerId": owner_id, "workspaceId": ws},
                UpdateExpression="SET repetition = :r, updatedAt = :now",
                ConditionExpression="attribute_exists(workspaceId)",
                ExpressionAttributeValues={":r": settings, ":now": now},
                ReturnValues="ALL_NEW",
            )
        except ClientError as err:
            # Deleted meanwhile (another tab): skip it, unless it's the one asked for.
            if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
                if ws == workspace_id:
                    raise ApiError("workspace_not_found", 404) from err
                continue
            raise
        updated[ws] = res["Attributes"]
    return public(updated[workspace_id]), len(updated)


def public(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": item["workspaceId"],
        "name": item["name"],
        "repetition": repetition(item),
        "createdAt": item["createdAt"],
        "updatedAt": item.get("updatedAt", item["createdAt"]),
    }


def _all(owner_id: str, tbl) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []
    kwargs: dict[str, Any] = {"KeyConditionExpression": Key("ownerId").eq(owner_id)}
    while True:
        res = tbl.query(**kwargs)
        items += res.get("Items", [])
        if "LastEvaluatedKey" not in res:
            return items
        kwargs["ExclusiveStartKey"] = res["LastEvaluatedKey"]


def list_workspaces(owner_id: str, tbl=None) -> list[dict[str, Any]]:
    """The owner's workspaces, oldest first; addedAt orders those made in the same second."""
    items = _all(owner_id, tbl or table())
    return [public(i) for i in sorted(items, key=lambda i: (i["createdAt"], i.get("addedAt", "")))]


def create_workspace(owner_id: str, name: Any, tbl=None) -> dict[str, Any]:
    tbl = tbl or table()
    name = clean_name(name)
    if len(_all(owner_id, tbl)) >= MAX_WORKSPACES:
        raise ApiError("workspace_limit", 409)
    now = now_iso()
    item = {
        "ownerId": owner_id,
        "workspaceId": uuid.uuid4().hex,
        "name": name,
        "createdAt": now,
        "updatedAt": now,
        # Microseconds, so workspaces made in the same second keep their order.
        "addedAt": datetime.now(UTC).isoformat(timespec="microseconds"),
    }
    tbl.put_item(Item=item, ConditionExpression="attribute_not_exists(workspaceId)")
    return public(item)


def get_workspace(owner_id: str, workspace_id: str, tbl=None) -> dict[str, Any]:
    tbl = tbl or table()
    res = tbl.get_item(Key={"ownerId": owner_id, "workspaceId": valid_id(workspace_id)})
    if "Item" not in res:
        raise ApiError("workspace_not_found", 404)
    return public(res["Item"])


def rename_workspace(owner_id: str, workspace_id: str, name: Any, tbl=None) -> dict[str, Any]:
    tbl = tbl or table()
    name = clean_name(name)
    try:
        res = tbl.update_item(
            Key={"ownerId": owner_id, "workspaceId": valid_id(workspace_id)},
            UpdateExpression="SET #n = :name, updatedAt = :now",
            ConditionExpression="attribute_exists(workspaceId)",
            ExpressionAttributeNames={"#n": "name"},
            ExpressionAttributeValues={":name": name, ":now": now_iso()},
            ReturnValues="ALL_NEW",
        )
    except ClientError as err:
        if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise ApiError("workspace_not_found", 404) from err
        raise
    return public(res["Attributes"])
