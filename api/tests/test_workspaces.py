import json

import pytest
from botocore.exceptions import ClientError

from mochi_api import app, workspaces
from mochi_api.errors import ApiError


class FakeWorkspaces:
    """Enough of a DynamoDB Table for workspaces.py: items keyed by (ownerId, workspaceId)."""

    def __init__(self):
        self.items: dict[tuple[str, str], dict] = {}

    def query(self, KeyConditionExpression, **_):
        owner = KeyConditionExpression.get_expression()["values"][1]
        return {"Items": [dict(v) for (o, _), v in self.items.items() if o == owner]}

    def put_item(self, Item, **_):
        self.items[(Item["ownerId"], Item["workspaceId"])] = dict(Item)

    def get_item(self, Key):
        item = self.items.get((Key["ownerId"], Key["workspaceId"]))
        return {"Item": dict(item)} if item else {}

    def update_item(self, Key, ExpressionAttributeValues, **_):
        item = self.items.get((Key["ownerId"], Key["workspaceId"]))
        if item is None:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        if ":name" in ExpressionAttributeValues:
            item["name"] = ExpressionAttributeValues[":name"]
        if ":r" in ExpressionAttributeValues:
            item["repetition"] = dict(ExpressionAttributeValues[":r"])
        item["updatedAt"] = ExpressionAttributeValues[":now"]
        return {"Attributes": dict(item)}


@pytest.fixture
def tbl(monkeypatch):
    fake = FakeWorkspaces()
    monkeypatch.setattr(workspaces, "table", lambda: fake)
    return fake


def request(method: str, path: str, body=None, sub: str | None = "user-1") -> tuple[int, dict]:
    ctx: dict = {"http": {"method": method, "path": path}}
    if sub:
        ctx["authorizer"] = {"jwt": {"claims": {"sub": sub}}}
    event = {"rawPath": path, "requestContext": ctx}
    if body is not None:
        event["body"] = json.dumps(body)
    res = app.handler(event, None)
    return res["statusCode"], json.loads(res["body"])


@pytest.mark.parametrize(
    "raw, expected",
    [("  My   deck room ", "My deck room"), ("Spanish 🇪🇸", "Spanish 🇪🇸"), ("x" * 60, "x" * 60)],
)
def test_clean_name(raw, expected):
    assert workspaces.clean_name(raw) == expected


@pytest.mark.parametrize("raw", ["", "   ", "x" * 61, "bad\x00name", None, 42])
def test_clean_name_rejects(raw):
    with pytest.raises(ApiError) as exc:
        workspaces.clean_name(raw)
    assert exc.value.code == "invalid_name"


def test_create_list_get_rename(tbl):
    status, body = request("POST", "/workspaces", {"name": "Spanish"})
    assert status == 201
    ws = body["workspace"]
    assert ws["name"] == "Spanish" and len(ws["id"]) == 32

    request("POST", "/workspaces", {"name": "Biology"})
    status, body = request("GET", "/workspaces")
    assert status == 200
    assert [w["name"] for w in body["workspaces"]] == ["Spanish", "Biology"]

    assert request("GET", f"/workspaces/{ws['id']}") == (200, {"workspace": ws})

    status, body = request("PATCH", f"/workspaces/{ws['id']}", {"name": "Español"})
    assert status == 200 and body["workspace"]["name"] == "Español"


def test_users_only_see_their_own(tbl):
    _, body = request("POST", "/workspaces", {"name": "Mine"}, sub="user-1")
    ws_id = body["workspace"]["id"]
    assert request("GET", "/workspaces", sub="user-2") == (200, {"workspaces": []})
    assert request("GET", f"/workspaces/{ws_id}", sub="user-2")[0] == 404
    assert request("PATCH", f"/workspaces/{ws_id}", {"name": "Hijacked"}, sub="user-2")[0] == 404
    assert tbl.items[("user-1", ws_id)]["name"] == "Mine"


def test_limit(tbl, monkeypatch):
    monkeypatch.setattr(workspaces, "MAX_WORKSPACES", 2)
    request("POST", "/workspaces", {"name": "One"})
    request("POST", "/workspaces", {"name": "Two"})
    assert request("POST", "/workspaces", {"name": "Three"}) == (409, {"error": "workspace_limit"})


def test_bad_name_and_unknown_ids(tbl):
    assert request("POST", "/workspaces", {"name": " "}) == (400, {"error": "invalid_name"})
    assert request("GET", "/workspaces/not-an-id")[0] == 404
    assert request("GET", "/workspaces/" + "0" * 32)[0] == 404


def test_needs_a_signed_in_user(tbl):
    assert request("GET", "/workspaces", sub=None) == (401, {"error": "unauthorized"})


DEFAULTS = {"againGap": 3, "knownStreak": 3, "knownRarest": 5}


def test_repetition_defaults_then_saved_for_one_workspace(tbl):
    a = request("POST", "/workspaces", {"name": "Spanish"})[1]["workspace"]
    b = request("POST", "/workspaces", {"name": "Biology"})[1]["workspace"]
    assert a["repetition"] == DEFAULTS
    settings = {"againGap": 5, "knownStreak": 4, "knownRarest": 1}
    status, body = request("PUT", f"/workspaces/{a['id']}/repetition", settings)
    assert status == 200 and body["updated"] == 1
    assert body["workspace"]["repetition"] == settings
    assert request("GET", f"/workspaces/{a['id']}")[1]["workspace"]["repetition"] == settings
    assert request("GET", f"/workspaces/{b['id']}")[1]["workspace"]["repetition"] == DEFAULTS


def test_repetition_for_every_workspace_only_touches_the_owners(tbl):
    a = request("POST", "/workspaces", {"name": "Spanish"})[1]["workspace"]
    b = request("POST", "/workspaces", {"name": "Biology"})[1]["workspace"]
    other = request("POST", "/workspaces", {"name": "Theirs"}, sub="user-2")[1]["workspace"]
    settings = {"againGap": 1, "knownStreak": 10, "knownRarest": 10, "everyWorkspace": True}
    status, body = request("PUT", f"/workspaces/{a['id']}/repetition", settings)
    assert status == 200 and body["updated"] == 2
    want = {"againGap": 1, "knownStreak": 10, "knownRarest": 10}
    assert request("GET", f"/workspaces/{b['id']}")[1]["workspace"]["repetition"] == want
    theirs = request("GET", f"/workspaces/{other['id']}", sub="user-2")[1]["workspace"]
    assert theirs["repetition"] == DEFAULTS


@pytest.mark.parametrize(
    "body",
    [
        {"againGap": 0, "knownStreak": 3, "knownRarest": 5},
        {"againGap": 3, "knownStreak": 1, "knownRarest": 5},
        {"againGap": 3, "knownStreak": 3, "knownRarest": 11},
        {"againGap": 3.5, "knownStreak": 3, "knownRarest": 5},
        {"againGap": True, "knownStreak": 3, "knownRarest": 5},
        {"againGap": 3, "knownStreak": 3},
    ],
)
def test_repetition_rejects_bad_values(tbl, body):
    ws = request("POST", "/workspaces", {"name": "Spanish"})[1]["workspace"]
    status, err = request("PUT", f"/workspaces/{ws['id']}/repetition", body)
    assert status == 400 and err["error"] == "invalid_repetition"


def test_repetition_needs_an_existing_own_workspace(tbl):
    ws = request("POST", "/workspaces", {"name": "Spanish"})[1]["workspace"]
    body = dict(DEFAULTS)
    assert request("PUT", f"/workspaces/{ws['id']}/repetition", body, sub="user-2")[0] == 404
    assert request("PUT", f"/workspaces/{'0' * 32}/repetition", body)[0] == 404
