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

from mochi_api.accounts import now_iso
from mochi_api.errors import ApiError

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


def public(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": item["workspaceId"],
        "name": item["name"],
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
