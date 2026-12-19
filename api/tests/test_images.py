"""Card images: upload forms, saving images on notes, and deleting them with their note."""

import boto3
import pytest

from maple_api import media
from tests.test_cards import call

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 64


class FakeRekognition:
    """Stands in for Amazon Rekognition: returns the labels a test sets."""

    def __init__(self):
        self.labels: list[dict] = []
        self.calls: list[dict] = []

    def detect_moderation_labels(self, **kwargs):
        self.calls.append(kwargs)
        return {"ModerationLabels": self.labels}


@pytest.fixture(autouse=True)
def rek(monkeypatch):
    fake = FakeRekognition()
    monkeypatch.setattr(media, "rekognition", lambda: fake)
    return fake


def upload(ws: str, owner: str = "user-1", kind: str = "image/png", checked: bool = True) -> str:
    """Ask for an upload, put the file where the form points, and have it checked, as the
    browser does."""
    status, body = call("POST", f"/workspaces/{ws}/images", {"type": kind}, sub=owner)
    assert status == 201
    up = body["upload"]
    assert up["fields"]["Content-Type"] == kind and up["fields"]["tagging"] == media_pending()
    boto3.client("s3").put_object(
        Bucket="media",
        Key=up["fields"]["key"],
        Body=PNG,
        ContentType=kind,
        Tagging="state=pending",
    )
    if checked:
        assert call("POST", f"/workspaces/{ws}/images/{up['id']}/check", sub=owner)[0] == 200
    return up["id"]


def media_pending() -> str:
    from maple_api import media

    return media.PENDING


def tags(key: str) -> dict:
    res = boto3.client("s3").get_object_tagging(Bucket="media", Key=key)
    return {t["Key"]: t["Value"] for t in res["TagSet"]}


def exists(key: str) -> bool:
    res = boto3.client("s3").list_objects_v2(Bucket="media", Prefix=key)
    return res.get("KeyCount", 0) > 0


def test_upload_form_is_scoped_and_typed(deck):
    _, ws, _ = deck
    assert call("POST", f"/workspaces/{ws}/images", {"type": "image/png"})[0] == 201
    _status, body = call("POST", f"/workspaces/{ws}/images", {"type": "image/jpeg"})
    up = body["upload"]
    assert up["fields"]["key"] == f"img/user-1/{ws}/{up['id']}"
    # Rekognition can't read WebP or GIF.
    assert call("POST", f"/workspaces/{ws}/images", {"type": "image/webp"})[0] == 400
    assert call("POST", f"/workspaces/{ws}/images", {"type": "image/gif"})[0] == 400
    # Someone else's workspace.
    assert call("POST", f"/workspaces/{ws}/images", {"type": "image/png"}, sub="user-2")[0] == 404


def test_note_with_images_keeps_them_and_links_them(deck):
    base, ws, _ = deck
    img = upload(ws)
    key = f"img/user-1/{ws}/{img}"
    assert tags(key) == {"state": "pending", "moderation": "passed"}
    status, body = call(
        "POST",
        f"{base}/notes",
        {"style": "basic", "fields": {"front": "", "frontImage": img, "back": "France"}},
    )
    assert status == 201
    note = body["note"]
    assert note["fields"]["frontImage"] == img and note["fields"]["front"] == ""
    assert key in note["images"]["front"] and "back" not in note["images"]
    assert tags(key) == {"moderation": "passed"}  # saved: no longer expires
    listed = call("GET", f"{base}/notes")[1]["notes"][0]
    assert listed["fields"]["frontImage"] == img


def test_a_side_needs_text_or_an_image(deck):
    base, ws, _ = deck
    status, body = call(
        "POST", f"{base}/notes", {"style": "basic", "fields": {"front": "", "back": "x"}}
    )
    assert (status, body["error"]) == (400, "front_required")
    img = upload(ws)
    body = {"style": "basic_reversed", "fields": {"front": "France", "back": "", "backImage": img}}
    assert call("POST", f"{base}/notes", body)[0] == 201


def test_images_must_be_uploaded_to_this_workspace(deck):
    base, _, _ = deck
    never = "a" * 32
    body = {"style": "basic", "fields": {"front": "", "frontImage": never, "back": "x"}}
    assert call("POST", f"{base}/notes", body)[1]["error"] == "invalid_image"
    body["fields"]["frontImage"] = "not-an-id"
    assert call("POST", f"{base}/notes", body)[1]["error"] == "invalid_image"
    # Another workspace's image can't be used here.
    other_ws = call("POST", "/workspaces", {"name": "Other"})[1]["workspace"]["id"]
    body["fields"]["frontImage"] = upload(other_ws)
    assert call("POST", f"{base}/notes", body)[1]["error"] == "invalid_image"


def test_replacing_removing_and_deleting_images(deck):
    base, ws, _ = deck
    first, second = upload(ws), upload(ws)
    note = call(
        "POST",
        f"{base}/notes",
        {"style": "basic", "fields": {"front": "Flag", "frontImage": first}},
    )[1]["note"]
    # Replace the image: the old one is deleted.
    note = call("PATCH", f"{base}/notes/{note['id']}", {"fields": {"frontImage": second}})[1][
        "note"
    ]
    assert note["fields"]["frontImage"] == second
    assert not exists(f"img/user-1/{ws}/{first}") and exists(f"img/user-1/{ws}/{second}")
    # Editing text keeps the image.
    note = call("PATCH", f"{base}/notes/{note['id']}", {"fields": {"front": "Flag!"}})[1]["note"]
    assert note["fields"]["frontImage"] == second
    # Remove it.
    note = call("PATCH", f"{base}/notes/{note['id']}", {"fields": {"frontImage": None}})[1]["note"]
    assert "frontImage" not in note["fields"] and note["images"] == {}
    assert not exists(f"img/user-1/{ws}/{second}")
    # Deleting a note deletes its image.
    third = upload(ws)
    n = call(
        "POST", f"{base}/notes", {"style": "basic", "fields": {"front": "x", "backImage": third}}
    )[1]["note"]
    assert call("DELETE", f"{base}/notes/{n['id']}")[0] in (200, 204)
    assert not exists(f"img/user-1/{ws}/{third}")


def test_deleting_a_workspace_deletes_its_images(deck):
    base, ws, _ = deck
    img = upload(ws)
    call("POST", f"{base}/notes", {"style": "basic", "fields": {"front": "x", "frontImage": img}})
    upload(ws)  # never saved
    assert call("DELETE", f"/workspaces/{ws}")[0] == 200
    assert not exists(f"img/user-1/{ws}/")


@pytest.mark.parametrize("kind", ["image/jpeg"])
def test_other_image_types(deck, kind):
    base, ws, _ = deck
    img = upload(ws, kind=kind)
    body = {"style": "basic", "fields": {"front": "", "frontImage": img, "back": "x"}}
    assert call("POST", f"{base}/notes", body)[0] == 201


# ------------------------------------------------------------------ moderation


def test_flagged_images_are_refused_and_deleted(deck, rek):
    _base, ws, _ = deck
    rek.labels = [
        {"Name": "Explicit Nudity", "ParentName": "Explicit", "Confidence": 97.0},
        {"Name": "Explicit", "ParentName": "", "Confidence": 97.0},
    ]
    img = upload(ws, checked=False)
    status, body = call("POST", f"/workspaces/{ws}/images/{img}/check")
    assert (status, body["error"]) == (422, "image_not_allowed")
    assert not exists(f"img/user-1/{ws}/{img}")
    call_ = rek.calls[-1]
    assert call_["Image"]["S3Object"] == {"Bucket": "media", "Name": f"img/user-1/{ws}/{img}"}


def test_unchecked_images_cannot_be_saved(deck):
    base, ws, _ = deck
    img = upload(ws, checked=False)
    body = {"style": "basic", "fields": {"front": "", "frontImage": img, "back": "x"}}
    assert call("POST", f"{base}/notes", body)[1]["error"] == "invalid_image"


def test_checking_someone_elses_or_a_missing_image(deck):
    _, ws, _ = deck
    img = upload(ws, checked=False)
    assert call("POST", f"/workspaces/{ws}/images/{img}/check", sub="user-2")[0] == 404
    assert call("POST", f"/workspaces/{ws}/images/{'b' * 32}/check")[1]["error"] == "invalid_image"
    assert call("POST", f"/workspaces/{ws}/images/nope/check")[1]["error"] == "invalid_image"


@pytest.mark.parametrize(
    "labels, blocked",
    [
        ([{"Name": "Blood & Gore", "ParentName": "Violence", "Confidence": 88}], ["Blood & Gore"]),
        ([{"Name": "Nazi Party", "ParentName": "Hate Symbols", "Confidence": 90}], ["Nazi Party"]),
        (
            [{"Name": "Explicit Sexual Activity", "ParentName": "Explicit", "Confidence": 75}],
            ["Explicit Sexual Activity"],
        ),
        # Allowed in study cards: anatomy and art, swimwear, alcohol, tobacco, weapons alone.
        (
            [
                {
                    "Name": "Exposed Male Nipple",
                    "ParentName": "Non-Explicit Nudity of Intimate parts and Kissing",
                    "Confidence": 95,
                }
            ],
            [],
        ),
        ([{"Name": "Swimwear or Underwear", "ParentName": "", "Confidence": 99}], []),
        ([{"Name": "Alcoholic Beverages", "ParentName": "Alcohol", "Confidence": 99}], []),
        ([{"Name": "Smoking", "ParentName": "Drugs & Tobacco", "Confidence": 99}], []),
        ([{"Name": "Weapons", "ParentName": "Violence", "Confidence": 99}], []),
        # Below the confidence bar.
        ([{"Name": "Explicit Nudity", "ParentName": "Explicit", "Confidence": 55}], []),
    ],
)
def test_blocked_labels(labels, blocked):
    assert media.blocked_labels(labels) == blocked


def test_allowed_labels_pass_the_check(deck, rek):
    base, ws, _ = deck
    rek.labels = [{"Name": "Alcoholic Beverages", "ParentName": "Alcohol", "Confidence": 99}]
    img = upload(ws)
    body = {"style": "basic", "fields": {"front": "", "frontImage": img, "back": "Wine"}}
    assert call("POST", f"{base}/notes", body)[0] == 201
