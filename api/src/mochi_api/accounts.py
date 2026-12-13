"""Mochi accounts in DynamoDB, keyed by the Cognito user's sub."""

from __future__ import annotations

import os
from datetime import UTC, datetime
from functools import cache
from typing import Any


@cache
def table():
    import boto3

    return boto3.resource("dynamodb").Table(os.environ["ACCOUNTS_TABLE"])


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def public(item: dict[str, Any]) -> dict[str, Any]:
    """The account fields the app sees."""
    return {
        "userId": item["userId"],
        "phone": item.get("phone"),
        "createdAt": item.get("createdAt"),
        "lastSignInAt": item.get("lastSignInAt"),
    }


def record_sign_in(user_id: str, phone: str, tbl=None) -> dict[str, Any]:
    """Create the account on first sign-in; on later ones, update the phone and sign-in time."""
    tbl = tbl or table()
    now = now_iso()
    res = tbl.update_item(
        Key={"userId": user_id},
        UpdateExpression=(
            "SET phone = :phone, lastSignInAt = :now, createdAt = if_not_exists(createdAt, :now)"
        ),
        ExpressionAttributeValues={":phone": phone, ":now": now},
        ReturnValues="ALL_NEW",
    )
    return public(res["Attributes"])


def get_account(user_id: str, tbl=None) -> dict[str, Any] | None:
    tbl = tbl or table()
    item = tbl.get_item(Key={"userId": user_id}).get("Item")
    return public(item) if item else None
