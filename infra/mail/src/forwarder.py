"""Resend mail SES received for the domain to one inbox.

SES has already saved the message to S3 (the rule's first action) and scanned it. Mail that
failed the spam or virus check is dropped. The rest is sent on as the original message with
new envelope headers: From is the address it was sent to (with the sender's name), so the
domain's DKIM signature makes inboxes trust it; Reply-To is the original sender, so a reply
goes straight back to them.
"""

from __future__ import annotations

import email
import email.policy
import logging
import os
from email.utils import formataddr, getaddresses, parseaddr
from typing import Any

import boto3

log = logging.getLogger()
log.setLevel(logging.INFO)


# Headers that belong to the original delivery or would make SES refuse the message.
DROP = (
    "DKIM-Signature",
    "Domainkey-Signature",
    "Return-Path",
    "Sender",
    "Message-ID",
    "Reply-To",
    "From",
    "To",
    "Cc",
    "Bcc",
    "X-SES-RECEIPT",
    "X-SES-DKIM-SIGNATURE",
    "Received",
)


def rewrite(raw: bytes, recipient: str, forward_to: str) -> bytes:
    """The message to send: original body and subject, new From / Reply-To / To."""
    msg = email.message_from_bytes(raw, policy=email.policy.SMTP)
    sender_name, sender_addr = parseaddr(str(msg.get("Reply-To") or msg.get("From", "")))
    original_to = ", ".join(
        formataddr(a) for a in getaddresses([str(v) for v in msg.get_all("To", [])])
    )
    for name in DROP:
        del msg[name]
    shown = sender_name or sender_addr or "Unknown sender"
    msg["From"] = formataddr((f"{shown} via Maple", recipient))
    if sender_addr:
        msg["Reply-To"] = formataddr((sender_name, sender_addr))
    msg["To"] = forward_to
    if original_to:
        msg["X-Original-To"] = original_to
    return msg.as_bytes()


def handler(event: dict[str, Any], _context: Any) -> dict[str, Any]:
    s3, ses = boto3.client("s3"), boto3.client("ses")
    forward_to = os.environ["FORWARD_TO"]
    domain = os.environ["DOMAIN"].lower()
    sent = 0
    for record in event.get("Records", []):
        ses_event = record["ses"]
        mail, receipt = ses_event["mail"], ses_event["receipt"]
        message_id = mail["messageId"]
        verdicts = {k: receipt.get(k, {}).get("status") for k in ("spamVerdict", "virusVerdict")}
        if "FAIL" in verdicts.values():
            log.info("dropped %s: %s", message_id, verdicts)
            continue
        ours = [r for r in receipt["recipients"] if r.lower().endswith("@" + domain)]
        if not ours:
            continue
        obj = s3.get_object(Bucket=os.environ["BUCKET"], Key=os.environ["PREFIX"] + message_id)
        raw = rewrite(obj["Body"].read(), ours[0], forward_to)
        ses.send_raw_email(Source=ours[0], Destinations=[forward_to], RawMessage={"Data": raw})
        log.info("forwarded %s for %s", message_id, ours[0])
        sent += 1
    return {"forwarded": sent}
