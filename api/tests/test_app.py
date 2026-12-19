import json

from maple_api.app import handler


def http_event(method: str, path: str) -> dict:
    return {"rawPath": path, "requestContext": {"http": {"method": method, "path": path}}}


def test_health_ok(monkeypatch):
    monkeypatch.setenv("MAPLE_ENV", "test")
    res = handler(http_event("GET", "/health"), None)
    assert res["statusCode"] == 200
    body = json.loads(res["body"])
    assert body == {
        "status": "ok",
        "service": "maple-api",
        "version": "0.1.0",
        "environment": "test",
    }


def test_unknown_route_is_404():
    res = handler(http_event("GET", "/nope"), None)
    assert res["statusCode"] == 404
    assert json.loads(res["body"])["error"] == "not_found"


def test_wrong_method_is_404():
    assert handler(http_event("POST", "/health"), None)["statusCode"] == 404


def test_preflight_is_204():
    assert handler(http_event("OPTIONS", "/auth/start"), None)["statusCode"] == 204
