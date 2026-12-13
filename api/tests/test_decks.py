import json

import pytest
from botocore.exceptions import ClientError

from mochi_api import app, decks, workspaces
from mochi_api.errors import ApiError
from tests.test_workspaces import FakeWorkspaces


class FakeDecks:
    """Enough of a DynamoDB Table for decks.py: items keyed by (ownerId, deckKey)."""

    def __init__(self):
        self.items: dict[tuple[str, str], dict] = {}

    def query(self, KeyConditionExpression, **_):
        owner_cond, prefix_cond = KeyConditionExpression.get_expression()["values"]
        owner = owner_cond.get_expression()["values"][1]
        prefix = prefix_cond.get_expression()["values"][1]
        return {
            "Items": [
                dict(v) for (o, k), v in self.items.items() if o == owner and k.startswith(prefix)
            ]
        }

    def put_item(self, Item, **_):
        self.items[(Item["ownerId"], Item["deckKey"])] = dict(Item)

    def get_item(self, Key):
        item = self.items.get((Key["ownerId"], Key["deckKey"]))
        return {"Item": dict(item)} if item else {}

    def update_item(self, Key, ExpressionAttributeValues, **_):
        item = self.items.get((Key["ownerId"], Key["deckKey"]))
        if item is None:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        if ":name" in ExpressionAttributeValues:
            item["name"] = ExpressionAttributeValues[":name"]
        if ":description" in ExpressionAttributeValues:
            item["description"] = ExpressionAttributeValues[":description"]
        item["updatedAt"] = ExpressionAttributeValues[":now"]
        return {"Attributes": dict(item)}


@pytest.fixture
def tables(monkeypatch):
    ws, dk = FakeWorkspaces(), FakeDecks()
    monkeypatch.setattr(workspaces, "table", lambda: ws)
    monkeypatch.setattr(decks, "table", lambda: dk)
    return ws, dk


def request(method: str, path: str, body=None, sub: str | None = "user-1") -> tuple[int, dict]:
    ctx: dict = {"http": {"method": method, "path": path}}
    if sub:
        ctx["authorizer"] = {"jwt": {"claims": {"sub": sub}}}
    event = {"rawPath": path, "requestContext": ctx}
    if body is not None:
        event["body"] = json.dumps(body)
    res = app.handler(event, None)
    return res["statusCode"], json.loads(res["body"])


def new_workspace(sub="user-1", name="Spanish") -> str:
    return request("POST", "/workspaces", {"name": name}, sub=sub)[1]["workspace"]["id"]


def test_create_list_get_update(tables):
    ws = new_workspace()
    status, body = request(
        "POST", f"/workspaces/{ws}/decks", {"name": "Verbs", "description": " Irregular ones "}
    )
    assert status == 201
    deck = body["deck"]
    assert deck["name"] == "Verbs" and deck["description"] == "Irregular ones"
    assert deck["workspaceId"] == ws and deck["cardCount"] == 0

    request("POST", f"/workspaces/{ws}/decks", {"name": "adjectives"})
    status, body = request("GET", f"/workspaces/{ws}/decks")
    assert status == 200
    assert [d["name"] for d in body["decks"]] == ["adjectives", "Verbs"]  # sorted, ignoring case

    assert request("GET", f"/workspaces/{ws}/decks/{deck['id']}") == (200, {"deck": deck})

    status, body = request(
        "PATCH", f"/workspaces/{ws}/decks/{deck['id']}", {"name": "Verbos", "description": ""}
    )
    assert status == 200
    assert body["deck"]["name"] == "Verbos" and body["deck"]["description"] == ""


def test_decks_stay_in_their_workspace(tables):
    a, b = new_workspace(name="A"), new_workspace(name="B")
    request("POST", f"/workspaces/{a}/decks", {"name": "Only in A"})
    assert request("GET", f"/workspaces/{b}/decks") == (200, {"decks": []})


def test_names_are_unique_per_workspace_ignoring_case(tables):
    a, b = new_workspace(name="A"), new_workspace(name="B")
    request("POST", f"/workspaces/{a}/decks", {"name": "Verbs"})
    assert request("POST", f"/workspaces/{a}/decks", {"name": "  verbs "}) == (
        409,
        {"error": "deck_name_taken"},
    )
    assert request("POST", f"/workspaces/{b}/decks", {"name": "Verbs"})[0] == 201

    other = request("POST", f"/workspaces/{a}/decks", {"name": "Nouns"})[1]["deck"]
    assert request("PATCH", f"/workspaces/{a}/decks/{other['id']}", {"name": "VERBS"})[0] == 409
    # Changing only the case of its own name is fine.
    status, body = request("PATCH", f"/workspaces/{a}/decks/{other['id']}", {"name": "NOUNS"})
    assert status == 200 and body["deck"]["name"] == "NOUNS"


def test_other_users_cannot_reach_decks(tables):
    ws = new_workspace(sub="user-1")
    deck = request("POST", f"/workspaces/{ws}/decks", {"name": "Mine"})[1]["deck"]
    assert request("GET", f"/workspaces/{ws}/decks", sub="user-2")[0] == 404
    assert request("POST", f"/workspaces/{ws}/decks", {"name": "X"}, sub="user-2")[0] == 404
    assert request("GET", f"/workspaces/{ws}/decks/{deck['id']}", sub="user-2")[0] == 404
    path = f"/workspaces/{ws}/decks/{deck['id']}"
    assert request("PATCH", path, {"name": "Hijacked"}, sub="user-2")[0] == 404


def test_cannot_create_in_missing_workspace(tables):
    assert request("POST", f"/workspaces/{'0' * 32}/decks", {"name": "X"}) == (
        404,
        {"error": "workspace_not_found"},
    )


def test_limit(tables, monkeypatch):
    monkeypatch.setattr(decks, "MAX_DECKS", 1)
    ws = new_workspace()
    request("POST", f"/workspaces/{ws}/decks", {"name": "One"})
    assert request("POST", f"/workspaces/{ws}/decks", {"name": "Two"}) == (
        409,
        {"error": "deck_limit"},
    )


@pytest.mark.parametrize(
    "body, code",
    [
        ({"name": ""}, "invalid_deck_name"),
        ({"name": "x" * 101}, "invalid_deck_name"),
        ({"name": "Ok", "description": "x" * 281}, "invalid_description"),
        ({"name": "Ok", "description": 5}, "invalid_description"),
    ],
)
def test_validation(tables, body, code):
    ws = new_workspace()
    assert request("POST", f"/workspaces/{ws}/decks", body) == (400, {"error": code})


def test_description_keeps_line_breaks():
    assert decks.clean_description("line one\nline two") == "line one\nline two"
    with pytest.raises(ApiError):
        decks.clean_description("tab\there")


def test_update_needs_a_change(tables):
    ws = new_workspace()
    deck = request("POST", f"/workspaces/{ws}/decks", {"name": "D"})[1]["deck"]
    assert request("PATCH", f"/workspaces/{ws}/decks/{deck['id']}", {})[0] == 400
