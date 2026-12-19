#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# dependencies = ["playwright>=1.49", "boto3[crt]>=1.35"]
# ///
"""Copy a Quizlet set into Maple's Library format, and optionally publish it to the Library.

    uv run quizlet/quizlet_export.py URL [--swap] [--topic T] [--name N] [--description D]
    uv run quizlet/quizlet_export.py URL --publish preview
    uv run quizlet/quizlet_export.py quizlet/library/<file>.json --publish production

Given a set's URL, it opens the set in a real browser (Playwright's Chromium), reads each
card's two sides and writes two files to quizlet/library/:

    <set id>-<name>.json  the deck as the Library stores it: id, name, topic, description,
                          source URL and cards ([front, back] pairs)
    <set id>-<name>.txt   the same cards as term<TAB>definition lines, ready for Maple's
                          Import cards › Paste from Quizlet (your own workspace)

--publish preview|production puts the deck in that environment's Library, for everyone on
it to add. It writes straight to the Library's DynamoDB table with your AWS credentials
(profile maple-admin by default), so having admin access to the Maple AWS account is what
allows it; no sign-in to the app is needed. The deck's id is quizlet-<set id>, so publishing
the same set again updates it. Publishing to production asks you to confirm, unless --yes.
Remove a published deck on the Library page (Remove, as an admin) or with --unpublish.

Give it a .json file from quizlet/library instead of a URL to publish an export again
without opening Quizlet (edit the file first to fix a card, the name or the topic).

First run: uv downloads Playwright and boto3 by itself; the browser comes from
    uv run --with playwright playwright install chromium

Only copy sets you have the right to copy and share: a set belongs to whoever made it.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import unicodedata
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse

HERE = Path(__file__).resolve().parent
LIBRARY_DIR = HERE / "library"
PROFILE_DIR = HERE / ".profile"  # browser cookies, so a bot check passed once is remembered

# The Library's rules (api/src/maple_api/library.py, src/lib/library.ts).
TOPICS = ("Languages", "Geography", "Science", "Math", "History", "Technology")
MAX_CARDS = 1000
MAX_BYTES = 350_000
MAX_NAME = 100
MAX_DESCRIPTION = 280
MAX_FIELD = 5000

# The set page (checked Dec 2026): one .SetPageTermsList-term per card, holding two
# [data-testid=set-page-term-card-side] blocks, term then definition, each with its text in
# .TermText (absent when the side is only an image). "Terms in this set (N)" gives the count.
CARD = ".SetPageTermsList-term"
SIDE = "[data-testid=set-page-term-card-side]"
TEXT = ".TermText"

READ_CARDS = f"""() => [...document.querySelectorAll('{CARD}')].map(card =>
  [...card.querySelectorAll('{SIDE}')].map(side => {{
    const t = side.querySelector('{TEXT}');
    return t ? t.innerText : '';
  }}))"""


class ExportError(Exception):
    """A problem to report in one line, without a traceback."""


# ------------------------------------------------------------------ pure helpers


def set_id(url: str) -> str:
    """The set's number from its URL: https://quizlet.com/756834681/some-name/ -> 756834681."""
    parsed = urlparse(url)
    if not parsed.netloc.endswith("quizlet.com"):
        raise ExportError(f"Not a Quizlet URL: {url}")
    for part in parsed.path.split("/"):
        if part.isdigit():
            return part
    raise ExportError(f"No set number in the URL: {url}")


def clean(text: str) -> str:
    """One line of text: tabs and line breaks would break the import format."""
    return " ".join(text.split())


def slug(text: str) -> str:
    """Lowercase ASCII words joined by hyphens, for file names: "Level L 词汇" -> "level-l"."""
    ascii_text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", ascii_text.lower()).strip("-")[:60] or "set"


def pair_cards(sides: list[list[str]], swap: bool = False) -> tuple[list[list[str]], int]:
    """[front, back] cards from each card's sides, and how many were left out because a side
    had no text (an image-only side) or the card didn't have exactly two sides."""
    cards: list[list[str]] = []
    skipped = 0
    for card in sides:
        if len(card) != 2:
            skipped += 1
            continue
        term, definition = (clean(s) for s in card)
        if not term or not definition:
            skipped += 1
            continue
        cards.append([definition, term] if swap else [term, definition])
    return cards, skipped


def check_deck(deck: dict) -> None:
    """Raise ExportError unless the deck can go in the Library."""
    if deck.get("topic") not in TOPICS:
        raise ExportError(f"Topic must be one of: {', '.join(TOPICS)} (got {deck.get('topic')!r})")
    name = deck.get("name", "")
    if not isinstance(name, str) or not name.strip() or len(name) > MAX_NAME:
        raise ExportError(f"The name must be 1 to {MAX_NAME} characters.")
    if len(deck.get("description", "")) > MAX_DESCRIPTION:
        raise ExportError(f"Keep the description to {MAX_DESCRIPTION} characters.")
    cards = deck.get("cards") or []
    if not cards:
        raise ExportError("The deck has no cards.")
    if len(cards) > MAX_CARDS or len(json.dumps(cards)) > MAX_BYTES:
        raise ExportError(f"Library decks hold up to {MAX_CARDS} cards (and 350 KB of text).")
    for card in cards:
        if (
            not isinstance(card, list)
            or len(card) != 2
            or not all(isinstance(s, str) and s.strip() and len(s) <= MAX_FIELD for s in card)
        ):
            raise ExportError(
                f"Each card needs a front and a back of up to {MAX_FIELD} characters: {card!r}"
            )


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def library_item(deck: dict, existing: dict | None, now: str) -> dict:
    """The Library table's item for the deck (the shape library.py stores)."""
    return {
        "deckId": deck["id"],
        "topic": deck["topic"],
        "name": deck["name"].strip(),
        "description": deck.get("description", "").strip(),
        "cards": deck["cards"],
        "publishedBy": "quizlet_export.py",
        "source": deck["source"],
        "publishedAt": existing["publishedAt"] if existing else now,
        "updatedAt": now,
    }


# ------------------------------------------------------------------ Quizlet


def scrape(url: str, headless: bool, profile: Path) -> tuple[str, list[list[str]], int | None]:
    """The set's title, each card's sides, and the card count the page states."""
    from playwright.sync_api import TimeoutError as PlaywrightTimeout
    from playwright.sync_api import sync_playwright

    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(str(profile), headless=headless)
        try:
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.goto(url, wait_until="domcontentloaded")
            try:
                # Time to pass a bot check or sign in, in the window, if Quizlet asks.
                page.wait_for_selector(CARD, timeout=120_000)
            except PlaywrightTimeout as err:
                raise ExportError(
                    "Found no cards. Quizlet may be showing a bot check or sign-in: run again "
                    "without --headless and complete it in the window. Or Quizlet changed its "
                    f"page, and the selectors near the top of {Path(__file__).name} need updating."
                ) from err
            stated = page.evaluate(
                "() => document.body.innerText.match(/Terms in this set \\((\\d+)\\)/)?.[1]"
            )
            expected = int(stated) if stated else None
            # Long sets load as you scroll: scroll until the count reaches the stated one, or
            # stops growing for three tries in a row.
            count, still = -1, 0
            while still < 3 and (expected is None or count < expected):
                page.mouse.wheel(0, 20_000)
                page.wait_for_timeout(800)
                now = page.locator(CARD).count()
                still = still + 1 if now == count else 0
                count = now
            title = (page.locator("h1").first.inner_text() or "").strip()
            sides = page.evaluate(READ_CARDS)
        finally:
            ctx.close()
    return title, sides, expected


def export(args: argparse.Namespace) -> tuple[dict, Path]:
    sid = set_id(args.source)
    title, sides, expected = scrape(args.source, args.headless, Path(args.profile))
    cards, skipped = pair_cards(sides, swap=args.swap)
    print(f"Read {len(sides)} cards from “{title}”.")
    if expected is not None and len(sides) != expected:
        print(f"  Warning: the page says {expected} cards; check the export for missing ones.")
    if skipped:
        print(f"  Left out {skipped} card(s) with a side that has no text (images aren't copied).")
    deck = {
        "id": f"quizlet-{sid}",
        "name": clean(args.name or title)[:MAX_NAME],
        "topic": args.topic,
        "description": clean(args.description or ""),
        "source": args.source,
        "exportedAt": now_iso(),
        "swapped": bool(args.swap),
        "cards": cards,
    }
    check_deck(deck)
    out_dir = Path(args.out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    base = out_dir / f"{sid}-{slug(deck['name'])}"
    json_path = base.with_suffix(".json")
    json_path.write_text(json.dumps(deck, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    base.with_suffix(".txt").write_text(
        "".join(f"{front}\t{back}\n" for front, back in cards), encoding="utf-8"
    )
    print(f"Wrote {len(cards)} cards to {json_path} (and .txt for Paste from Quizlet).")
    return deck, json_path


# ------------------------------------------------------------------ the Library


def library_table(env: str, profile: str | None, region: str):
    import boto3

    session = boto3.Session(profile_name=profile, region_name=region)
    return session.resource("dynamodb").Table(f"maple-api-{env}-library")


def confirm_production(what: str, assume_yes: bool) -> None:
    if assume_yes:
        return
    answer = input(
        f"{what} in the PRODUCTION Library (getmaple.cards)? Type 'production' to go on: "
    )
    if answer.strip() != "production":
        raise ExportError("Stopped: nothing was published.")


def publish(deck: dict, env: str, table, assume_yes: bool = False) -> dict:
    check_deck(deck)
    if env == "production":
        confirm_production(f"Publish “{deck['name']}” ({len(deck['cards'])} cards)", assume_yes)
    existing = table.get_item(Key={"deckId": deck["id"]}).get("Item")
    item = library_item(deck, existing, now_iso())
    table.put_item(Item=item)
    print(f"{'Updated' if existing else 'Published'} “{item['name']}” in the {env} Library.")
    return item


def unpublish(deck_id: str, env: str, table, assume_yes: bool = False) -> None:
    if env == "production":
        confirm_production(f"Remove {deck_id}", assume_yes)
    res = table.delete_item(Key={"deckId": deck_id}, ReturnValues="ALL_OLD")
    if "Attributes" not in res:
        raise ExportError(f"{deck_id} isn't in the {env} Library.")
    print(f"Removed “{res['Attributes']['name']}” from the {env} Library.")


# ------------------------------------------------------------------ command line


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("source", help="a Quizlet set URL, or a .json file from quizlet/library")
    ap.add_argument("--swap", action="store_true", help="definition on the front, term on the back")
    ap.add_argument(
        "--topic", default="Languages", choices=TOPICS, help="Library topic (Languages)"
    )
    ap.add_argument("--name", help="the deck's name (default: the set's title)")
    ap.add_argument("--description", help="one line about the deck (up to 280 characters)")
    ap.add_argument("--out-dir", default=str(LIBRARY_DIR), help="where to write (quizlet/library)")
    ap.add_argument(
        "--headless", action="store_true", help="no browser window (Quizlet may block it)"
    )
    ap.add_argument("--profile", default=str(PROFILE_DIR), help="browser profile folder")
    ap.add_argument("--publish", choices=("preview", "production"), help="publish to this Library")
    ap.add_argument(
        "--unpublish", choices=("preview", "production"), help="remove the deck from this Library"
    )
    ap.add_argument("--aws-profile", default="maple-admin", help="AWS profile (maple-admin)")
    ap.add_argument("--region", default="us-east-1")
    ap.add_argument("--yes", action="store_true", help="don't ask before changing production")
    return ap.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    try:
        if args.source.endswith(".json"):
            deck = json.loads(Path(args.source).read_text(encoding="utf-8"))
            check_deck(deck)
        elif args.unpublish:
            deck = {"id": f"quizlet-{set_id(args.source)}"}
        else:
            deck, _ = export(args)
        if args.unpublish:
            table = library_table(args.unpublish, args.aws_profile, args.region)
            unpublish(deck["id"], args.unpublish, table, args.yes)
        if args.publish:
            table = library_table(args.publish, args.aws_profile, args.region)
            publish(deck, args.publish, table, args.yes)
    except ExportError as err:
        print(f"Error: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
