"""Answers read aloud by Amazon Polly's natural voices (GET /speech?text=...&lang=...).

Open to everyone, device-only users included, so the app can play the same voice on every
device. Each text is synthesized once per voice and kept in the media bucket (tts/...); after
that it's read from there, and browsers cache the audio for a year.

Because anyone can call it, new syntheses are capped by characters per day: for each caller
(source IP) and for the whole environment (SPEECH_DAILY_CHARS). Audio already in the bucket
doesn't count. Past a cap the route answers 429 and the app uses the device's own voice, as it
does for languages Polly has no natural voice for.
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import unicodedata
from datetime import UTC, datetime, timedelta
from functools import cache
from pathlib import Path
from typing import Any

from botocore.exceptions import ClientError

from maple_api import media
from maple_api.errors import ApiError

MAX_TEXT = 300
DAILY_CHARS = int(os.environ.get("SPEECH_DAILY_CHARS", "200000"))
DAILY_CHARS_PER_CALLER = int(os.environ.get("SPEECH_DAILY_CHARS_PER_CALLER", "20000"))

# Per language (the first part of the app's code: zh-CN -> zh), the voices people can choose
# in Settings, the default first. The app has a copy (src/lib/voices.json; the web build can't
# see api/), and test_speech fails if the two differ.
# generative voices where Polly has them, else neural. Checked with describe-voices, Dec 2026.
CATALOG: dict[str, Any] = json.loads((Path(__file__).parent / "voices.json").read_text())


@cache
def polly():
    import boto3

    return boto3.client("polly")


@cache
def usage_table():
    import boto3

    return boto3.resource("dynamodb").Table(os.environ["SPEECH_USAGE_TABLE"])


def voice_for(lang: Any, choice: Any = None) -> tuple[str, str, str]:
    """(voice, engine, Polly language): the chosen voice, or the language's default."""
    code = lang.split("-")[0].lower() if isinstance(lang, str) and lang else "en"
    entry = CATALOG.get(code)
    if not entry:
        raise ApiError("unsupported_language", 400)
    voices = entry["voices"]
    if choice:
        voices = [v for v in voices if v["id"] == choice]
        if not voices:
            raise ApiError("invalid_voice", 400)
    v = voices[0]
    return v["id"], v["engine"], v["language"]


def clean_text(raw: Any) -> str:
    if not isinstance(raw, str):
        raise ApiError("invalid_text", 400)
    text = " ".join(unicodedata.normalize("NFC", raw).split())
    if not text or len(text) > MAX_TEXT:
        raise ApiError("invalid_text", 400)
    return text


def cache_key(voice: str, engine: str, text: str) -> str:
    digest = hashlib.sha256(f"{voice}\n{engine}\n{text}".encode()).hexdigest()
    return f"tts/{engine}/{voice}/{digest}.mp3"


def _cached(key: str) -> bytes | None:
    try:
        return media.s3().get_object(Bucket=media.bucket(), Key=key)["Body"].read()
    except ClientError as err:
        if err.response["Error"]["Code"] in ("NoSuchKey", "404", "AccessDenied"):
            return None
        raise


def _spend(key: str, chars: int, limit: int, expires: int) -> None:
    """Count chars against a daily limit; ApiError 429 if they don't fit."""
    try:
        usage_table().update_item(
            Key={"key": key},
            UpdateExpression="ADD #c :n SET expiresAt = :e",
            ConditionExpression="attribute_not_exists(#c) OR #c <= :room",
            ExpressionAttributeNames={"#c": "chars"},
            ExpressionAttributeValues={":n": chars, ":room": limit - chars, ":e": expires},
        )
    except ClientError as err:
        if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
            raise ApiError("speech_limit", 429) from err
        raise


def synthesize(text: Any, lang: Any, caller: str, choice: Any = None) -> bytes:
    """MP3 audio of the text in the chosen (or the language's) voice, from the bucket or made now."""
    text = clean_text(text)
    voice, engine, language = voice_for(lang, choice)
    key = cache_key(voice, engine, text)
    audio = _cached(key)
    if audio is not None:
        return audio

    now = datetime.now(UTC)
    day = now.strftime("%Y-%m-%d")
    expires = int((now + timedelta(days=2)).timestamp())
    _spend(f"caller#{caller}#{day}", len(text), DAILY_CHARS_PER_CALLER, expires)
    _spend(f"all#{day}", len(text), DAILY_CHARS, expires)

    try:
        res = polly().synthesize_speech(
            Text=text,
            VoiceId=voice,
            Engine=engine,
            LanguageCode=language,
            OutputFormat="mp3",
            SampleRate="24000",
        )
    except ClientError as err:
        raise ApiError("speech_unavailable", 502, str(err)) from err
    audio = res["AudioStream"].read()
    media.s3().put_object(Bucket=media.bucket(), Key=key, Body=audio, ContentType="audio/mpeg")
    return audio


def audio_response(audio: bytes) -> dict[str, Any]:
    return {
        "statusCode": 200,
        "headers": {
            "Content-Type": "audio/mpeg",
            # The same text and voice always make the same audio.
            "Cache-Control": "public, max-age=31536000, immutable",
        },
        "isBase64Encoded": True,
        "body": base64.b64encode(audio).decode(),
    }
