"""Cognito custom SMS sender: delivers Mochi's sign-in codes through AWS End User Messaging Notify.

Cognito generates each code, encrypts it with the stack's KMS key (AWS Encryption SDK) and
invokes this function instead of sending the text itself. Notify sends it from AWS-managed
numbers with a pre-approved template, so Mochi needs no phone number or carrier registration.
"""

from __future__ import annotations

import base64
import logging
import os
from functools import cache
from typing import Any

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

# "Mochi: your one-time verification code is {{code}}. Please do not share this message.
# Sent by Notify." Templates 005 and 006 are listed for the Basic tier, but Notify rejects them
# for this configuration (INVALID_PARAMETER templateId); check a new one with --dry-run first.
TEMPLATE_ID = os.environ.get("NOTIFY_TEMPLATE_ID", "notify-code-verification-english-001")

# Triggers that carry a code for the user. AdminCreateUser carries a temporary password,
# which Mochi never uses (users sign up themselves, without passwords).
CODE_TRIGGERS = {
    "CustomSMSSender_SignUp",
    "CustomSMSSender_ResendCode",
    "CustomSMSSender_Authentication",
    "CustomSMSSender_VerifyUserAttribute",
    "CustomSMSSender_UpdateUserAttribute",
}


@cache
def _decryptor():
    import aws_encryption_sdk
    from aws_encryption_sdk.identifiers import CommitmentPolicy

    client = aws_encryption_sdk.EncryptionSDKClient(
        commitment_policy=CommitmentPolicy.REQUIRE_ENCRYPT_ALLOW_DECRYPT
    )
    key_arn = os.environ["KEY_ARN"]
    provider = aws_encryption_sdk.StrictAwsKmsMasterKeyProvider(key_ids=[key_arn])
    provider.add_regional_client(key_arn.split(":")[3])  # create the KMS client now, not per code
    return client, provider


def decrypt_code(encrypted: str) -> str:
    client, provider = _decryptor()
    plaintext, _header = client.decrypt(source=base64.b64decode(encrypted), key_provider=provider)
    return plaintext.decode()


@cache
def _sms():
    import boto3

    return boto3.client("pinpoint-sms-voice-v2")


def send_code(phone: str, code: str) -> str:
    res = _sms().send_notify_text_message(
        NotifyConfigurationId=os.environ["NOTIFY_CONFIGURATION_ID"],
        DestinationPhoneNumber=phone,
        TemplateId=TEMPLATE_ID,
        TemplateVariables={"code": code},
    )
    return res["MessageId"]


# Cognito waits only 5 seconds for this function, cold starts included. Loading the
# Encryption SDK and creating the AWS clients is the slow part (about 7.7 s at 256 MB when
# done in the handler), so do it while Lambda initializes the function instead.
if os.environ.get("AWS_LAMBDA_FUNCTION_NAME"):
    _decryptor()
    _sms()


def handler(event: dict[str, Any], _context: Any, decrypt=decrypt_code, send=send_code) -> None:
    trigger = event.get("triggerSource", "")
    phone = event.get("request", {}).get("userAttributes", {}).get("phone_number", "")
    masked = f"…{phone[-4:]}" if phone else "(none)"

    if trigger not in CODE_TRIGGERS:
        logger.warning("Ignoring %s for %s", trigger, masked)
        return
    if not phone.startswith("+1") or len(phone) != 12:
        # The API accepts only US numbers; this guards anything that reaches Cognito another way.
        raise ValueError(f"Refusing to text a non-US number ({trigger}, {masked})")

    code = decrypt(event["request"]["code"])
    message_id = send(phone, code)
    logger.info("Sent %s code to %s, message %s", trigger, masked, message_id)
