import base64
import json

import pytest
from botocore.exceptions import ClientError

from mochi_api import auth
from mochi_api.phone import mask_phone, normalize_us_phone

CFG = auth.CognitoConfig("us-east-1_pool", "client123", "s3cret")
PHONE = "+14155550134"


def client_error(code: str) -> ClientError:
    return ClientError({"Error": {"Code": code, "Message": code}}, "op")


def fake_id_token(claims: dict) -> str:
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=")
    return f"header.{payload}.sig"


RESULT = {"AccessToken": "at", "IdToken": "it", "RefreshToken": "rt", "ExpiresIn": 3600}


class FakeCognito:
    def __init__(self, **errors):
        self.errors = errors
        self.calls = []

    def _call(self, name, kwargs, response):
        self.calls.append((name, kwargs))
        if name in self.errors:
            raise client_error(self.errors[name])
        return response

    def sign_up(self, **kw):
        return self._call("sign_up", kw, {"UserConfirmed": False})

    def initiate_auth(self, **kw):
        if "Session" in kw:
            return self._call("initiate_auth", kw, {"AuthenticationResult": RESULT})
        return self._call("initiate_auth", kw, {"ChallengeName": "SMS_OTP", "Session": "sess"})

    def resend_confirmation_code(self, **kw):
        return self._call("resend_confirmation_code", kw, {})

    def confirm_sign_up(self, **kw):
        return self._call("confirm_sign_up", kw, {"Session": "confirm-sess"})

    def respond_to_auth_challenge(self, **kw):
        return self._call("respond_to_auth_challenge", kw, {"AuthenticationResult": RESULT})

    def get_tokens_from_refresh_token(self, **kw):
        return self._call(
            "get_tokens_from_refresh_token",
            kw,
            {"AuthenticationResult": {"AccessToken": "at2", "IdToken": "it2", "ExpiresIn": 3600}},
        )

    def revoke_token(self, **kw):
        return self._call("revoke_token", kw, {})

    def names(self):
        return [name for name, _ in self.calls]


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("(415) 555-0134", PHONE),
        ("415.555.0134", PHONE),
        ("+1 415 555 0134", PHONE),
        ("14155550134", PHONE),
        ("4155550134", PHONE),
        ("415555013", None),  # too short
        ("+44 20 7946 0958", None),  # not US
        ("(015) 555-0134", None),  # area codes don't start with 0 or 1
        ("(415) 155-0134", None),  # nor do exchanges
        ("", None),
        (None, None),
    ],
)
def test_normalize_us_phone(raw, expected):
    assert normalize_us_phone(raw) == expected


def test_mask_phone():
    assert mask_phone(PHONE) == "+1 ••• ••• 0134"


def test_secret_hash_matches_cognito_formula():
    # base64(HMAC-SHA256(secret, username + client_id))
    assert auth.secret_hash(CFG, PHONE) == "OOoHkSSNGYsGkPxyxURv0rOOei8mh1nDtxZULOeKbrY="


def test_start_new_number_signs_up_without_password():
    idp = FakeCognito()
    assert auth.start(PHONE, CFG, idp) == {"flow": "signup"}
    name, kw = idp.calls[0]
    assert name == "sign_up"
    assert kw["Username"] == PHONE and "Password" not in kw
    assert kw["SecretHash"] == auth.secret_hash(CFG, PHONE)


def test_start_existing_number_asks_for_sms_code():
    idp = FakeCognito(sign_up="UsernameExistsException")
    assert auth.start(PHONE, CFG, idp) == {"flow": "signin", "session": "sess"}
    _, kw = idp.calls[1]
    assert kw["AuthFlow"] == "USER_AUTH"
    assert kw["AuthParameters"]["PREFERRED_CHALLENGE"] == "SMS_OTP"


def test_start_unconfirmed_number_resends_confirmation():
    idp = FakeCognito(sign_up="UsernameExistsException", initiate_auth="UserNotConfirmedException")
    assert auth.start(PHONE, CFG, idp) == {"flow": "signup"}
    assert idp.names() == ["sign_up", "initiate_auth", "resend_confirmation_code"]


def test_start_rate_limited():
    with pytest.raises(auth.AuthError) as exc:
        auth.start(PHONE, CFG, FakeCognito(sign_up="LimitExceededException"))
    assert (exc.value.code, exc.value.status) == ("too_many_requests", 429)


def test_verify_signup_confirms_then_signs_in_with_session():
    idp = FakeCognito()
    tokens = auth.verify(PHONE, "123456", "signup", cfg=CFG, idp=idp)
    assert tokens == {"accessToken": "at", "idToken": "it", "refreshToken": "rt", "expiresIn": 3600}
    assert idp.names() == ["confirm_sign_up", "initiate_auth"]
    assert idp.calls[1][1]["Session"] == "confirm-sess"


def test_verify_signin_answers_sms_challenge():
    idp = FakeCognito()
    auth.verify(PHONE, "123456", "signin", "sess", CFG, idp)
    name, kw = idp.calls[0]
    assert name == "respond_to_auth_challenge"
    assert kw["ChallengeResponses"]["SMS_OTP_CODE"] == "123456"
    assert kw["Session"] == "sess"


def test_verify_wrong_code():
    with pytest.raises(auth.AuthError) as exc:
        auth.verify(
            PHONE,
            "000000",
            "signup",
            cfg=CFG,
            idp=FakeCognito(confirm_sign_up="CodeMismatchException"),
        )
    assert exc.value.code == "code_mismatch"


def test_verify_signin_needs_session():
    with pytest.raises(auth.AuthError) as exc:
        auth.verify(PHONE, "123456", "signin", None, CFG, FakeCognito())
    assert exc.value.code == "invalid_request"


def test_refresh_keeps_old_refresh_token_when_none_returned():
    tokens = auth.refresh("rt", CFG, FakeCognito())
    assert tokens["accessToken"] == "at2" and tokens["refreshToken"] == "rt"


def test_refresh_expired_is_401():
    with pytest.raises(auth.AuthError) as exc:
        auth.refresh("rt", CFG, FakeCognito(get_tokens_from_refresh_token="NotAuthorizedException"))
    assert (exc.value.code, exc.value.status) == ("session_expired", 401)


def test_id_token_claims():
    token = fake_id_token({"sub": "abc", "phone_number": PHONE})
    assert auth.id_token_claims(token) == {"sub": "abc", "phone_number": PHONE}
