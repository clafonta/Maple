"""Card images, in a private S3 bucket (one per environment).

A note can have one image per side (frontImage, backImage: image ids). Images live at
  img/<owner>/<workspace>/<image id>
so every key is scoped to the signed-in user, and deleting a workspace deletes its folder.

Uploading: the browser asks for an upload (new_upload), then posts the file straight to S3
with the signed form, which only accepts an image of one of TYPES, up to MAX_BYTES, tagged
state=pending. The browser then asks for it to be checked (check): Amazon Rekognition looks
for content Maple doesn't allow (BLOCKED); a flagged image is deleted at once, and one that
passes is tagged moderation=passed. Only a checked image can be saved on a note (keep), which
drops state=pending. The bucket's lifecycle rule deletes pending images after a day, so
uploads that were never saved clean themselves up.

Showing: notes carry short-lived signed links (url), so only their owner can see them.
"""

from __future__ import annotations

import logging
import os
import uuid
from functools import cache
from typing import Any

from botocore.exceptions import ClientError

from maple_api.errors import ApiError

logger = logging.getLogger(__name__)

# Rekognition reads JPEG and PNG only (photos as JPEG; PNG keeps transparency).
TYPES = ("image/png", "image/jpeg")
MAX_BYTES = 2_000_000
UPLOAD_TTL = 600  # seconds to start the upload
URL_TTL = 6 * 3600  # how long a link to an image works
PENDING = "<Tagging><TagSet><Tag><Key>state</Key><Value>pending</Value></Tag></TagSet></Tagging>"
CACHE = "private, max-age=31536000, immutable"  # an image never changes; a new one gets a new id


# What Maple doesn't allow, by Rekognition moderation label (a label is blocked when it, or
# the label it belongs to, is here). Explicit content, graphic violence and gore, disturbing
# imagery and hate symbols are blocked. Non-explicit nudity (art, anatomy), swimwear, alcohol,
# tobacco, drugs and weapons on their own are allowed: they have a place in study cards.
BLOCKED = frozenset(
    {
        # Rekognition's current categories
        "Explicit",
        "Explicit Nudity",
        "Explicit Sexual Activity",
        "Sex Toys",
        "Blood & Gore",
        "Weapon Violence",
        "Physical Violence",
        "Self-Harm",
        "Self Harm",
        "Visually Disturbing",
        "Hate Symbols",
        # Older names for the same things
        "Sexual Activity",
        "Graphic Violence Or Gore",
        "Graphic Violence",
        "Emaciated Bodies",
        "Corpses",
        "Nazi Party",
        "White Supremacy",
        "Extremist",
    }
)
MIN_CONFIDENCE = 70.0
PASSED = {"Key": "moderation", "Value": "passed"}


@cache
def rekognition():
    import boto3

    return boto3.client("rekognition")


def blocked_labels(labels: list[dict[str, Any]]) -> list[str]:
    """The names of detected labels Maple blocks."""
    return sorted(
        {
            label["Name"]
            for label in labels
            if label.get("Confidence", 0) >= MIN_CONFIDENCE
            and (label["Name"] in BLOCKED or label.get("ParentName") in BLOCKED)
        }
    )


@cache
def s3():
    import boto3
    from botocore.config import Config

    return boto3.client("s3", config=Config(signature_version="s3v4"))


def bucket() -> str:
    return os.environ["MEDIA_BUCKET"]


def key(owner_id: str, workspace_id: str, image_id: str) -> str:
    return f"img/{owner_id}/{workspace_id}/{image_id}"


def new_upload(owner_id: str, workspace_id: str, content_type: Any) -> dict[str, Any]:
    """A signed form for uploading one image: {id, url, fields}."""
    if content_type not in TYPES:
        raise ApiError("invalid_image", 400, f"type must be one of {', '.join(TYPES)}")
    image_id = uuid.uuid4().hex
    fields = {"Content-Type": content_type, "tagging": PENDING, "Cache-Control": CACHE}
    post = s3().generate_presigned_post(
        Bucket=bucket(),
        Key=key(owner_id, workspace_id, image_id),
        Fields=fields,
        Conditions=[*({k: v} for k, v in fields.items()), ["content-length-range", 1, MAX_BYTES]],
        ExpiresIn=UPLOAD_TTL,
    )
    return {"id": image_id, "url": post["url"], "fields": post["fields"]}


def _head(k: str) -> dict[str, Any]:
    try:
        head = s3().head_object(Bucket=bucket(), Key=k)
    except ClientError as err:
        if err.response["Error"]["Code"] in ("404", "403", "NoSuchKey", "NotFound"):
            raise ApiError("invalid_image", 400, "that image wasn't uploaded") from err
        raise
    if head.get("ContentType") not in TYPES:
        raise ApiError("invalid_image", 400)
    return head


def check(owner_id: str, workspace_id: str, image_id: str) -> None:
    """Check an uploaded image for content Maple doesn't allow. A flagged image is deleted and
    refused (image_not_allowed); one that passes is marked, so a note can keep it."""
    k = key(owner_id, workspace_id, image_id)
    _head(k)
    res = rekognition().detect_moderation_labels(
        Image={"S3Object": {"Bucket": bucket(), "Name": k}}, MinConfidence=MIN_CONFIDENCE
    )
    flagged = blocked_labels(res.get("ModerationLabels", []))
    if flagged:
        s3().delete_object(Bucket=bucket(), Key=k)
        # Labels only, nothing that identifies the person or the image's content beyond them.
        logger.info("image refused: %s", ", ".join(flagged))
        raise ApiError("image_not_allowed", 422)
    s3().put_object_tagging(
        Bucket=bucket(),
        Key=k,
        Tagging={"TagSet": [{"Key": "state", "Value": "pending"}, PASSED]},
    )


def keep(owner_id: str, workspace_id: str, image_id: str) -> None:
    """A note now uses this image: it must have been uploaded and checked. Stops it expiring."""
    k = key(owner_id, workspace_id, image_id)
    _head(k)
    tags = s3().get_object_tagging(Bucket=bucket(), Key=k)["TagSet"]
    if PASSED not in tags:
        raise ApiError("invalid_image", 400, "that image wasn't checked")
    s3().put_object_tagging(Bucket=bucket(), Key=k, Tagging={"TagSet": [PASSED]})


def url(owner_id: str, workspace_id: str, image_id: str) -> str:
    """A link to the image that works for URL_TTL. Signing happens here; no request is made."""
    return s3().generate_presigned_url(
        "get_object",
        Params={"Bucket": bucket(), "Key": key(owner_id, workspace_id, image_id)},
        ExpiresIn=URL_TTL,
    )


def delete(owner_id: str, workspace_id: str, image_ids: list[str]) -> None:
    keys = [{"Key": key(owner_id, workspace_id, i)} for i in image_ids if i]
    for start in range(0, len(keys), 1000):
        s3().delete_objects(Bucket=bucket(), Delete={"Objects": keys[start : start + 1000]})


def copy(owner_id: str, from_workspace: str, to_workspace: str, image_ids: list[str]) -> None:
    """Copy images to another workspace (moving a deck), tags and all. An image already copied
    and gone from the old workspace (a move that stopped partway and is being repeated) is skipped."""
    for image_id in image_ids:
        src = key(owner_id, from_workspace, image_id)
        dest = key(owner_id, to_workspace, image_id)
        try:
            s3().copy_object(Bucket=bucket(), Key=dest, CopySource={"Bucket": bucket(), "Key": src})
        except ClientError as err:
            if err.response["Error"]["Code"] not in ("NoSuchKey", "404"):
                raise
            s3().head_object(Bucket=bucket(), Key=dest)  # it must be there already


def delete_workspace(owner_id: str, workspace_id: str) -> int:
    """Delete every image in the workspace. Returns how many."""
    prefix = f"img/{owner_id}/{workspace_id}/"
    count = 0
    for page in s3().get_paginator("list_objects_v2").paginate(Bucket=bucket(), Prefix=prefix):
        keys = [{"Key": o["Key"]} for o in page.get("Contents", [])]
        if keys:
            s3().delete_objects(Bucket=bucket(), Delete={"Objects": keys})
            count += len(keys)
    return count
