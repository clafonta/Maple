import pytest

import sms_sender


def event(trigger: str, phone: str = "+14155550134") -> dict:
    return {
        "triggerSource": trigger,
        "request": {"code": "ZW5jcnlwdGVk", "userAttributes": {"phone_number": phone}},
    }


def test_sends_decrypted_code():
    sent = []
    sms_sender.handler(
        event("CustomSMSSender_Authentication"),
        None,
        decrypt=lambda c: "123456",
        send=lambda phone, code: sent.append((phone, code)) or "msg-1",
    )
    assert sent == [("+14155550134", "123456")]


def test_refuses_non_us_numbers():
    with pytest.raises(ValueError):
        sms_sender.handler(
            event("CustomSMSSender_SignUp", "+442079460958"),
            None,
            decrypt=lambda c: "123456",
            send=lambda *a: pytest.fail("must not send"),
        )


def test_ignores_temporary_passwords():
    sms_sender.handler(
        event("CustomSMSSender_AdminCreateUser"),
        None,
        decrypt=lambda c: pytest.fail("must not decrypt"),
        send=lambda *a: pytest.fail("must not send"),
    )
