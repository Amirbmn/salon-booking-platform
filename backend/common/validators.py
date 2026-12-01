"""اعتبارسنجی شماره موبایل ایران و توابع امنیتی هش/توکن."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt
from django.conf import settings

from common.exceptions import DomainValidationError, UnauthorizedError


def normalize_iran_phone(phone: str) -> str:
    digits = "".join(ch for ch in phone.strip() if ch.isdigit())
    if digits.startswith("0098"):
        digits = digits[4:]
    elif digits.startswith("98"):
        digits = digits[2:]
    elif digits.startswith("0"):
        digits = digits[1:]
    if len(digits) != 10 or not digits.startswith("9"):
        raise DomainValidationError("شماره موبایل واردشده معتبر نیست. مثال صحیح: 09123456789")
    return f"+98{digits}"


def hash_password_bcrypt(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password_bcrypt(password: str, password_hash: str | None) -> bool:
    if not password_hash:
        return False
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def hash_secret(raw_value: str) -> str:
    return hashlib.sha256(raw_value.encode("utf-8")).hexdigest()


def verify_secret(raw_value: str, stored_hash: str) -> bool:
    return hmac.compare_digest(hash_secret(raw_value), stored_hash)


def generate_otp_code() -> str:
    return f"{secrets.randbelow(900000) + 100000}"


def generate_opaque_token(nbytes: int = 32) -> str:
    return secrets.token_urlsafe(nbytes)


def create_access_token(
    user_id: str,
    phone_number: str,
    is_system_admin: bool = False,
) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "phone": phone_number,
        "is_system_admin": is_system_admin,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.JWT_ACCESS_EXPIRE_MINUTES)).timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        if payload.get("type") != "access" or not payload.get("sub"):
            raise UnauthorizedError("توکن دسترسی نامعتبر است.")
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise UnauthorizedError("نشست شما منقضی شده است. لطفاً دوباره وارد شوید.", code="TOKEN_EXPIRED") from exc
    except jwt.PyJWTError as exc:
        raise UnauthorizedError("توکن دسترسی نامعتبر است.") from exc

