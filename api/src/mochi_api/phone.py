"""US phone numbers: Mochi accepts only North American numbers in the US for now."""

from __future__ import annotations

import re

_NANP = re.compile(r"^[2-9]\d{2}[2-9]\d{6}$")


def normalize_us_phone(raw: str) -> str | None:
    """Return the number in E.164 (+1XXXXXXXXXX), or None if it isn't a valid US number.

    Accepts common formats: "(415) 555-0134", "415.555.0134", "+1 415 555 0134", "14155550134".
    """
    if not isinstance(raw, str):
        return None
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    if not _NANP.match(digits):
        return None
    return f"+1{digits}"


def mask_phone(e164: str) -> str:
    """Show only the last four digits, for logs and the UI: +1 ••• ••• 0134."""
    return f"+1 ••• ••• {e164[-4:]}" if len(e164) >= 4 else "•••"
