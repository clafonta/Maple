"""Phone-number sign-in with Amazon Cognito (passwordless SMS codes).

The browser never talks to Cognito directly: the app client has a secret that only this
API holds, so nobody can trigger codes without going through the checks here (US numbers
only). Cognito generates and checks the codes; the user pool's custom SMS sender Lambda
(sms/sms_sender.py) delivers them through AWS End User Messaging Notify.

Flow:
  start(phone)  new number      -> SignUp (no password); Cognito texts a confirmation code
                existing number -> InitiateAuth USER_AUTH, SMS_OTP; Cognito texts a sign-in code
  verify(...)   signup          -> ConfirmSignUp, then InitiateAuth with its session -> tokens
                signin          -> RespondToAuthChallenge SMS_OTP -> tokens
  refresh       GetTokensFromRefreshToken (refresh tokens rotate)
  sign_out      RevokeToken
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
from dataclasses import dataclass
from functools import cache
from typing import Any

from botocore.exceptions import ClientError


class AuthError(Exception):
    """An error to show the user: a stable code for the app plus an HTTP status."""

    def __init__(self, code: str, status: int = 400, message: str = ""):
        super().__init__(message or code)
        self.code = code
        self.status = status


# Cognito error names -> (code for the app, HTTP status)
_COGNITO_ERRORS: dict[str, tuple[str, int]] = {
    "CodeMismatchException": ("code_mismatch", 400),
    "ExpiredCodeException": ("code_expired", 400),
    "TooManyFailedAttemptsException": ("too_many_attempts", 429),
    "TooManyRequestsException": ("too_many_requests", 429),
    "LimitExceededException": ("too_many_requests", 429),
    "CodeDeliveryFailureException": ("sms_failed", 502),
    "UserLambdaValidationException": ("sms_failed", 502),
    "InvalidLambdaResponseException": ("sms_failed", 502),
    "UnexpectedLambdaException": ("sms_failed", 502),
    "InvalidParameterException": ("invalid_request", 400),
}


def translate(err: ClientError) -> AuthError:
    name = err.response.get("Error", {}).get("Code", "")
    message = err.response.get("Error", {}).get("Message", "")
    if name == "NotAuthorizedException":
        # Expired sign-in session, revoked or expired refresh token.
        return AuthError("session_expired", 401, message)
    code, status = _COGNITO_ERRORS.get(name, ("auth_failed", 500))
    return AuthError(code, status, message)


@dataclass(frozen=True)
class CognitoConfig:
    user_pool_id: str
    client_id: str
    client_secret: str


def secret_hash(cfg: CognitoConfig, username: str) -> str:
    digest = hmac.new(
        cfg.client_secret.encode(), (username + cfg.client_id).encode(), hashlib.sha256
    ).digest()
    return base64.b64encode(digest).decode()


@cache
def cognito_client():
    import boto3

    return boto3.client("cognito-idp")


@cache
def load_config() -> CognitoConfig:
    """Read the pool and client IDs from the environment, and the client secret from Cognito.

    The secret is fetched at cold start instead of living in a Lambda environment variable,
    where anyone who can read the function's configuration would see it.
    """
    pool = os.environ["USER_POOL_ID"]
    client = os.environ["USER_POOL_CLIENT_ID"]
    desc = cognito_client().describe_user_pool_client(UserPoolId=pool, ClientId=client)
    return CognitoConfig(pool, client, desc["UserPoolClient"]["ClientSecret"])


def tokens_from(result: dict[str, Any], refresh_token: str | None = None) -> dict[str, Any]:
    """The AuthenticationResult fields the browser keeps, in camelCase."""
    return {
        "accessToken": result["AccessToken"],
        "idToken": result["IdToken"],
        # Rotation returns a new refresh token; without one, keep the old.
        "refreshToken": result.get("RefreshToken") or refresh_token,
        "expiresIn": result.get("ExpiresIn", 3600),
    }


def id_token_claims(id_token: str) -> dict[str, Any]:
    """Decode the ID token's payload. Not a signature check: the token came straight from
    Cognito over TLS in this same request, so it is only read for the user's sub and phone."""
    payload = id_token.split(".")[1]
    payload += "=" * (-len(payload) % 4)
    return json.loads(base64.urlsafe_b64decode(payload))


def start(phone: str, cfg: CognitoConfig | None = None, idp=None) -> dict[str, Any]:
    """Text a code to phone (E.164). Returns {"flow": "signup"} or {"flow": "signin", "session"}."""
    cfg = cfg or load_config()
    idp = idp or cognito_client()
    try:
        idp.sign_up(
            ClientId=cfg.client_id,
            SecretHash=secret_hash(cfg, phone),
            Username=phone,
            UserAttributes=[{"Name": "phone_number", "Value": phone}],
        )
        return {"flow": "signup"}
    except ClientError as err:
        if err.response["Error"]["Code"] != "UsernameExistsException":
            raise translate(err) from err

    try:
        res = idp.initiate_auth(
            ClientId=cfg.client_id,
            AuthFlow="USER_AUTH",
            AuthParameters={
                "USERNAME": phone,
                "PREFERRED_CHALLENGE": "SMS_OTP",
                "SECRET_HASH": secret_hash(cfg, phone),
            },
        )
    except ClientError as err:
        if err.response["Error"]["Code"] == "UserNotConfirmedException":
            # Signed up before but never entered the code: send a new confirmation code.
            try:
                idp.resend_confirmation_code(
                    ClientId=cfg.client_id, SecretHash=secret_hash(cfg, phone), Username=phone
                )
            except ClientError as resend_err:
                raise translate(resend_err) from resend_err
            return {"flow": "signup"}
        raise translate(err) from err

    if res.get("ChallengeName") != "SMS_OTP":
        raise AuthError("auth_failed", 500, f"unexpected challenge {res.get('ChallengeName')}")
    return {"flow": "signin", "session": res["Session"]}


def verify(
    phone: str,
    code: str,
    flow: str,
    session: str | None = None,
    cfg: CognitoConfig | None = None,
    idp=None,
) -> dict[str, Any]:
    """Check the texted code and return tokens."""
    cfg = cfg or load_config()
    idp = idp or cognito_client()
    try:
        if flow == "signup":
            confirmed = idp.confirm_sign_up(
                ClientId=cfg.client_id,
                SecretHash=secret_hash(cfg, phone),
                Username=phone,
                ConfirmationCode=code,
            )
            # The confirmation session signs the new user in without a second code.
            res = idp.initiate_auth(
                ClientId=cfg.client_id,
                AuthFlow="USER_AUTH",
                AuthParameters={"USERNAME": phone, "SECRET_HASH": secret_hash(cfg, phone)},
                Session=confirmed["Session"],
            )
        elif flow == "signin":
            if not session:
                raise AuthError("invalid_request", 400, "session is required to sign in")
            res = idp.respond_to_auth_challenge(
                ClientId=cfg.client_id,
                ChallengeName="SMS_OTP",
                Session=session,
                ChallengeResponses={
                    "USERNAME": phone,
                    "SMS_OTP_CODE": code,
                    "SECRET_HASH": secret_hash(cfg, phone),
                },
            )
        else:
            raise AuthError("invalid_request", 400, "flow must be signup or signin")
    except ClientError as err:
        raise translate(err) from err

    result = res.get("AuthenticationResult")
    if not result:
        raise AuthError("auth_failed", 500, f"no tokens; challenge {res.get('ChallengeName')}")
    return tokens_from(result)


def refresh(refresh_token: str, cfg: CognitoConfig | None = None, idp=None) -> dict[str, Any]:
    cfg = cfg or load_config()
    idp = idp or cognito_client()
    try:
        res = idp.get_tokens_from_refresh_token(
            RefreshToken=refresh_token, ClientId=cfg.client_id, ClientSecret=cfg.client_secret
        )
    except ClientError as err:
        raise translate(err) from err
    return tokens_from(res["AuthenticationResult"], refresh_token)


def sign_out(refresh_token: str, cfg: CognitoConfig | None = None, idp=None) -> None:
    """Revoke the refresh token and the access tokens issued from it."""
    cfg = cfg or load_config()
    idp = idp or cognito_client()
    try:
        idp.revoke_token(
            Token=refresh_token, ClientId=cfg.client_id, ClientSecret=cfg.client_secret
        )
    except ClientError as err:
        raise translate(err) from err
