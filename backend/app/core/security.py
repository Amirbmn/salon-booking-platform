"""توابع امنیتی: هش رمز عبور، هش توکن/OTP و تولید/بررسی JWT (NFR-09, NFR-10)."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt

from app.core.config import settings
from app.core.exceptions import UnauthorizedError


def normalize_iran_phone(phone: str) -> str:
    """نرمال‌سازی شماره موبایل ایران به فرمت استاندارد +989XXXXXXXXX."""
    digits = "".join(ch for ch in phone.strip() if ch.isdigit())
    if digits.startswith("0098"):
        digits = digits[4:]
    elif digits.startswith("98"):
        digits = digits[2:]
    elif digits.startswith("0"):
        digits = digits[1:]
    if len(digits) != 10 or not digits.startswith("9"):
        from app.core.exceptions import ValidationError

        raise ValidationError("شماره موبایل واردشده معتبر نیست. مثال صحیح: 09123456789")
    return f"+98{digits}"


def hash_password(password: str) -> str:
    """هش مقاوم رمز عبور با bcrypt."""
    salt = bcrypt.gensalt()
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(password: str, password_hash: str | None) -> bool:
    """بررسی تطابق رمز عبور با هش ذخیره‌شده."""
    if not password_hash:
        return False
    return bcrypt.checkpw(password.encode("utf-8"), password_hash.encode("utf-8"))


def hash_secret(raw_value: str) -> str:
    """هش یک‌طرفه SHA-256 برای OTP، Refresh Token و Guest Token."""
    return hashlib.sha256(raw_value.encode("utf-8")).hexdigest()


def verify_secret(raw_value: str, stored_hash: str) -> bool:
    """مقایسه امن در زمان ثابت."""
    return hmac.compare_digest(hash_secret(raw_value), stored_hash)


def generate_otp_code() -> str:
    """تولید کد تایید ۶ رقمی تصادفی."""
    return f"{secrets.randbelow(900000) + 100000}"


def generate_opaque_token(nbytes: int = 32) -> str:
    """تولید توکن تصادفی امن برای نشست یا مهمان."""
    return secrets.token_urlsafe(nbytes)


def create_access_token(
    user_id: str,
    phone_number: str,
    is_system_admin: bool = False,
    extra_claims: dict[str, Any] | None = None,
) -> str:
    """ساخت JWT کوتاه‌عمر برای دسترسی به API."""
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": user_id,
        "phone": phone_number,
        "is_system_admin": is_system_admin,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.jwt_access_expire_minutes)).timestamp()),
    }
    if extra_claims:
        payload.update(extra_claims)
    return jwt.encode(payload, settings.jwt_secret_key, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> dict[str, Any]:
    """رمزگشایی و اعتبارسنجی JWT."""
    try:
        payload = jwt.decode(
            token,
            settings.jwt_secret_key,
            algorithms=[settings.jwt_algorithm],
        )
        if payload.get("type") != "access" or not payload.get("sub"):
            raise UnauthorizedError("توکن دسترسی نامعتبر است.")
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise UnauthorizedError("نشست شما منقضی شده است. لطفاً دوباره وارد شوید.", code="TOKEN_EXPIRED") from exc
    except jwt.PyJWTError as exc:
        raise UnauthorizedError("توکن دسترسی نامعتبر است.") from exc

