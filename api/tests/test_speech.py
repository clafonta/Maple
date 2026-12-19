"""Answers read aloud: Polly once per text and voice, then the bucket; capped per day."""

import base64
import io
import json

import pytest

from maple_api import app, speech


class FakePolly:
    def __init__(self):
        self.calls = []

    def synthesize_speech(self, **kwargs):
        self.calls.append(kwargs)
        return {"AudioStream": io.BytesIO(f"mp3:{kwargs['Text']}".encode())}


@pytest.fixture
def polly(aws, monkeypatch):
    fake = FakePolly()
    monkeypatch.setattr(speech, "polly", lambda: fake)
    return fake


def get(text, lang=None, ip="198.51.100.7", voice=None):
    query = {"text": text}
    if lang:
        query["lang"] = lang
    if voice:
        query["voice"] = voice
    event = {
        "rawPath": "/speech",
        "queryStringParameters": query,
        "requestContext": {"http": {"method": "GET", "path": "/speech", "sourceIp": ip}},
    }
    return app.handler(event, None)


def test_speaks_in_the_languages_voice_and_caches(polly):
    res = get("你好", "zh-CN")
    assert res["statusCode"] == 200
    assert res["headers"]["Content-Type"] == "audio/mpeg"
    assert "immutable" in res["headers"]["Cache-Control"]
    assert res["isBase64Encoded"] is True
    assert base64.b64decode(res["body"]) == "mp3:你好".encode()
    assert polly.calls[0]["VoiceId"] == "Zhiyu" and polly.calls[0]["Engine"] == "neural"

    # Again, from anyone: read from the bucket, not made again.
    res = get("你好", "zh-CN", ip="203.0.113.9")
    assert base64.b64decode(res["body"]) == "mp3:你好".encode()
    assert len(polly.calls) == 1


def test_voices(polly):
    get("hola", "es-ES")
    get("hello")  # no language: English
    get("さくら", "ja-JP")
    assert [(c["VoiceId"], c["Engine"]) for c in polly.calls] == [
        ("Mia", "generative"),
        ("Ruth", "generative"),
        ("Kazuha", "neural"),
    ]


def test_chosen_voice(polly):
    get("hola", "es-ES", voice="Lucia")
    get("hola", "es-ES")  # the default voice: made separately, not the cached Lucia
    get("こんにちは", "ja-JP", voice="Takumi")
    assert [(c["VoiceId"], c["LanguageCode"]) for c in polly.calls] == [
        ("Lucia", "es-ES"),
        ("Mia", "es-MX"),
        ("Takumi", "ja-JP"),
    ]
    res = get("hola", "es-ES", voice="Kazuha")  # not a Spanish voice
    assert res["statusCode"] == 400 and json.loads(res["body"]) == {"error": "invalid_voice"}


def test_the_app_has_the_same_voices():
    """src/lib/voices.json is the app's copy of this list (the web build can't see api/)."""
    from pathlib import Path

    root = Path(__file__).resolve().parents[2]
    api_copy = (root / "api/src/maple_api/voices.json").read_text()
    app_copy = (root / "src/lib/voices.json").read_text()
    assert json.loads(app_copy) == json.loads(api_copy), (
        "copy api/src/maple_api/voices.json to src/lib/voices.json"
    )


def test_every_voice_has_a_default_and_a_known_engine():
    for entry in speech.CATALOG.values():
        assert entry["voices"] and entry["name"] and entry["sample"]
        for v in entry["voices"]:
            assert v["engine"] in ("generative", "neural") and v["label"]


def test_checks_input(polly):
    def error(res):
        return res["statusCode"], json.loads(res["body"])["error"]

    assert error(get("Привет", "ru-RU")) == (400, "unsupported_language")
    assert error(get("   ")) == (400, "invalid_text")
    assert error(get("a" * (speech.MAX_TEXT + 1))) == (400, "invalid_text")
    assert polly.calls == []


def test_daily_caps(polly, monkeypatch):
    monkeypatch.setattr(speech, "DAILY_CHARS_PER_CALLER", 10)
    monkeypatch.setattr(speech, "DAILY_CHARS", 15)
    assert get("12345")["statusCode"] == 200
    assert get("67890")["statusCode"] == 200
    res = get("abc")  # this caller is at 10
    assert res["statusCode"] == 429 and json.loads(res["body"]) == {"error": "speech_limit"}
    assert get("12345")["statusCode"] == 200  # already made: doesn't count
    assert get("abcde", ip="203.0.113.9")["statusCode"] == 200  # another caller: 15 overall
    assert get("fghij", ip="192.0.2.1")["statusCode"] == 429  # past the overall cap
    assert len(polly.calls) == 3
