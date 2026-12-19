"""Lambda entry point for the Maple API (API Gateway HTTP API, payload format 2.0).

CORS is handled by API Gateway (see CorsConfiguration in template.yaml), so handlers
return plain JSON responses. GET /me sits behind the Cognito JWT authorizer, so API
Gateway has already checked the access token when it reaches this code.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import re
from collections.abc import Callable
from typing import Any

from maple_api import (
    __version__,
    accounts,
    auth,
    decks,
    grading,
    library,
    media,
    notes,
    speech,
    starter,
    study,
    workspaces,
)
from maple_api.errors import ApiError
from maple_api.phone import mask_phone, normalize_us_phone

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

Event = dict[str, Any]
Response = dict[str, Any]
Route = Callable[[Event], Response]


def json_response(status: int, body: Any) -> Response:
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
        "body": json.dumps(body),
    }


def error_response(code: str, status: int) -> Response:
    return json_response(status, {"error": code})


def json_body(event: Event) -> dict[str, Any]:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        raw = base64.b64decode(raw).decode()
    try:
        body = json.loads(raw)
    except json.JSONDecodeError as err:
        raise ApiError("invalid_request", 400, "body is not JSON") from err
    if not isinstance(body, dict):
        raise ApiError("invalid_request", 400, "body must be a JSON object")
    return body


def required_phone(body: dict[str, Any]) -> str:
    phone = normalize_us_phone(body.get("phone", ""))
    if not phone:
        raise auth.AuthError("invalid_phone", 400)
    return phone


def required_str(body: dict[str, Any], key: str, max_len: int = 4096) -> str:
    value = body.get(key)
    if not isinstance(value, str) or not value or len(value) > max_len:
        raise ApiError("invalid_request", 400, f"{key} is required")
    return value


def health(_event: Event) -> Response:
    return json_response(
        200,
        {
            "status": "ok",
            "service": "maple-api",
            "version": __version__,
            "environment": os.environ.get("MAPLE_ENV", "local"),
        },
    )


def auth_start(event: Event) -> Response:
    phone = required_phone(json_body(event))
    result = auth.start(phone)
    logger.info("Sent %s code to %s", result["flow"], mask_phone(phone))
    return json_response(200, {**result, "phone": phone})


def auth_verify(event: Event) -> Response:
    body = json_body(event)
    phone = required_phone(body)
    code = required_str(body, "code", 10)
    if not code.isdigit():
        raise auth.AuthError("code_mismatch", 400)
    tokens = auth.verify(phone, code, required_str(body, "flow", 10), body.get("session"))
    claims = auth.id_token_claims(tokens["idToken"])
    account = accounts.record_sign_in(claims["sub"], claims.get("phone_number", phone))
    account["admin"] = library.is_admin(claims)
    return json_response(200, {"tokens": tokens, "account": account})


def auth_refresh(event: Event) -> Response:
    tokens = auth.refresh(required_str(json_body(event), "refreshToken"))
    return json_response(200, {"tokens": tokens})


def auth_sign_out(event: Event) -> Response:
    auth.sign_out(required_str(json_body(event), "refreshToken"))
    return json_response(200, {"status": "signed_out"})


def claims_of(event: Event) -> dict[str, Any]:
    """The access token's claims, which API Gateway's authorizer has already verified."""
    return event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})


def user_id(event: Event) -> str:
    """The signed-in user's Cognito sub."""
    sub = claims_of(event).get("sub")
    if not sub:
        raise ApiError("unauthorized", 401)
    return sub


def admin_id(event: Event) -> str:
    """The signed-in user's sub, if they're in the admins group (Library publishing)."""
    owner = user_id(event)
    if not library.is_admin(claims_of(event)):
        raise ApiError("forbidden", 403)
    return owner


def me(event: Event) -> Response:
    account = accounts.get_account(user_id(event))
    if account is None:
        return error_response("account_not_found", 404)
    return json_response(200, {"account": {**account, "admin": library.is_admin(claims_of(event))}})


def get_speech(event: Event) -> Response:
    """Polly audio for a card's answer: open to everyone, capped per day (speech.py)."""
    query = event.get("queryStringParameters") or {}
    caller = event.get("requestContext", {}).get("http", {}).get("sourceIp", "unknown")
    audio = speech.synthesize(query.get("text"), query.get("lang"), caller, query.get("voice"))
    return speech.audio_response(audio)


def get_library(_event: Event) -> Response:
    return json_response(200, {"decks": library.list_decks()})


def publish_deck(event: Event, workspace_id: str, deck_id: str) -> Response:
    owner = admin_id(event)
    return json_response(200, library.publish(owner, workspace_id, deck_id, json_body(event)))


def unpublish_deck(event: Event, library_id: str) -> Response:
    admin_id(event)
    library.unpublish(library_id)
    return json_response(200, {"status": "deleted"})


def list_workspaces(event: Event) -> Response:
    owner = user_id(event)
    starter.seed(owner)  # once per account: the ready-made workspaces
    return json_response(200, {"workspaces": workspaces.list_workspaces(owner)})


def create_workspace(event: Event) -> Response:
    owner = user_id(event)
    workspace = workspaces.create_workspace(owner, json_body(event).get("name"))
    return json_response(201, {"workspace": workspace})


def get_workspace(event: Event, workspace_id: str) -> Response:
    return json_response(200, {"workspace": workspaces.get_workspace(user_id(event), workspace_id)})


def rename_workspace(event: Event, workspace_id: str) -> Response:
    owner = user_id(event)
    name = json_body(event).get("name")
    return json_response(200, {"workspace": workspaces.rename_workspace(owner, workspace_id, name)})


def set_repetition(event: Event, workspace_id: str) -> Response:
    owner = user_id(event)
    workspace, updated = workspaces.set_repetition(owner, workspace_id, json_body(event))
    return json_response(200, {"workspace": workspace, "updated": updated})


def create_image_upload(event: Event, workspace_id: str) -> Response:
    owner = user_id(event)
    workspaces.get_workspace(owner, workspace_id)
    upload = media.new_upload(owner, workspace_id, json_body(event).get("type"))
    return json_response(201, {"upload": upload})


def check_image(event: Event, workspace_id: str, image_id: str) -> Response:
    owner = user_id(event)
    workspaces.get_workspace(owner, workspace_id)
    media.check(owner, workspace_id, notes.clean_image(image_id) or "")
    return json_response(200, {"status": "ok"})


def delete_workspace(event: Event, workspace_id: str) -> Response:
    deleted = notes.delete_workspace(user_id(event), workspace_id)
    return json_response(200, {"status": "deleted", **deleted})


def list_decks(event: Event, workspace_id: str) -> Response:
    return json_response(200, {"decks": decks.list_decks(user_id(event), workspace_id)})


def create_deck(event: Event, workspace_id: str) -> Response:
    owner = user_id(event)
    deck = decks.create_deck(owner, workspace_id, json_body(event))
    return json_response(201, {"deck": deck})


def get_deck(event: Event, workspace_id: str, deck_id: str) -> Response:
    return json_response(200, {"deck": decks.get_deck(user_id(event), workspace_id, deck_id)})


def update_deck(event: Event, workspace_id: str, deck_id: str) -> Response:
    owner = user_id(event)
    deck = decks.update_deck(owner, workspace_id, deck_id, json_body(event))
    return json_response(200, {"deck": deck})


def list_notes(event: Event, workspace_id: str, deck_id: str) -> Response:
    return json_response(200, {"notes": notes.list_notes(user_id(event), workspace_id, deck_id)})


def create_note(event: Event, workspace_id: str, deck_id: str) -> Response:
    owner = user_id(event)
    note = notes.create_note(owner, workspace_id, deck_id, json_body(event))
    return json_response(201, {"note": note})


def import_notes(event: Event, workspace_id: str, deck_id: str) -> Response:
    owner = user_id(event)
    added = notes.import_notes(owner, workspace_id, deck_id, json_body(event))
    return json_response(201, added)


def get_note(event: Event, workspace_id: str, deck_id: str, note_id: str) -> Response:
    note = notes.get_note(user_id(event), workspace_id, deck_id, note_id)
    return json_response(200, {"note": note})


def update_note(event: Event, workspace_id: str, deck_id: str, note_id: str) -> Response:
    owner = user_id(event)
    note = notes.update_note(owner, workspace_id, deck_id, note_id, json_body(event))
    return json_response(200, {"note": note})


def delete_note(event: Event, workspace_id: str, deck_id: str, note_id: str) -> Response:
    notes.delete_note(user_id(event), workspace_id, deck_id, note_id)
    return json_response(200, {"status": "deleted"})


def grade_answer(event: Event, workspace_id: str, deck_id: str, card_id: str) -> Response:
    owner = user_id(event)
    return json_response(
        200, grading.grade(owner, workspace_id, deck_id, card_id, json_body(event))
    )


def answer_card(event: Event, workspace_id: str, deck_id: str, card_id: str) -> Response:
    owner = user_id(event)
    return json_response(200, study.answer(owner, workspace_id, deck_id, card_id, json_body(event)))


def move_deck(event: Event, workspace_id: str, deck_id: str) -> Response:
    owner = user_id(event)
    body = json_body(event)
    to = body.get("workspaceId")
    if not isinstance(to, str) or not to:
        raise ApiError("invalid_workspace", 400)
    deck = notes.move_deck(owner, workspace_id, deck_id, to)
    return json_response(200, {"deck": deck})


def reset_deck(event: Event, workspace_id: str, deck_id: str) -> Response:
    return json_response(200, study.reset(user_id(event), workspace_id, deck_id))


ROUTES: dict[tuple[str, str], Route] = {
    ("GET", "/health"): health,
    ("POST", "/auth/start"): auth_start,
    ("POST", "/auth/verify"): auth_verify,
    ("POST", "/auth/refresh"): auth_refresh,
    ("POST", "/auth/sign-out"): auth_sign_out,
    ("GET", "/me"): me,
    ("GET", "/workspaces"): list_workspaces,
    ("POST", "/workspaces"): create_workspace,
    ("GET", "/library"): get_library,
    ("GET", "/speech"): get_speech,
}

# Routes with a path parameter: (method, pattern, handler(event, **params)).
PATTERN_ROUTES: list[tuple[str, re.Pattern[str], Callable[..., Response]]] = [
    ("GET", re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)$"), get_workspace),
    ("PATCH", re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)$"), rename_workspace),
    ("DELETE", re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)$"), delete_workspace),
    ("PUT", re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)/repetition$"), set_repetition),
    ("POST", re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)/images$"), create_image_upload),
    (
        "POST",
        re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)/images/(?P<image_id>[^/]+)/check$"),
        check_image,
    ),
    ("GET", re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)/decks$"), list_decks),
    ("POST", re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)/decks$"), create_deck),
    (
        "GET",
        re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)/decks/(?P<deck_id>[^/]+)$"),
        get_deck,
    ),
    (
        "PATCH",
        re.compile(r"^/workspaces/(?P<workspace_id>[^/]+)/decks/(?P<deck_id>[^/]+)$"),
        update_deck,
    ),
]

_DECK = r"^/workspaces/(?P<workspace_id>[^/]+)/decks/(?P<deck_id>[^/]+)"
PATTERN_ROUTES += [
    ("GET", re.compile(_DECK + r"/notes$"), list_notes),
    ("POST", re.compile(_DECK + r"/notes$"), create_note),
    ("POST", re.compile(_DECK + r"/notes/import$"), import_notes),
    ("GET", re.compile(_DECK + r"/notes/(?P<note_id>[^/]+)$"), get_note),
    ("PATCH", re.compile(_DECK + r"/notes/(?P<note_id>[^/]+)$"), update_note),
    ("DELETE", re.compile(_DECK + r"/notes/(?P<note_id>[^/]+)$"), delete_note),
    ("POST", re.compile(_DECK + r"/reset$"), reset_deck),
    ("POST", re.compile(_DECK + r"/move$"), move_deck),
    ("POST", re.compile(_DECK + r"/publish$"), publish_deck),
    ("POST", re.compile(_DECK + r"/cards/(?P<card_id>[^/]+)/grade$"), grade_answer),
    ("POST", re.compile(_DECK + r"/cards/(?P<card_id>[^/]+)/answer$"), answer_card),
]


PATTERN_ROUTES += [
    ("DELETE", re.compile(r"^/library/(?P<library_id>[^/]+)$"), unpublish_deck),
]


def find_route(method: str, path: str) -> Route | None:
    route = ROUTES.get((method, path))
    if route:
        return route
    for m, pattern, fn in PATTERN_ROUTES:
        match = pattern.match(path)
        if m == method and match:
            params = match.groupdict()
            return lambda event, fn=fn, params=params: fn(event, **params)
    return None


def handler(event: Event, _context: Any) -> Response:
    http = event.get("requestContext", {}).get("http", {})
    method = http.get("method", "GET")
    path = event.get("rawPath", "/")

    if method == "OPTIONS":
        # CORS preflight: the catch-all route sends it here, and API Gateway adds the
        # CORS headers. Browsers need a 2xx answer.
        return {"statusCode": 204, "headers": {}, "body": ""}

    route = find_route(method, path)
    if route is None:
        return json_response(404, {"error": "not_found", "path": path})

    try:
        return route(event)
    except ApiError as err:
        if err.status >= 500:
            logger.error("Error on %s %s: %s %s", method, path, err.code, err)
        else:
            logger.info("Refused %s %s: %s", method, path, err.code)
        return error_response(err.code, err.status)
    except Exception:
        logger.exception("Unhandled error on %s %s", method, path)
        return error_response("internal_error", 500)
