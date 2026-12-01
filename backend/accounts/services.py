"""منطق کسب‌وکار احراز هویت، OTP، نشست‌ها و ممیزی."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from django.conf import settings
from django.db import transaction

from accounts.models import AuditLog, OtpCode, User, UserSession
from common.exceptions import ConflictError, ForbiddenError, UnauthorizedError
from common.validators import (
    create_access_token,
    generate_opaque_token,
    generate_otp_code,
    hash_secret,
    normalize_iran_phone,
    verify_secret,
)
from salons.models import SalonStaff


class AuthService:
    @staticmethod
    def request_otp(phone_number: str, purpose: str) -> dict[str, Any]:
        normalized = normalize_iran_phone(phone_number)
        code = generate_otp_code()
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.OTP_EXPIRE_MINUTES)
        OtpCode.objects.create(
            phone_number=normalized,
            code_hash=hash_secret(code),
            purpose=purpose,
            expires_at=expires_at,
        )
        result: dict[str, Any] = {
            "phone_number": normalized,
            "expires_in_seconds": settings.OTP_EXPIRE_MINUTES * 60,
            # ارسال کد OTP در پاسخ برای تست بدون سرور پیامک
            "dev_otp_code": code,
        }
        return result

    @classmethod
    def verify_otp(
        cls,
        phone_number: str,
        code: str,
        purpose: str,
        full_name: str | None = None,
        username: str | None = None,
        request_id: str = "",
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        normalized = normalize_iran_phone(phone_number)
        otp = (
            OtpCode.objects.filter(phone_number=normalized, purpose=purpose, consumed_at__isnull=True)
            .order_by("-created_at")
            .first()
        )
        now = datetime.now(timezone.utc)
        if not otp:
            raise UnauthorizedError("کد تایید فعالی برای این شماره یافت نشد.")
        if otp.expires_at <= now:
            raise UnauthorizedError("کد تایید منقضی شده است. لطفاً کد جدید دریافت کنید.")
        if otp.attempts_count >= otp.max_attempts:
            raise UnauthorizedError("تعداد تلاش‌های نامعتبر بیش از حد مجاز است. کد جدید دریافت کنید.")

        if not verify_secret(code.strip(), otp.code_hash):
            otp.attempts_count = min(otp.attempts_count + 1, otp.max_attempts)
            otp.save(update_fields=["attempts_count"])
            AuditLog.objects.create(
                request_id=request_id,
                action="login_failed_otp",
                entity_type="otp_codes",
                entity_id=otp.id,
                new_values={"phone_number": normalized},
                ip_address=ip_address,
            )
            raise UnauthorizedError("کد تایید واردشده نادرست است.")

        with transaction.atomic():
            otp.consumed_at = now
            otp.save(update_fields=["consumed_at"])

            user = User.objects.filter(phone_number=normalized).first()
            if not user:
                display_name = (full_name or "").strip() or f"کاربر {normalized[-4:]}"
                clean_uname = (username or "").strip() or None
                if clean_uname and User.objects.filter(username__iexact=clean_uname).exists():
                    raise ConflictError("این نام کاربری قبلاً ثبت شده است.", code="USERNAME_EXISTS")
                user = User.objects.create_user(
                    phone_number=normalized,
                    full_name=display_name,
                    username=clean_uname,
                    is_phone_verified=True,
                )
            elif not user.is_phone_verified:
                user.is_phone_verified = True
                user.save(update_fields=["is_phone_verified", "updated_at"])

        if not user.is_active:
            raise ForbiddenError("حساب کاربری شما غیرفعال شده است.")

        return cls._issue_tokens(user, user_agent=user_agent, ip_address=ip_address)

    @classmethod
    def register_with_password(
        cls,
        phone_number: str,
        full_name: str,
        password: str,
        username: str | None = None,
        email: str | None = None,
        marketing_opt_in: bool = False,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        normalized = normalize_iran_phone(phone_number)
        if User.objects.filter(phone_number=normalized).exists():
            raise ConflictError("کاربری با این شماره موبایل قبلاً ثبت‌نام کرده است.", code="PHONE_EXISTS")

        clean_uname = (username or "").strip() or None
        if clean_uname and User.objects.filter(username__iexact=clean_uname).exists():
            raise ConflictError("این نام کاربری قبلاً ثبت شده است.", code="USERNAME_EXISTS")

        clean_email = (email or "").strip() or None
        if clean_email and User.objects.filter(email__iexact=clean_email).exists():
            raise ConflictError("این ایمیل قبلاً ثبت شده است.", code="EMAIL_EXISTS")

        user = User.objects.create_user(
            phone_number=normalized,
            full_name=full_name.strip(),
            password=password,
            username=clean_uname,
            email=clean_email,
            marketing_opt_in=bool(marketing_opt_in),
            is_phone_verified=False,
        )
        return cls._issue_tokens(user, user_agent=user_agent, ip_address=ip_address)

    @classmethod
    def login_with_password(
        cls,
        identifier: str,
        password: str,
        request_id: str = "",
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        clean = identifier.strip()
        user = User.objects.filter(username__iexact=clean).first()
        audit_target = clean
        if not user:
            try:
                normalized = normalize_iran_phone(clean)
                audit_target = normalized
                user = User.objects.filter(phone_number=normalized).first()
            except Exception:
                user = None

        if not user or not user.check_password(password):
            AuditLog.objects.create(
                actor_user=user,
                request_id=request_id,
                action="login_failed_password",
                entity_type="users",
                entity_id=user.id if user else None,
                new_values={"identifier": audit_target},
                ip_address=ip_address,
            )
            raise UnauthorizedError("نام کاربری/شماره موبایل یا رمز عبور نادرست است.")

        if not user.is_active:
            raise ForbiddenError("حساب کاربری شما غیرفعال است.")

        return cls._issue_tokens(user, user_agent=user_agent, ip_address=ip_address)

    @classmethod
    def refresh_session(
        cls,
        refresh_token: str,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        session = UserSession.objects.select_related("user").filter(
            refresh_token_hash=hash_secret(refresh_token)
        ).first()
        now = datetime.now(timezone.utc)
        if not session or session.revoked_at is not None or session.expires_at <= now:
            raise UnauthorizedError("نشست نامعتبر یا منقضی شده است.")

        if not session.user.is_active:
            raise UnauthorizedError("حساب کاربری فعال نیست.")

        session.revoked_at = now
        session.save(update_fields=["revoked_at"])
        return cls._issue_tokens(session.user, user_agent=user_agent, ip_address=ip_address)

    @staticmethod
    def logout(refresh_token: str) -> None:
        session = UserSession.objects.filter(
            refresh_token_hash=hash_secret(refresh_token),
            revoked_at__isnull=True,
        ).first()
        if session:
            session.revoked_at = datetime.now(timezone.utc)
            session.save(update_fields=["revoked_at"])

    @staticmethod
    def get_profile(user: User) -> dict[str, Any]:
        memberships = (
            SalonStaff.objects.select_related("salon")
            .filter(user=user, is_active=True, salon__is_active=True)
        )
        return {
            "id": str(user.id),
            "username": user.username,
            "phone_number": user.phone_number,
            "full_name": user.full_name,
            "email": user.email,
            "marketing_opt_in": user.marketing_opt_in,
            "is_phone_verified": user.is_phone_verified,
            "is_system_admin": user.is_system_admin,
            "staff_roles": [
                {
                    "salon_id": str(m.salon_id),
                    "salon_slug": m.salon.slug,
                    "salon_name": m.salon.name,
                    "staff_id": str(m.id),
                    "role": m.role,
                    "is_bookable": m.is_bookable,
                    "permissions": m.permissions or {},
                }
                for m in memberships
            ],
        }

    @classmethod
    def update_profile(cls, user: User, payload: dict[str, Any]) -> dict[str, Any]:
        updated_fields: list[str] = []
        if "full_name" in payload and payload["full_name"] is not None:
            user.full_name = payload["full_name"].strip()
            updated_fields.append("full_name")
        if "email" in payload:
            clean_email = (payload["email"] or "").strip() or None
            if clean_email and User.objects.exclude(id=user.id).filter(email__iexact=clean_email).exists():
                raise ConflictError("این ایمیل قبلاً ثبت شده است.", code="EMAIL_EXISTS")
            user.email = clean_email
            updated_fields.append("email")
        if "marketing_opt_in" in payload:
            user.marketing_opt_in = bool(payload["marketing_opt_in"])
            updated_fields.append("marketing_opt_in")
        if updated_fields:
            user.save(update_fields=[*updated_fields, "updated_at"])
        return cls.get_profile(user)

    @staticmethod
    def _issue_tokens(
        user: User,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        access_token = create_access_token(
            user_id=str(user.id),
            phone_number=user.phone_number,
            is_system_admin=user.is_system_admin,
        )
        raw_refresh = generate_opaque_token(32)
        expires_at = datetime.now(timezone.utc) + timedelta(days=settings.JWT_REFRESH_EXPIRE_DAYS)
        UserSession.objects.create(
            user=user,
            refresh_token_hash=hash_secret(raw_refresh),
            expires_at=expires_at,
            user_agent=user_agent,
            ip_address=ip_address,
        )
        return {
            "access_token": access_token,
            "refresh_token": raw_refresh,
            "token_type": "bearer",
            "expires_in_seconds": settings.JWT_ACCESS_EXPIRE_MINUTES * 60,
            "user": {
                "id": str(user.id),
                "username": user.username,
                "phone_number": user.phone_number,
                "full_name": user.full_name,
                "email": user.email,
                "marketing_opt_in": user.marketing_opt_in,
                "is_phone_verified": user.is_phone_verified,
            },
        }

