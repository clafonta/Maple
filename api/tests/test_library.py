"""The published Library: anyone reads it, only the admins group publishes or removes."""

from maple_api import accounts, library
from tests.test_cards import add, call

ADMIN = "[admins]"


def test_groups_claim_formats():
    assert library.groups({"cognito:groups": "[admins]"}) == {"admins"}
    assert library.groups({"cognito:groups": "[editors admins]"}) == {"editors", "admins"}
    assert library.groups({"cognito:groups": ["admins"]}) == {"admins"}
    assert library.groups({}) == set()
    assert not library.is_admin({"cognito:groups": "[administrators]"})


def test_only_admins_publish(deck):
    base, _, _ = deck
    add(base, "hablar", "to speak")
    assert call("POST", f"{base}/publish", {"topic": "Languages"}) == (403, {"error": "forbidden"})
    status, _ = call("POST", f"{base}/publish", {"topic": "Languages"}, groups="[editors]")
    assert status == 403
    assert call("GET", "/library")[1] == {"decks": []}


def test_publish_lists_and_updates(deck):
    base, _, d = deck
    add(base, "hablar", "to speak")
    add(base, "{{c1::Madrid}} is the capital", "", style="cloze")
    add(base, "comer", "to eat", style="basic_reversed")
    status, body = call(
        "POST",
        f"{base}/publish",
        {"topic": "Languages", "name": "Spanish: Verbs", "description": "First verbs."},
        groups=ADMIN,
    )
    assert status == 200, body
    assert body["updated"] is False and body["skipped"] == 0
    assert body["deck"]["id"] == d
    assert body["deck"]["cards"] == [
        ["hablar", "to speak"],
        ["{{c1::Madrid}} is the capital", "", "cloze"],
        ["comer", "to eat", "basic_reversed"],
    ]

    # Anyone can read it: no sign-in claims at all.
    status, listed = call("GET", "/library", sub="")
    assert status == 200 and listed["decks"][0]["name"] == "Spanish: Verbs"

    # Publishing again updates the same entry.
    add(base, "vivir", "to live")
    status, body = call("POST", f"{base}/publish", {"topic": "Languages"}, groups=ADMIN)
    assert body["updated"] is True
    decks = call("GET", "/library")[1]["decks"]
    assert len(decks) == 1 and decks[0]["name"] == "Verbs" and len(decks[0]["cards"]) == 4
    assert decks[0]["publishedAt"] <= decks[0]["updatedAt"]


def test_publish_checks(deck):
    base, _, _ = deck
    assert call("POST", f"{base}/publish", {"topic": "Languages"}, groups=ADMIN) == (
        400,
        {"error": "nothing_to_publish"},
    )
    add(base)
    assert call("POST", f"{base}/publish", {"topic": "Cooking"}, groups=ADMIN)[1] == {
        "error": "invalid_topic"
    }
    # An admin publishes only their own decks.
    status, _ = call("POST", f"{base}/publish", {"topic": "Languages"}, sub="user-2", groups=ADMIN)
    assert status == 404


def test_unpublish(deck):
    base, _, d = deck
    add(base)
    call("POST", f"{base}/publish", {"topic": "Languages"}, groups=ADMIN)
    assert call("DELETE", f"/library/{d}")[0] == 403
    assert call("DELETE", f"/library/{d}", groups=ADMIN) == (200, {"status": "deleted"})
    assert call("GET", "/library")[1] == {"decks": []}
    assert call("DELETE", f"/library/{d}", groups=ADMIN)[1] == {"error": "library_deck_not_found"}


def test_me_says_whether_admin(aws):
    accounts.record_sign_in("user-1", "+14155550134")
    assert call("GET", "/me")[1]["account"]["admin"] is False
    assert call("GET", "/me", groups=ADMIN)[1]["account"]["admin"] is True
