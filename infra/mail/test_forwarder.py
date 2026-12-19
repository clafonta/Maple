import email
import email.policy
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent / "src"))
from forwarder import rewrite

RAW = (
    b"Return-Path: <a@example.org>\r\n"
    b"DKIM-Signature: v=1; d=example.org; b=xyz\r\n"
    b"From: Ana Lopez <a@example.org>\r\n"
    b"To: privacy@getmaple.cards\r\n"
    b"Subject: Delete my account\r\n"
    b"Message-ID: <1@example.org>\r\n"
    b"Content-Type: text/plain; charset=utf-8\r\n\r\n"
    b"Please delete +1 555 555 0100.\r\n"
)


def test_rewrite_sets_from_reply_to_and_keeps_body():
    out = email.message_from_bytes(
        rewrite(RAW, "privacy@getmaple.cards", "me@example.com"), policy=email.policy.SMTP
    )
    assert out["From"] == "Ana Lopez via Maple <privacy@getmaple.cards>"
    assert out["Reply-To"] == "Ana Lopez <a@example.org>"
    assert out["To"] == "me@example.com"
    assert out["Subject"] == "Delete my account"
    assert out["X-Original-To"] == "privacy@getmaple.cards"
    for gone in ("DKIM-Signature", "Return-Path", "Message-ID"):
        assert out[gone] is None
    assert "Please delete" in out.get_content()
