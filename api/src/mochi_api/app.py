"""Lambda entry point for the Mochi API (API Gateway HTTP API, payload format 2.0).

CORS is handled by API Gateway (see CorsConfiguration in template.yaml), so handlers
return plain JSON responses.
"""

from __future__ import annotations

import json
import logging
import os
from collections.abc import Callable
from typing import Any

from mochi_api import __version__

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

Event = dict[str, Any]
Response = dict[str, Any]
Route = Callable[[Event], Response]


def json_response(status: int, body: Any) -> Response:
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json"},
        "body": json.dumps(body),
    }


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


ROUTES: dict[tuple[str, str], Route] = {
    ("GET", "/health"): health,
}


def handler(event: Event, _context: Any) -> Response:
    http = event.get("requestContext", {}).get("http", {})
    method = http.get("method", "GET")
    path = event.get("rawPath", "/")

    route = ROUTES.get((method, path))
    if route is None:
        return json_response(404, {"error": "not_found", "path": path})

    try:
        return route(event)
    except Exception:
        logger.exception("Unhandled error on %s %s", method, path)
        return json_response(500, {"error": "internal_error"})
