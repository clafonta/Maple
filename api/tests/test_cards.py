"""Notes, cards and studying, against moto's in-memory DynamoDB (real boto3 calls, GSIs and
condition expressions included)."""

import json
from datetime import UTC, datetime, timedelta

import boto3
import pytest
from moto import mock_aws

from mochi_api import app, decks, notes, study, workspaces

NOW = datetime(2026, 12, 14, 17, 0, tzinfo=UTC)


def _table(ddb, name, sk, gsis=()):
    attrs = [
        {"AttributeName": "ownerId", "AttributeType": "S"},
        {"AttributeName": sk, "AttributeType": "S"},
    ]
    kwargs = {}
    if gsis:
        for pk, rk, _ in gsis:
            attrs += [
                {"AttributeName": pk, "AttributeType": "S"},
                {"AttributeName": rk, "AttributeType": "S"},
            ]
        kwargs["GlobalSecondaryIndexes"] = [
            {
                "IndexName": idx,
                "KeySchema": [
                    {"AttributeName": pk, "KeyType": "HASH"},
                    {"AttributeName": rk, "KeyType": "RANGE"},
                ],
                "Projection": {"ProjectionType": "ALL"},
            }
            for pk, rk, idx in gsis
        ]
    ddb.create_table(
        TableName=name,
        AttributeDefinitions=attrs,
        KeySchema=[
            {"AttributeName": "ownerId", "KeyType": "HASH"},
            {"AttributeName": sk, "KeyType": "RANGE"},
        ],
        BillingMode="PAY_PER_REQUEST",
        **kwargs,
    )


@pytest.fixture
def aws(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    for env, name in [
        ("WORKSPACES_TABLE", "ws"),
        ("DECKS_TABLE", "decks"),
        ("NOTES_TABLE", "notes"),
        ("CARDS_TABLE", "cards"),
        ("REVIEWS_TABLE", "reviews"),
    ]:
        monkeypatch.setenv(env, name)
    caches = [
        workspaces.table,
        decks.table,
        notes.notes_table,
        notes.cards_table,
        notes.reviews_table,
    ]
    for c in caches:
        c.cache_clear()
    with mock_aws():
        ddb = boto3.client("dynamodb")
        _table(ddb, "ws", "workspaceId")
        _table(ddb, "decks", "deckKey")
        _table(ddb, "notes", "noteKey")
        _table(
            ddb, "cards", "cardKey", [("newKey", "newOrder", "byNew"), ("dueKey", "due", "byDue")]
        )
        _table(ddb, "reviews", "logKey")
        yield
    for c in caches:
        c.cache_clear()


def call(method, path, body=None, sub="user-1", query=None):
    ctx = {
        "http": {"method": method, "path": path},
        "authorizer": {"jwt": {"claims": {"sub": sub}}},
    }
    event = {"rawPath": path, "requestContext": ctx}
    if body is not None:
        event["body"] = json.dumps(body)
    if query:
        event["queryStringParameters"] = query
    res = app.handler(event, None)
    return res["statusCode"], json.loads(res["body"])


@pytest.fixture
def deck(aws):
    ws = call("POST", "/workspaces", {"name": "Spanish"})[1]["workspace"]["id"]
    d = call("POST", f"/workspaces/{ws}/decks", {"name": "Verbs"})[1]["deck"]["id"]
    return f"/workspaces/{ws}/decks/{d}", ws, d


def add(base, front="hablar", back="to speak", style="basic", tags=None):
    status, body = call(
        "POST",
        f"{base}/notes",
        {"style": style, "fields": {"front": front, "back": back}, "tags": tags or []},
    )
    assert status == 201, body
    return body["note"]


def deck_count(base):
    ws, d = base.split("/")[2], base.split("/")[4]
    return call("GET", f"/workspaces/{ws}/decks/{d}")[1]["deck"]["cardCount"]


# ------------------------------------------------------------------ notes


def test_basic_note_makes_one_card_and_reversed_two(deck):
    base, *_ = deck
    basic = add(base)
    assert [c["template"] for c in basic["cards"]] == [0]
    assert basic["cards"][0]["status"] == "new"
    rev = add(
        base, "comer", "to eat", style="basic_reversed", tags=["food", "verbs  irregular", "Food"]
    )
    assert [c["template"] for c in rev["cards"]] == [0, 1]
    assert rev["tags"] == [
        "food",
        "verbs_irregular",
    ]  # spaces become _, duplicates ignoring case drop
    assert deck_count(base) == 3

    status, body = call("GET", f"{base}/notes")
    assert status == 200
    assert [n["fields"]["front"] for n in body["notes"]] == ["comer", "hablar"]  # newest first


def test_validation(deck):
    base, *_ = deck
    for body, code in [
        ({"style": "image_occlusion", "fields": {"front": "a"}}, "invalid_style"),
        ({"fields": {"front": "  "}}, "front_required"),
        ({"style": "basic_reversed", "fields": {"front": "a", "back": ""}}, "back_required"),
        ({"fields": {"front": "x" * 5001}}, "invalid_front"),
        ({"fields": {"front": "a"}, "tags": [1]}, "invalid_tags"),
    ]:
        assert call("POST", f"{base}/notes", body) == (400, {"error": code})
    # Basic allows an empty back, and keeps line breaks.
    note = add(base, "line one\nline two", "")
    assert note["fields"] == {"front": "line one\nline two", "back": ""}


def test_switching_style_adds_and_removes_the_reverse_card(deck):
    base, *_ = deck
    note = add(base)
    path = f"{base}/notes/{note['id']}"
    status, body = call("PATCH", path, {"style": "basic_reversed"})
    assert status == 200 and [c["template"] for c in body["note"]["cards"]] == [0, 1]
    assert deck_count(base) == 2
    status, body = call("PATCH", path, {"style": "basic", "fields": {"front": "hablar (v.)"}})
    assert [c["template"] for c in body["note"]["cards"]] == [0]
    assert body["note"]["fields"] == {"front": "hablar (v.)", "back": "to speak"}  # back kept
    assert deck_count(base) == 1
    assert call("GET", path)[1]["note"]["fields"]["front"] == "hablar (v.)"


def test_delete_note_removes_cards_and_history(deck):
    base, *_ = deck
    note = add(base, style="basic_reversed")
    call("POST", f"{base}/cards/{note['id']}-0/review", {"rating": 3})
    assert call("DELETE", f"{base}/notes/{note['id']}") == (200, {"status": "deleted"})
    assert call("GET", f"{base}/notes/{note['id']}")[0] == 404
    assert deck_count(base) == 0
    assert boto3.resource("dynamodb").Table("reviews").scan()["Count"] == 0
    assert boto3.resource("dynamodb").Table("cards").scan()["Count"] == 0


def test_other_users_cannot_touch_notes(deck):
    base, *_ = deck
    note = add(base)
    assert call("GET", f"{base}/notes", sub="user-2")[0] == 404
    assert call("POST", f"{base}/notes", {"fields": {"front": "x"}}, sub="user-2")[0] == 404
    assert call("DELETE", f"{base}/notes/{note['id']}", sub="user-2")[0] == 404
    assert (
        call("POST", f"{base}/cards/{note['id']}-0/review", {"rating": 3}, sub="user-2")[0] == 404
    )


# ------------------------------------------------------------------ study


def test_study_new_card_then_learning_then_review(deck):
    base, ws, d = deck
    note = add(base)
    card_id = f"{note['id']}-0"

    state = study.study_state("user-1", ws, d, "America/Los_Angeles", NOW)
    assert state["counts"] == {"new": 1, "learning": 0, "review": 0}
    assert state["card"]["id"] == card_id and state["card"]["fields"]["front"] == "hablar"
    # Interval previews: Again comes back soonest, Easy latest.
    iv = state["card"]["intervals"]
    assert iv["1"] < iv["3"] < iv["4"]

    after = study.review("user-1", ws, d, card_id, {"rating": 3, "tz": "America/Los_Angeles"}, NOW)
    # Good on a new card: a 10-minute learning step, studied ahead within 20 minutes.
    assert after["counts"] == {"new": 0, "learning": 1, "review": 0}
    assert after["card"]["status"] == "learning"

    later = NOW + timedelta(minutes=11)
    after = study.review("user-1", ws, d, card_id, {"rating": 3}, later)
    assert after["card"] is None  # graduated to review, due in days
    assert after["nextDueAt"] > study.utc_iso(later + timedelta(hours=12))

    days_later = datetime.fromisoformat(after["nextDueAt"]) + timedelta(minutes=1)
    due = study.study_state("user-1", ws, d, None, days_later)
    assert due["counts"]["review"] == 1 and due["card"]["status"] == "review"

    logs = boto3.resource("dynamodb").Table("reviews").scan()["Items"]
    assert sorted(int(log["rating"]) for log in logs) == [3, 3]


def test_new_cards_per_day_limit(deck):
    base, ws, d = deck
    assert (
        call("PATCH", f"/workspaces/{ws}/decks/{d}", {"newPerDay": 2})[1]["deck"]["newPerDay"] == 2
    )
    first = add(base, "uno", "one")
    add(base, "dos", "two")
    add(base, "tres", "three")
    assert study.study_state("user-1", ws, d, None, NOW)["counts"]["new"] == 2
    study.review(
        "user-1", ws, d, f"{first['id']}-0", {"rating": 4}, NOW
    )  # Easy: straight to review
    state = study.study_state("user-1", ws, d, None, NOW)
    assert state["counts"]["new"] == 1  # one of today's two is used
    tomorrow = NOW + timedelta(days=1)
    assert study.study_state("user-1", ws, d, None, tomorrow)["counts"]["new"] == 2


def test_new_cards_come_in_the_order_added(deck):
    base, ws, d = deck
    a = add(base, "a", "1")
    add(base, "b", "2")
    assert study.study_state("user-1", ws, d, None, NOW)["card"]["id"] == f"{a['id']}-0"


def test_review_rejects_bad_ratings_and_double_submits(deck, monkeypatch):
    base, ws, d = deck
    note = add(base)
    card = f"{note['id']}-0"
    assert call("POST", f"{base}/cards/{card}/review", {"rating": 5}) == (
        400,
        {"error": "invalid_rating"},
    )
    assert call("POST", f"{base}/cards/{'0' * 32}-0/review", {"rating": 3})[0] == 404

    # Simulate a second tab: the card changed between reading and writing it.
    real_table = notes.cards_table()
    stale = real_table.get_item(
        Key={"ownerId": "user-1", "cardKey": notes.card_key(ws, d, note["id"], 0)}
    )
    study.review("user-1", ws, d, card, {"rating": 3}, NOW)

    class StaleTable:
        def __getattr__(self, name):
            return getattr(real_table, name)

        def get_item(self, **_):
            return stale

    monkeypatch.setattr(notes, "cards_table", lambda: StaleTable())
    with pytest.raises(Exception) as exc:
        study.review("user-1", ws, d, card, {"rating": 3}, NOW + timedelta(minutes=1))
    assert getattr(exc.value, "code", None) == "card_changed"


def test_study_endpoint(deck):
    base, *_ = deck
    add(base)
    status, body = call("GET", f"{base}/study", query={"tz": "Not/AZone"})
    assert status == 200 and body["counts"]["new"] == 1


def test_local_today():
    late = datetime(2026, 12, 14, 7, 30, tzinfo=UTC)  # 23:30 the day before in Los Angeles
    assert study.local_today("America/Los_Angeles", late) == "2026-12-13"
    assert study.local_today("bogus", late) == "2026-12-14"


def test_deck_and_workspace_updates_against_real_expressions(deck):
    """The deck and workspace tests use simple fakes; check their update expressions here."""
    _, ws, d = deck
    status, body = call(
        "PATCH", f"/workspaces/{ws}/decks/{d}", {"name": "Verbos", "description": "x"}
    )
    assert status == 200 and body["deck"]["description"] == "x"
    assert call("PATCH", f"/workspaces/{ws}", {"name": "Español"})[0] == 200


def test_reverse_cards_wait_until_front_cards_are_started(deck):
    base, ws, d = deck
    first = add(base, "tener", "to have", style="basic_reversed")
    second = add(base, "ir", "to go", style="basic_reversed")
    state = study.review("user-1", ws, d, f"{first['id']}-0", {"rating": 4}, NOW)
    assert state["card"]["id"] == f"{second['id']}-0"  # not tener's reverse card


# ------------------------------------------------------------------ import


def imp(base, rows, style="basic", duplicates="update"):
    return call(
        "POST", f"{base}/notes/import", {"style": style, "duplicates": duplicates, "notes": rows}
    )


def test_import_adds_notes_and_reports_bad_rows(deck):
    base, *_ = deck
    status, body = imp(
        base,
        [
            {"front": "uno", "back": "one", "tags": ["numbers"]},
            {"front": "", "back": "nothing"},
            {"front": "dos", "back": "two"},
            {"front": "tres", "back": "three", "guid": "bad guid with spaces"},
        ],
        style="basic_reversed",
    )
    assert status == 200
    assert body == {
        "added": 2,
        "updated": 0,
        "unchanged": 0,
        "skipped": 0,
        "errors": [{"index": 1, "error": "front_required"}, {"index": 3, "error": "invalid_guid"}],
    }
    assert deck_count(base) == 4
    notes_ = call("GET", f"{base}/notes")[1]["notes"]
    assert {n["fields"]["front"] for n in notes_} == {"uno", "dos"}
    assert all(len(n["cards"]) == 2 for n in notes_)


def test_import_duplicates_update_skip_or_add(deck):
    base, *_ = deck
    note = add(base, "hablar", "speak", tags=["verbs"])
    call("POST", f"{base}/cards/{note['id']}-0/review", {"rating": 3})

    # Update (default): matched on the front within the same style; progress kept.
    _, body = imp(base, [{"front": "hablar", "back": "to speak"}])
    assert (body["updated"], body["added"]) == (1, 0)
    after = call("GET", f"{base}/notes/{note['id']}")[1]["note"]
    assert after["fields"]["back"] == "to speak"
    assert after["tags"] == ["verbs"]  # no tags in the row: kept
    assert after["cards"][0]["status"] == "learning"

    assert imp(base, [{"front": "hablar", "back": "to speak"}])[1]["unchanged"] == 1
    assert imp(base, [{"front": "hablar", "back": "x"}], duplicates="skip")[1]["skipped"] == 1
    assert imp(base, [{"front": "hablar", "back": "x"}], duplicates="add")[1]["added"] == 1
    # Another style isn't a duplicate.
    assert imp(base, [{"front": "hablar", "back": "x"}], style="basic_reversed")[1]["added"] == 1


def test_import_matches_guids_and_rows_within_the_file(deck):
    base, *_ = deck
    rows = [
        {"front": "a", "back": "1", "guid": "Abc#1"},
        {"front": "a2", "back": "2", "guid": "Abc#1"},
    ]
    body = imp(base, rows)[1]
    assert (body["added"], body["updated"]) == (1, 1)
    # Re-import with a changed front still matches on the GUID.
    body = imp(base, [{"front": "a3", "back": "2", "guid": "Abc#1", "tags": []}])[1]
    assert body["updated"] == 1
    notes_ = call("GET", f"{base}/notes")[1]["notes"]
    assert [n["fields"]["front"] for n in notes_] == ["a3"]


def test_import_validation(deck):
    base, *_ = deck
    assert imp(base, [])[0] == 400
    assert imp(base, [{"front": "a"}] * 101)[0] == 400
    assert imp(base, [{"front": "a"}], style="typing") == (400, {"error": "invalid_style"})
    assert imp(base, [{"front": "a"}], duplicates="merge")[0] == 400
    status, _ = call(
        "POST", f"{base}/notes/import", {"style": "basic", "notes": [{"front": "a"}]}, sub="user-2"
    )
    assert status == 404


# ------------------------------------------------------------------ multiple choice


def test_choices_need_enough_different_answers(deck):
    base, ws, d = deck
    add(base, "uno", "one")
    add(base, "dos", "two")
    add(base, "tres", "  ONE ")  # same answer as "uno", ignoring case and spaces
    assert study.study_state("user-1", ws, d, None, NOW)["card"]["choices"] is None
    add(base, "cuatro", "four")
    add(base, "cinco", "five")
    card = study.study_state("user-1", ws, d, None, NOW)["card"]
    assert card["fields"]["front"] == "uno"
    assert len(card["choices"]) == 4 and "one" in card["choices"]
    assert "  ONE " not in card["choices"] and len(set(card["choices"])) == 4


def test_reverse_cards_choose_between_fronts(deck):
    base, ws, d = deck
    target = add(base, "uno", "one", style="basic_reversed")
    for f, b in [("dos", "two"), ("tres", "three"), ("cuatro", "four")]:
        add(base, f, b)
    note = notes._note_item("user-1", ws, d, target["id"])
    opts = study.choices("user-1", ws, d, note, 1)
    assert sorted(opts) == ["cuatro", "dos", "tres", "uno"]


def test_no_choices_without_an_answer(deck):
    base, ws, d = deck
    target = add(base, "a", "")
    for f, b in [("b", "2"), ("c", "3"), ("e", "4")]:
        add(base, f, b)
    note = notes._note_item("user-1", ws, d, target["id"])
    assert study.choices("user-1", ws, d, note, 0) is None


# ------------------------------------------------------------------ undo


def card_item(ws, d, note_id, template=0):
    key = notes.card_key(ws, d, note_id, template)
    return notes.cards_table().get_item(Key={"ownerId": "user-1", "cardKey": key})["Item"]


def test_undo_a_new_cards_first_review(deck):
    base, ws, d = deck
    call("PATCH", f"/workspaces/{ws}/decks/{d}", {"newPerDay": 1})
    first = add(base, "uno", "one")
    add(base, "dos", "two")
    before = card_item(ws, d, first["id"])
    card_id = f"{first['id']}-0"

    after = study.review("user-1", ws, d, card_id, {"rating": 4, "tz": "UTC"}, NOW)
    assert after["card"] is None  # Easy graduated it, and today's one new card is used

    state = study.undo("user-1", ws, d, card_id, {"tz": "UTC"}, NOW + timedelta(seconds=5))
    assert state["card"]["id"] == card_id and state["card"]["status"] == "new"
    assert state["counts"]["new"] == 1  # the day's new card is given back
    restored = card_item(ws, d, first["id"])
    for field in ("fsrs", "newKey", "newOrder", "reps", "lapses"):
        assert restored[field] == before[field]
    assert "due" not in restored and "dueKey" not in restored
    assert boto3.resource("dynamodb").Table("reviews").scan()["Count"] == 0


def test_undo_a_review_restores_the_schedule(deck):
    base, ws, d = deck
    note = add(base)
    card_id = f"{note['id']}-0"
    study.review("user-1", ws, d, card_id, {"rating": 3}, NOW)
    mid = card_item(ws, d, note["id"])
    later = NOW + timedelta(minutes=11)
    study.review("user-1", ws, d, card_id, {"rating": 1}, later)

    state = study.undo("user-1", ws, d, card_id, {}, later)
    assert state["card"]["id"] == card_id
    restored = card_item(ws, d, note["id"])
    for field in ("fsrs", "due", "lastReview", "reps", "lapses"):
        assert restored[field] == mid[field]
    assert boto3.resource("dynamodb").Table("reviews").scan()["Count"] == 1

    # Undo again takes back the first review too.
    study.undo("user-1", ws, d, card_id, {}, later)
    assert card_item(ws, d, note["id"]).get("reps") == 0


def test_undo_is_refused_when_unavailable(deck):
    base, *_ = deck
    note = add(base)
    card_id = f"{note['id']}-0"
    path = f"{base}/cards/{card_id}/undo"
    assert call("POST", path, {}) == (409, {"error": "undo_unavailable"})  # never reviewed
    call("POST", f"{base}/cards/{card_id}/review", {"rating": 3})
    assert call("POST", path, {}, sub="user-2")[0] == 404
    status, body = call("POST", path, {})
    assert status == 200 and body["card"]["id"] == card_id

    # A review logged before undo existed has no saved state to go back to.
    call("POST", f"{base}/cards/{card_id}/review", {"rating": 3})
    tbl = boto3.resource("dynamodb").Table("reviews")
    log = tbl.scan()["Items"][0]
    tbl.update_item(
        Key={"ownerId": "user-1", "logKey": log["logKey"]}, UpdateExpression="REMOVE fsrsBefore"
    )
    assert call("POST", path, {}) == (409, {"error": "undo_unavailable"})


def test_undo_refused_if_the_card_changed_since(deck):
    base, ws, d = deck
    note = add(base)
    card_id = f"{note['id']}-0"
    study.review("user-1", ws, d, card_id, {"rating": 3}, NOW)
    notes.cards_table().update_item(
        Key={"ownerId": "user-1", "cardKey": notes.card_key(ws, d, note["id"], 0)},
        UpdateExpression="SET fsrs = :x",
        ExpressionAttributeValues={":x": card_item(ws, d, note["id"])["fsrs"].replace("1", "2", 1)},
    )
    with pytest.raises(Exception) as exc:
        study.undo("user-1", ws, d, card_id, {}, NOW)
    assert getattr(exc.value, "code", None) == "undo_unavailable"


def test_new_per_day_setting(deck):
    base, ws, d = deck
    path = f"/workspaces/{ws}/decks/{d}"
    assert call("GET", path)[1]["deck"]["newPerDay"] == 20  # default
    for bad in (-1, 10000, 2.5, "5", True, None):
        assert call("PATCH", path, {"newPerDay": bad}) == (400, {"error": "invalid_new_per_day"})
    add(base, "uno", "one")
    assert call("PATCH", path, {"newPerDay": 0})[0] == 200
    state = study.study_state("user-1", ws, d, None, NOW)
    assert state["card"] is None and state["counts"]["new"] == 0
    # Raising the limit mid-day makes more new cards available straight away.
    call("PATCH", path, {"newPerDay": 5})
    assert study.study_state("user-1", ws, d, None, NOW)["counts"]["new"] == 1


# ------------------------------------------------------------------ cloze


def test_cloze_module():
    from mochi_api import cloze

    text = "{{c1::Paris}} is the capital of {{c2::France::country}}; {{c1::Lyon}} isn't."
    assert cloze.numbers(text) == [1, 2]
    assert cloze.answer(text, 1) == "Paris, Lyon"
    assert cloze.answer(text, 2) == "France"
    assert cloze.plain(text) == "Paris is the capital of France; Lyon isn't."
    assert cloze.numbers("no clozes, {c1::x}") == []


def test_cloze_note_makes_one_card_per_number(deck):
    base, *_ = deck
    text = "The {{c1::mitochondria}} is the {{c2::powerhouse}} of the {{c3::cell::part}}."
    note = add(base, text, "Biology 101", style="cloze")
    assert [c["template"] for c in note["cards"]] == [0, 1, 2]
    assert deck_count(base) == 3
    for body, code in [
        ({"style": "cloze", "fields": {"front": "no deletions"}}, "cloze_required"),
        ({"style": "cloze", "fields": {"front": "{{c0::zero}}"}}, "invalid_cloze"),
        ({"style": "cloze", "fields": {"front": "{{c101::big}}"}}, "invalid_cloze"),
        ({"style": "cloze", "fields": {"front": "{{c1:: }}"}}, "empty_cloze"),
    ]:
        assert call("POST", f"{base}/notes", body) == (400, {"error": code})

    # Editing the text adds and removes cards to match the cloze numbers.
    path = f"{base}/notes/{note['id']}"
    call("POST", f"{base}/cards/{note['id']}-0/review", {"rating": 3})
    body = call("PATCH", path, {"fields": {"front": "The {{c1::mitochondria}} ... {{c4::ATP}}"}})[1]
    cards = body["note"]["cards"]
    assert [c["template"] for c in cards] == [0, 3]
    assert cards[0]["status"] == "learning"  # c1 kept its progress
    assert deck_count(base) == 2

    # Switching between cloze and front/back starts the cards over.
    body = call("PATCH", path, {"style": "basic", "fields": {"front": "mitochondria"}})[1]
    assert [(c["template"], c["status"]) for c in body["note"]["cards"]] == [(0, "new")]
    assert deck_count(base) == 1


def test_cloze_study_answers_and_choices(deck):
    base, ws, d = deck
    target = add(base, "{{c1::Paris}} is in {{c2::France}}", style="cloze")
    add(base, "{{c1::Berlin}} is in {{c2::Germany}}", style="cloze")
    add(base, "{{c1::Rome}} is in Italy", style="cloze")
    add(base, "hablar", "to speak")  # front/back cards aren't cloze options
    note = notes._note_item("user-1", ws, d, target["id"])
    assert study.answer_side(note, 1) == "France"
    opts = study.choices("user-1", ws, d, note, 0)
    assert sorted(opts) == ["Berlin", "Germany", "Paris", "Rome"]

    card = study.study_state("user-1", ws, d, None, NOW)["card"]
    assert card["id"] == f"{target['id']}-0" and card["style"] == "cloze"
    after = study.review("user-1", ws, d, f"{target['id']}-1", {"rating": 3}, NOW)
    assert after["counts"]["learning"] == 1


def test_cloze_import(deck):
    base, *_ = deck
    body = imp(
        base,
        [{"front": "{{c1::uno}} = one, {{c2::dos}} = two", "back": ""}, {"front": "no cloze"}],
        style="cloze",
    )[1]
    assert body["added"] == 1 and body["errors"] == [{"index": 1, "error": "cloze_required"}]
    assert deck_count(base) == 2


def test_import_matches_exported_note_ids(deck):
    base, *_ = deck
    note = add(base, "hablar", "speak")
    body = imp(base, [{"front": "hablar", "back": "to speak", "guid": note["id"]}])[1]
    assert (body["updated"], body["added"]) == (1, 0)
    assert "guid" not in call("GET", f"{base}/notes/{note['id']}")[1]["note"]
    # Anki GUIDs are kept and returned.
    added = imp(base, [{"front": "comer", "back": "to eat", "guid": "Qz1"}])[1]
    assert added["added"] == 1
    notes_ = call("GET", f"{base}/notes")[1]["notes"]
    assert [n.get("guid") for n in notes_ if n["fields"]["front"] == "comer"] == ["Qz1"]


def test_study_can_start_with_a_new_card(deck):
    base, ws, d = deck
    call("PATCH", f"/workspaces/{ws}/decks/{d}", {"newPerDay": 1})
    older = add(base, "hablar", "to speak")
    newest = add(base, "vivir", "to live", style="basic_reversed")
    first_id = newest["cards"][0]["id"]

    plain = call("GET", f"{base}/study")[1]
    assert plain["card"]["id"] == older["cards"][0]["id"]
    # Starts with the new card even though the day's one new card is another.
    state = call("GET", f"{base}/study", query={"first": first_id})[1]
    assert state["card"]["id"] == first_id
    assert state["counts"]["new"] == 2
    assert state["card"]["fields"]["front"] == "vivir"

    # Ignored once studied, and for bad or foreign IDs.
    assert call("POST", f"{base}/cards/{first_id}/review", {"rating": 3})[0] == 200

    def timeless(res):
        # The same state, ignoring the clock: "now" (and anything timed from it) can tick
        # over a second between two calls.
        status, body = res
        card = body["card"] and {k: v for k, v in body["card"].items() if k != "intervals"}
        return status, {**body, "now": None, "card": card}

    plain = timeless(call("GET", f"{base}/study"))
    for bad in (first_id, "nope", "a" * 32 + "-0", older["cards"][0]["id"].replace("-0", "-7")):
        assert timeless(call("GET", f"{base}/study", query={"first": bad})) == plain
    assert (
        call("GET", f"{base}/study", query={"first": older["cards"][0]["id"]}, sub="user-2")[0]
        == 404
    )


# ------------------------------------------------------------------ checking answers with Claude


class FakeMessages:
    def __init__(self, reply=None, error=None, stop="end_turn"):
        self.reply, self.error, self.stop, self.calls = reply, error, stop, []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        block = type("Block", (), {"type": "text", "text": json.dumps(self.reply)})()
        usage = type("Usage", (), {"input_tokens": 300, "output_tokens": 40})()
        return type("Message", (), {"content": [block], "stop_reason": self.stop, "usage": usage})()


@pytest.fixture
def claude(monkeypatch):
    from mochi_api import grading

    fake = FakeMessages({"verdict": "correct", "feedback": "B is the letter after A."})
    monkeypatch.setattr(grading, "_client", type("Client", (), {"messages": fake})())
    return fake


def test_grade_asks_claude_with_the_card(deck, claude):
    base, *_ = deck
    note = add(base, "What is the letter after A?", "the letter B")
    status, body = call("POST", f"{base}/cards/{note['id']}-0/grade", {"answer": " B "})
    assert status == 200
    assert body == {"verdict": "correct", "feedback": "B is the letter after A."}
    sent = claude.calls[0]
    assert sent["model"] == "us.anthropic.claude-haiku-4-5-20251001-v1:0"
    assert "effort" not in sent["output_config"]  # Haiku 4.5 rejects it
    assert sent["extra_body"] == {"anthropic_version": "bedrock-2023-05-31"}
    assert sent["output_config"]["format"]["type"] == "json_schema"
    text = sent["messages"][0]["content"]
    assert "<question>What is the letter after A?</question>" in text
    assert "<expected_answer>the letter B</expected_answer>" in text
    assert "<learner_answer>B</learner_answer>" in text


def test_grade_uses_the_side_each_card_asks(deck, claude):
    base, *_ = deck
    rev = add(base, "hablar", "to speak", style="basic_reversed")
    call("POST", f"{base}/cards/{rev['id']}-1/grade", {"answer": "habla"})
    assert "<question>to speak</question>" in claude.calls[-1]["messages"][0]["content"]
    assert "<expected_answer>hablar</expected_answer>" in claude.calls[-1]["messages"][0]["content"]
    cz = add(base, "The capital of {{c1::France}} is {{c2::Paris::city}}.", style="cloze")
    call("POST", f"{base}/cards/{cz['id']}-1/grade", {"answer": "paris!"})
    text = claude.calls[-1]["messages"][0]["content"]
    assert "<question>The capital of France is [city].</question>" in text
    assert "<expected_answer>Paris</expected_answer>" in text


def test_grade_rejects_bad_input_without_asking_claude(deck, claude):
    base, *_ = deck
    note = add(base)
    path = f"{base}/cards/{note['id']}-0/grade"
    for bad in ({}, {"answer": ""}, {"answer": "   "}, {"answer": 5}, {"answer": "x" * 501}):
        assert call("POST", path, bad) == (400, {"error": "invalid_answer"})
    assert call("POST", f"{base}/cards/{'a' * 32}-0/grade", {"answer": "x"})[0] == 404
    assert call("POST", path, {"answer": "x"}, sub="user-2")[0] == 404
    assert claude.calls == []


def test_grade_reports_unavailable_when_claude_fails(deck, claude):
    import anthropic

    base, *_ = deck
    path = f"{base}/cards/{add(base)['id']}-0/grade"
    claude.error = anthropic.APIConnectionError(request=None)
    assert call("POST", path, {"answer": "x"}) == (503, {"error": "grading_unavailable"})
    claude.error, claude.stop = None, "refusal"
    assert call("POST", path, {"answer": "x"}) == (503, {"error": "grading_unavailable"})
    claude.stop, claude.reply = "end_turn", {"verdict": "maybe", "feedback": ""}
    assert call("POST", path, {"answer": "x"}) == (503, {"error": "grading_unavailable"})


def test_grade_settings_follow_the_model(deck, claude, monkeypatch):
    base, *_ = deck
    path = f"{base}/cards/{add(base)['id']}-0/grade"
    monkeypatch.setenv("GRADER_MODEL", "us.anthropic.claude-haiku-5-5")
    call("POST", path, {"answer": "to talk"})
    sent = claude.calls[-1]
    assert sent["model"] == "us.anthropic.claude-haiku-5-5"
    assert sent["output_config"]["effort"] == "low"
    assert "extra_body" not in sent  # newer models take the SDK's API version


# ------------------------------------------------------------------ needs work


def card_summary(base, note_id, template=0):
    notes_ = call("GET", f"{base}/notes")[1]["notes"]
    note = next(n for n in notes_ if n["id"] == note_id)
    return note["cards"][template]


def test_again_in_study_marks_a_card_needs_work_until_answered_right(deck):
    base, ws, d = deck
    note = add(base)
    card_id = f"{note['id']}-0"
    first = card_summary(base, note["id"])
    assert first["needsWork"] is False and first["misses"] == 0

    study.review("user-1", ws, d, card_id, {"rating": 1}, NOW)
    assert card_summary(base, note["id"])["needsWork"] is True
    assert card_summary(base, note["id"])["misses"] == 1

    later = NOW + timedelta(minutes=2)
    study.review("user-1", ws, d, card_id, {"rating": 3}, later)
    summary = card_summary(base, note["id"])
    assert summary["needsWork"] is False and summary["misses"] == 1

    # Undo puts both back: first the Good, then the Again.
    study.undo("user-1", ws, d, card_id, {}, later)
    assert card_summary(base, note["id"])["needsWork"] is True
    study.undo("user-1", ws, d, card_id, {}, later)
    summary = card_summary(base, note["id"])
    assert summary["needsWork"] is False and summary["misses"] == 0


def test_practice_records_needs_work_without_changing_the_schedule(deck):
    base, ws, d = deck
    note = add(base)
    card_id = f"{note['id']}-0"
    path = f"{base}/cards/{card_id}/practice"
    study.review("user-1", ws, d, card_id, {"rating": 4}, NOW)  # Easy: to review
    schedule = {k: card_item(ws, d, note["id"])[k] for k in ("fsrs", "due", "reps", "lapses")}

    status, body = call("POST", path, {"again": True})
    assert status == 200 and body["needsWorkBefore"] is False
    assert body["card"]["needsWork"] is True and body["card"]["misses"] == 1
    assert {k: card_item(ws, d, note["id"])[k] for k in schedule} == schedule

    # Got it clears it; undoing that brings it back.
    assert call("POST", path, {"again": False})[1]["card"]["needsWork"] is False
    undone = call("POST", path, {"again": False, "undo": True, "needsWorkBefore": True})[1]
    assert undone["card"]["needsWork"] is True and undone["card"]["misses"] == 1
    # Undoing the Again takes back the miss too.
    undone = call("POST", path, {"again": True, "undo": True, "needsWorkBefore": False})[1]
    assert undone["card"]["needsWork"] is False and undone["card"]["misses"] == 0
    assert {k: card_item(ws, d, note["id"])[k] for k in schedule} == schedule

    assert call("POST", path, {})[0] == 400
    assert call("POST", path, {"again": "yes"})[0] == 400
    assert call("POST", f"{base}/cards/{'a' * 32}-0/practice", {"again": True})[0] == 404
    assert call("POST", path, {"again": True}, sub="user-2")[0] == 404


def test_due_review_cards_come_weakest_first(deck):
    base, ws, d = deck
    a, b, c = (add(base, w, w.upper()) for w in ("uno", "dos", "tres"))
    for n in (a, b, c):
        study.review("user-1", ws, d, f"{n['id']}-0", {"rating": 4}, NOW)
    # c: last answer Again (needs work). b: missed twice before, right since.
    call("POST", f"{base}/cards/{c['id']}-0/practice", {"again": True})
    for again in (True, True, False):
        call("POST", f"{base}/cards/{b['id']}-0/practice", {"again": again})

    later = NOW + timedelta(days=365)
    order = []
    for _ in range(3):
        state = study.study_state("user-1", ws, d, None, later)
        order.append(state["card"]["fields"]["front"])
        study.review("user-1", ws, d, state["card"]["id"], {"rating": 4}, later)
    assert order == ["tres", "dos", "uno"]
