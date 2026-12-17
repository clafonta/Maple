"""Notes, cards, answers and reset, against moto's in-memory DynamoDB (real boto3 calls, GSIs and
condition expressions included)."""

import json

import boto3
import pytest
from moto import mock_aws

from mochi_api import accounts, app, decks, notes, starter, study, workspaces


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
        ("ACCOUNTS_TABLE", "accounts"),
    ]:
        monkeypatch.setenv(env, name)
    caches = [
        workspaces.table,
        decks.table,
        notes.notes_table,
        notes.cards_table,
        notes.reviews_table,
        accounts.table,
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
        ddb.create_table(
            TableName="accounts",
            AttributeDefinitions=[{"AttributeName": "userId", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "userId", "KeyType": "HASH"}],
            BillingMode="PAY_PER_REQUEST",
        )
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
    assert basic["cards"][0] == {
        "id": f"{basic['id']}-0",
        "template": 0,
        "needsWork": False,
        "misses": 0,
        "streak": 0,
    }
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
    base, ws, d = deck
    note = add(base, style="basic_reversed")
    # Rating history from when Mochi scheduled reviews is deleted along with the note.
    key = notes.card_key(ws, d, note["id"], 0)
    notes.reviews_table().put_item(
        Item={"ownerId": "user-1", "logKey": f"{key}#2026-12-01T00:00:00.000000+00:00"}
    )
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
        call("POST", f"{base}/cards/{note['id']}-0/answer", {"again": True}, sub="user-2")[0] == 404
    )


def test_deck_and_workspace_updates_against_real_expressions(deck):
    """The deck and workspace tests use simple fakes; check their update expressions here."""
    _, ws, d = deck
    status, body = call(
        "PATCH", f"/workspaces/{ws}/decks/{d}", {"name": "Verbos", "description": "x"}
    )
    assert status == 200 and body["deck"]["description"] == "x"
    assert call("PATCH", f"/workspaces/{ws}", {"name": "Español"})[0] == 200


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
    call("POST", f"{base}/cards/{note['id']}-0/answer", {"again": True})

    # Update (default): matched on the front within the same style; progress kept.
    _, body = imp(base, [{"front": "hablar", "back": "to speak"}])
    assert (body["updated"], body["added"]) == (1, 0)
    after = call("GET", f"{base}/notes/{note['id']}")[1]["note"]
    assert after["fields"]["back"] == "to speak"
    assert after["tags"] == ["verbs"]  # no tags in the row: kept
    assert after["cards"][0]["needsWork"] is True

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
    call("POST", f"{base}/cards/{note['id']}-0/answer", {"again": True})
    body = call("PATCH", path, {"fields": {"front": "The {{c1::mitochondria}} ... {{c4::ATP}}"}})[1]
    cards = body["note"]["cards"]
    assert [c["template"] for c in cards] == [0, 3]
    assert cards[0]["needsWork"] is True  # c1 kept its record
    assert deck_count(base) == 2

    # Switching between cloze and front/back replaces the cards.
    body = call("PATCH", path, {"style": "basic", "fields": {"front": "mitochondria"}})[1]
    assert [(c["template"], c["needsWork"]) for c in body["note"]["cards"]] == [(0, False)]
    assert deck_count(base) == 1


def test_cloze_cards_ask_for_their_own_deletion(deck):
    base, ws, d = deck
    target = add(base, "{{c1::Paris}} is in {{c2::France}}", style="cloze")
    note = notes._note_item("user-1", ws, d, target["id"])
    assert study.answer_side(note, 0) == "Paris"
    assert study.answer_side(note, 1) == "France"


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


def test_answers_mark_a_card_needs_work_until_answered_right(deck):
    base, *_ = deck
    note = add(base)
    path = f"{base}/cards/{note['id']}-0/answer"

    status, body = call("POST", path, {"again": True})
    assert status == 200 and body["needsWorkBefore"] is False
    assert body["card"]["needsWork"] is True and body["card"]["misses"] == 1
    assert card_summary(base, note["id"])["needsWork"] is True

    # Got it clears it; undoing that brings it back.
    assert call("POST", path, {"again": False})[1]["card"]["needsWork"] is False
    undone = call("POST", path, {"again": False, "undo": True, "needsWorkBefore": True})[1]
    assert undone["card"]["needsWork"] is True and undone["card"]["misses"] == 1
    # Undoing the Again takes back the miss too.
    undone = call("POST", path, {"again": True, "undo": True, "needsWorkBefore": False})[1]
    assert undone["card"]["needsWork"] is False and undone["card"]["misses"] == 0

    assert call("POST", path, {})[0] == 400
    assert call("POST", path, {"again": "yes"})[0] == 400
    assert call("POST", f"{base}/cards/{'a' * 32}-0/answer", {"again": True})[0] == 404
    assert call("POST", path, {"again": True}, sub="user-2")[0] == 404


def test_reset_clears_needs_work_and_misses_for_one_deck_only(deck):
    base, ws, _ = deck
    a, b = add(base, "uno", "one"), add(base, "dos", "two", style="basic_reversed")
    other = call("POST", f"/workspaces/{ws}/decks", {"name": "Other"})[1]["deck"]["id"]
    other_base = f"/workspaces/{ws}/decks/{other}"
    c = add(other_base, "tres", "three")
    for card in (f"{a['id']}-0", f"{b['id']}-1", f"{b['id']}-1"):
        call("POST", f"{base}/cards/{card}/answer", {"again": True})
    call("POST", f"{other_base}/cards/{c['id']}-0/answer", {"again": True})

    assert call("POST", f"{base}/reset") == (200, {"cleared": 2})
    for n in call("GET", f"{base}/notes")[1]["notes"]:
        assert all(not card["needsWork"] and card["misses"] == 0 for card in n["cards"])
    # The cards are all still there, and the other deck keeps its record.
    assert deck_count(base) == 3
    assert card_summary(other_base, c["id"])["needsWork"] is True

    assert call("POST", f"{base}/reset") == (200, {"cleared": 0})
    assert call("POST", f"{base}/reset", sub="user-2")[0] == 404


def test_streak_counts_right_answers_in_a_row(deck):
    base, *_ = deck
    note = add(base)
    path = f"{base}/cards/{note['id']}-0/answer"
    for n in (1, 2, 3):
        body = call("POST", path, {"again": False})[1]
        assert body["card"]["streak"] == n and body["streakBefore"] == n - 1
    # A miss starts it over; undoing the miss brings the streak back.
    body = call("POST", path, {"again": True})[1]
    assert body["card"]["streak"] == 0 and body["streakBefore"] == 3
    undo = {"again": True, "undo": True, "needsWorkBefore": False, "streakBefore": 3}
    assert call("POST", path, undo)[1]["card"]["streak"] == 3
    bad = {"again": True, "undo": True, "needsWorkBefore": False, "streakBefore": -1}
    assert call("POST", path, bad)[0] == 400

    # Reset forgets the streak too.
    assert call("POST", f"{base}/reset") == (200, {"cleared": 1})
    assert card_summary(base, note["id"])["streak"] == 0


# ------------------------------------------------------------------ starter workspaces


def starter_summary(sub):
    """{workspace: {deck: card count}} as the API lists them."""
    out = {}
    for ws in call("GET", "/workspaces", sub=sub)[1]["workspaces"]:
        listed = call("GET", f"/workspaces/{ws['id']}/decks", sub=sub)[1]["decks"]
        out[ws["name"]] = {d["name"]: d["cardCount"] for d in listed}
    return out


def test_new_accounts_get_the_starter_workspaces_once(aws):
    accounts.record_sign_in("new-user", "+14155550100")
    expected = {
        "English to Spanish": {"Simple": 10, "Advanced": 10},
        "Organic Chemistry": {"Lecture 1": 8, "Lecture 2": 10},
    }
    assert starter_summary("new-user") == expected
    names = [w["name"] for w in call("GET", "/workspaces", sub="new-user")[1]["workspaces"]]
    assert names == ["English to Spanish", "Organic Chemistry"]
    # Listing again adds nothing, even after a starter workspace is renamed.
    ws = call("GET", "/workspaces", sub="new-user")[1]["workspaces"][0]
    call("PATCH", f"/workspaces/{ws['id']}", {"name": "Spanish"}, sub="new-user")
    assert len(call("GET", "/workspaces", sub="new-user")[1]["workspaces"]) == 2
    assert starter.seed("new-user") == 0


def test_starter_skips_names_the_account_already_has(aws):
    accounts.record_sign_in("old-user", "+14155550101")
    # An account from before sign-in records existed gets nothing (and isn't created).
    assert starter.seed("no-account") == 0
    assert accounts.get_account("no-account") is None
    call("POST", "/workspaces", {"name": "organic chemistry"}, sub="old-user")
    names = [w["name"] for w in call("GET", "/workspaces", sub="old-user")[1]["workspaces"]]
    assert sorted(names) == ["English to Spanish", "organic chemistry"]


def test_starter_cards_are_all_valid():
    for _ws, ws_decks in starter.STARTER:
        for _deck, _description, cards in ws_decks:
            assert all(front.strip() and back.strip() for front, back in cards)
            assert len({front for front, _ in cards}) == len(cards)


# ------------------------------------------------------------------ deleting a workspace


def test_delete_workspace_removes_everything_in_it_and_nothing_else(deck):
    base, ws, d = deck
    note = add(base, style="basic_reversed")
    add(base, "comer", "to eat")
    second = call("POST", f"/workspaces/{ws}/decks", {"name": "Second"})[1]["deck"]["id"]
    add(f"/workspaces/{ws}/decks/{second}", "uno", "one")
    key = notes.card_key(ws, d, note["id"], 0)
    notes.reviews_table().put_item(
        Item={"ownerId": "user-1", "logKey": f"{key}#2026-12-01T00:00:00.000000+00:00"}
    )
    # Another workspace, and another user's, stay untouched.
    other = call("POST", "/workspaces", {"name": "Other"})[1]["workspace"]["id"]
    od = call("POST", f"/workspaces/{other}/decks", {"name": "Kept"})[1]["deck"]["id"]
    add(f"/workspaces/{other}/decks/{od}", "dos", "two")
    theirs = call("POST", "/workspaces", {"name": "Theirs"}, sub="user-2")[1]["workspace"]["id"]

    assert call("DELETE", f"/workspaces/{ws}", sub="user-2")[0] == 404
    assert call("DELETE", f"/workspaces/{ws}") == (
        200,
        {"status": "deleted", "decks": 2, "cards": 4},
    )
    assert call("GET", f"/workspaces/{ws}")[0] == 404
    assert call("GET", f"{base}/notes")[0] == 404
    assert call("DELETE", f"/workspaces/{ws}")[0] == 404

    def keys(table, name):
        rows = boto3.resource("dynamodb").Table(table).scan()["Items"]
        return [r[name] for r in rows]

    assert all(not k.startswith(ws) for k in keys("cards", "cardKey"))
    assert all(not k.startswith(ws) for k in keys("notes", "noteKey"))
    assert keys("reviews", "logKey") == []
    assert len(keys("cards", "cardKey")) == 1  # the other workspace's card
    assert [w["name"] for w in call("GET", "/workspaces")[1]["workspaces"]] == ["Other"]
    assert call("GET", f"/workspaces/{theirs}", sub="user-2")[0] == 200
