"""Lambda entry point for the Mochi API (API Gateway HTTP API, payload format 2.0).

CORS is handled by API Gateway (see CorsConfiguration in template.yaml), so handlers
return plain JSON responses. GET /me sits behind the Cognito JWT authorizer, so API
Gateway has already checked the access token when it reaches this code.
"""

from __future__ import annotations

import base64
import json
import logging
import os
from collections.abc import Callable
from typing import Any

from mochi_api import __version__, accounts, auth
from mochi_api.phone import mask_phone, normalize_us_phone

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
        raise auth.AuthError("invalid_request", 400, "body is not JSON") from err
    if not isinstance(body, dict):
        raise auth.AuthError("invalid_request", 400, "body must be a JSON object")
    return body


def required_phone(body: dict[str, Any]) -> str:
    phone = normalize_us_phone(body.get("phone", ""))
    if not phone:
        raise auth.AuthError("invalid_phone", 400)
    return phone


def required_str(body: dict[str, Any], key: str, max_len: int = 4096) -> str:
    value = body.get(key)
    if not isinstance(value, str) or not value or len(value) > max_len:
        raise auth.AuthError("invalid_request", 400, f"{key} is required")
    return value


def health(_event: Event) -> Response:
    return json_response(
        200,
        {
            "status": "ok",
            "service": "mochi-api",
            "version": __version__,
            "environment": os.environ.get("MOCHI_ENV", "local"),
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
    return json_response(200, {"tokens": tokens, "account": account})


def auth_refresh(event: Event) -> Response:
    tokens = auth.refresh(required_str(json_body(event), "refreshToken"))
    return json_response(200, {"tokens": tokens})


def auth_sign_out(event: Event) -> Response:
    auth.sign_out(required_str(json_body(event), "refreshToken"))
    return json_response(200, {"status": "signed_out"})


def me(event: Event) -> Response:
    claims = event.get("requestContext", {}).get("authorizer", {}).get("jwt", {}).get("claims", {})
    user_id = claims.get("sub")
    if not user_id:
        return error_response("unauthorized", 401)
    account = accounts.get_account(user_id)
    if account is None:
        return error_response("account_not_found", 404)
    return json_response(200, {"account": account})


ROUTES: dict[tuple[str, str], Route] = {
    ("GET", "/health"): health,
    ("POST", "/auth/start"): auth_start,
    ("POST", "/auth/verify"): auth_verify,
    ("POST", "/auth/refresh"): auth_refresh,
    ("POST", "/auth/sign-out"): auth_sign_out,
    ("GET", "/me"): me,
}


def handler(event: Event, _context: Any) -> Response:
    http = event.get("requestContext", {}).get("http", {})
    method = http.get("method", "GET")
    path = event.get("rawPath", "/")

    if method == "OPTIONS":
        # CORS preflight: the catch-all route sends it here, and API Gateway adds the
        # CORS headers. Browsers need a 2xx answer.
        return {"statusCode": 204, "headers": {}, "body": ""}

    route = ROUTES.get((method, path))
    if route is None:
        return json_response(404, {"error": "not_found", "path": path})

    try:
        return route(event)
    except auth.AuthError as err:
        if err.status >= 500:
            logger.error("Auth error on %s %s: %s %s", method, path, err.code, err)
        else:
            logger.info("Auth refused on %s %s: %s", method, path, err.code)
        return error_response(err.code, err.status)
    except Exception:
        logger.exception("Unhandled error on %s %s", method, path)
        return error_response("internal_error", 500)
