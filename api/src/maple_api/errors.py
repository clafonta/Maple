"""Errors the API shows the app: a stable code plus an HTTP status."""

from __future__ import annotations


class ApiError(Exception):
    def __init__(self, code: str, status: int = 400, message: str = ""):
        super().__init__(message or code)
        self.code = code
        self.status = status
