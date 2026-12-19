"""Tests for quizlet_export.py (no browser, no AWS: Library publishing runs against moto).

uv run --no-project --with pytest --with moto --with boto3 pytest -q quizlet
"""

import json

import boto3
import pytest
import quizlet_export as qe
from moto import mock_aws

URL = "https://quizlet.com/756834681/level-chinese-level-l-%E8%AF%8D%E6%B1%87-flash-cards/"


def deck(**over):
    d = {
        "id": "quizlet-756834681",
        "name": "Level L 词汇",
        "topic": "Languages",
        "description": "",
        "source": URL,
        "cards": [["cup (measure word)", "杯"], ["not only…but also", "不仅…还…"]],
    }
    return {**d, **over}


def test_set_id():
    assert qe.set_id(URL) == "756834681"
    with pytest.raises(qe.ExportError):
        qe.set_id("https://example.com/756834681/x/")
    with pytest.raises(qe.ExportError):
        qe.set_id("https://quizlet.com/latest")


def test_slug_and_clean():
    assert qe.slug("Level Chinese-Level L 词汇") == "level-chinese-level-l"
    assert qe.slug("词汇") == "set"
    assert qe.clean(" a\tb\n c ") == "a b c"


def test_pair_cards_by_card_not_position():
    sides = [["首", "measure word of poems"], ["", "an image-only term"], ["杯", "cup"], ["x"]]
    cards, skipped = qe.pair_cards(sides)
    assert cards == [["首", "measure word of poems"], ["杯", "cup"]]
    assert skipped == 2
    assert qe.pair_cards(sides, swap=True)[0][0] == ["measure word of poems", "首"]


def test_check_deck():
    qe.check_deck(deck())
    for bad in (
        deck(topic="Cooking"),
        deck(name=""),
        deck(cards=[]),
        deck(cards=[["front only", ""]]),
        deck(cards=[["a", "b"]] * (qe.MAX_CARDS + 1)),
    ):
        with pytest.raises(qe.ExportError):
            qe.check_deck(bad)


@pytest.fixture
def table(monkeypatch):
    monkeypatch.setenv("AWS_ACCESS_KEY_ID", "testing")
    monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "testing")
    with mock_aws():
        ddb = boto3.resource("dynamodb", region_name="us-east-1")
        yield ddb.create_table(
            TableName="maple-api-preview-library",
            AttributeDefinitions=[{"AttributeName": "deckId", "AttributeType": "S"}],
            KeySchema=[{"AttributeName": "deckId", "KeyType": "HASH"}],
            BillingMode="PAY_PER_REQUEST",
        )


def test_publish_then_update_keeps_published_at(table):
    first = qe.publish(deck(), "preview", table)
    assert first["publishedBy"] == "quizlet_export.py" and first["source"] == URL
    stored = table.get_item(Key={"deckId": "quizlet-756834681"})["Item"]
    assert stored["cards"] == deck()["cards"] and stored["topic"] == "Languages"
    second = qe.publish(deck(name="Level L"), "preview", table)
    assert second["publishedAt"] == first["publishedAt"]
    assert table.get_item(Key={"deckId": "quizlet-756834681"})["Item"]["name"] == "Level L"


def test_production_asks_first(table, monkeypatch):
    monkeypatch.setattr("builtins.input", lambda _: "no")
    with pytest.raises(qe.ExportError, match="nothing was published"):
        qe.publish(deck(), "production", table)
    assert "Item" not in table.get_item(Key={"deckId": "quizlet-756834681"})
    monkeypatch.setattr("builtins.input", lambda _: "production")
    qe.publish(deck(), "production", table)
    assert "Item" in table.get_item(Key={"deckId": "quizlet-756834681"})


def test_unpublish(table):
    qe.publish(deck(), "preview", table)
    qe.unpublish("quizlet-756834681", "preview", table)
    with pytest.raises(qe.ExportError):
        qe.unpublish("quizlet-756834681", "preview", table)


def test_main_publishes_a_json_export(tmp_path, table, monkeypatch):
    path = tmp_path / "x.json"
    path.write_text(json.dumps(deck()), encoding="utf-8")
    monkeypatch.setattr(qe, "library_table", lambda env, profile, region: table)
    assert qe.main([str(path), "--publish", "preview"]) == 0
    path.write_text(json.dumps(deck(topic="Cooking")), encoding="utf-8")
    assert qe.main([str(path), "--publish", "preview"]) == 1
