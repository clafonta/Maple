import json

import pytest

from maple_api import accounts, app, auth
from tests.test_auth import fake_id_token

PHONE = "+14155550134"


def post(path: str, body) -> dict:
    return {
        "rawPath": path,
        "requestContext": {"http": {"method": "POST", "path": path}},
        "body": json.dumps(body),
    }


def call(event) -> tuple[int, dict]:
    res = app.handler(event, None)
    return res["statusCode"], json.loads(res["body"])


def test_start_rejects_non_us_number():
    assert call(post("/auth/start", {"phone": "+44 20 7946 0958"})) == (
        400,
        {"error": "invalid_phone"},
    )


def test_start_normalizes_phone(monkeypatch):
    seen = {}
    monkeypatch.setattr(
        auth, "start", lambda phone: seen.setdefault("phone", phone) and {"flow": "signup"}
    )
    status, body = call(post("/auth/start", {"phone": "(415) 555-0134"}))
    assert status == 200
    assert body == {"flow": "signup", "phone": PHONE}
    assert seen["phone"] == PHONE


def test_start_maps_auth_errors(monkeypatch):
    def boom(phone):
        raise auth.AuthError("too_many_requests", 429)

    monkeypatch.setattr(auth, "start", boom)
    assert call(post("/auth/start", {"phone": PHONE})) == (429, {"error": "too_many_requests"})


def test_bad_json_is_400():
    event = post("/auth/start", {}) | {"body": "{not json"}
    assert call(event) == (400, {"error": "invalid_request"})


def test_verify_returns_tokens_and_records_account(monkeypatch):
    tokens = {
        "accessToken": "at",
        "idToken": fake_id_token({"sub": "user-1", "phone_number": PHONE}),
        "refreshToken": "rt",
        "expiresIn": 3600,
    }
    monkeypatch.setattr(auth, "verify", lambda phone, code, flow, session: tokens)
    recorded = {}

    def record(user_id, phone):
        recorded.update(userId=user_id, phone=phone)
        return {"userId": user_id, "phone": phone, "createdAt": "t", "lastSignInAt": "t"}

    monkeypatch.setattr(accounts, "record_sign_in", record)
    status, body = call(post("/auth/verify", {"phone": PHONE, "code": "123456", "flow": "signup"}))
    assert status == 200
    assert body["tokens"] == tokens
    assert body["account"]["userId"] == "user-1"
    assert recorded == {"userId": "user-1", "phone": PHONE}


@pytest.mark.parametrize("code", ["", "12ab56", None])
def test_verify_rejects_bad_codes(code):
    status, _ = call(post("/auth/verify", {"phone": PHONE, "code": code, "flow": "signup"}))
    assert status == 400


def test_me_uses_jwt_claims(monkeypatch):
    monkeypatch.setattr(accounts, "get_account", lambda uid: {"userId": uid, "phone": PHONE})
    event = {
        "rawPath": "/me",
        "requestContext": {
            "http": {"method": "GET", "path": "/me"},
            "authorizer": {"jwt": {"claims": {"sub": "user-1"}}},
        },
    }
    assert call(event) == (200, {"account": {"userId": "user-1", "phone": PHONE, "admin": False}})


def test_me_without_claims_is_401():
    event = {"rawPath": "/me", "requestContext": {"http": {"method": "GET", "path": "/me"}}}
    assert call(event)[0] == 401


class FakeTable:
    def __init__(self):
        self.items = {}

    def update_item(self, Key, ExpressionAttributeValues, **_):
        item = self.items.setdefault(Key["userId"], {"userId": Key["userId"]})
        item.setdefault("createdAt", ExpressionAttributeValues[":now"])
        item["phone"] = ExpressionAttributeValues[":phone"]
        item["lastSignInAt"] = ExpressionAttributeValues[":now"]
        return {"Attributes": dict(item)}

    def get_item(self, Key):
        item = self.items.get(Key["userId"])
        return {"Item": item} if item else {}


def test_record_sign_in_and_get_account():
    tbl = FakeTable()
    account = accounts.record_sign_in("user-1", PHONE, tbl)
    assert account["userId"] == "user-1" and account["phone"] == PHONE
    assert accounts.get_account("user-1", tbl) == account
    assert accounts.get_account("nobody", tbl) is None


def test_every_signed_in_route_has_the_authorizer_in_the_template():
    """A route the app serves but template.yaml doesn't list falls to the catch-all, which has
    no authorizer: API Gateway then checks no token, and signed-in calls fail with 401."""
    import re
    from pathlib import Path

    import yaml

    class Loader(yaml.SafeLoader):
        pass

    Loader.add_multi_constructor("!", lambda loader, suffix, node: None)  # !Ref, !Sub...
    template = yaml.load(
        (Path(__file__).parent.parent / "template.yaml").read_text(), Loader=Loader
    )
    authorized = set()
    for event in template["Resources"]["ApiFunction"]["Properties"]["Events"].values():
        props = event["Properties"]
        if event["Type"] == "HttpApi" and (props.get("Auth") or {}).get("Authorizer"):
            authorized.add((props["Method"], re.sub(r"\{[^}]+\}", "x", props["Path"])))

    public = {
        "/health",
        "/auth/start",
        "/auth/verify",
        "/auth/refresh",
        "/auth/sign-out",
        "/library",
        "/speech",
    }
    served = [(m, p) for (m, p) in app.ROUTES if p not in public]
    served += [
        (m, re.sub(r"\(\?P<\w+>\[\^/\]\+\)", "x", pattern.pattern).strip("^$"))
        for m, pattern, _ in app.PATTERN_ROUTES
    ]
    missing = [route for route in served if route not in authorized]
    assert not missing, f"add these to template.yaml with the CognitoJwt authorizer: {missing}"
