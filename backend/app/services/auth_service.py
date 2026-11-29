"""سرویس احراز هویت، مدیریت نشست، OTP، توکن مهمان و کنترل دسترسی (FR-001..FR-007, R-13, R-14)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from app.core.config import settings
from app.core.exceptions import ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationError
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    generate_otp_code,
    hash_password,
    hash_secret,
    normalize_iran_phone,
    verify_password,
    verify_secret,
)
from app.repositories.interfaces import AuthRepositoryProtocol


class AuthService:
    def __init__(self, auth_repo: AuthRepositoryProtocol) -> None:
        self.repo = auth_repo

    def request_otp(self, phone_number: str, purpose: str) -> dict[str, Any]:
        normalized = normalize_iran_phone(phone_number)
        code = generate_otp_code()
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=settings.otp_expire_minutes)
        self.repo.create_otp(
            phone_number=normalized,
            code_hash=hash_secret(code),
            purpose=purpose,
            expires_at=expires_at,
        )
        result: dict[str, Any] = {
            "phone_number": normalized,
            "expires_in_seconds": settings.otp_expire_minutes * 60,
        }
        if settings.expose_dev_otp:
            result["dev_otp_code"] = code
        return result

    def verify_otp(
        self,
        phone_number: str,
        code: str,
        purpose: str,
        full_name: str | None = None,
        request_id: str = "",
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        normalized = normalize_iran_phone(phone_number)
        otp = self.repo.get_latest_active_otp(normalized, purpose)
        now = datetime.now(timezone.utc)
        if not otp:
            raise UnauthorizedError("کد تایید فعالی برای این شماره یافت نشد.")
        if otp["expires_at"] <= now:
            raise UnauthorizedError("کد تایید منقضی شده است. لطفاً کد جدید دریافت کنید.")
        if otp["attempts_count"] >= otp["max_attempts"]:
            raise UnauthorizedError("تعداد تلاش‌های نامعتبر بیش از حد مجاز است. کد جدید دریافت کنید.")

        if not verify_secret(code.strip(), otp["code_hash"]):
            self.repo.increment_otp_attempts(otp["id"])
            self.repo.insert_audit_log(
                salon_id=None,
                actor_user_id=None,
                request_id=request_id,
                action="login_failed_otp",
                entity_type="otp_codes",
                entity_id=otp["id"],
                new_values={"phone_number": normalized},
                ip_address=ip_address,
            )
            raise UnauthorizedError("کد تایید واردشده نادرست است.")

        self.repo.consume_otp(otp["id"])

        user = self.repo.get_user_by_phone(normalized)
        if not user:
            display_name = (full_name or "").strip() or f"کاربر {normalized[-4:]}"
            user = self.repo.create_user(
                phone_number=normalized,
                full_name=display_name,
                is_phone_verified=True,
            )
        elif not user["is_phone_verified"]:
            self.repo.mark_phone_verified(user["id"])
            user["is_phone_verified"] = True

        if not user["is_active"]:
            raise ForbiddenError("حساب کاربری شما غیرفعال شده است.")

        return self._issue_tokens(user, user_agent=user_agent, ip_address=ip_address)

    def register_with_password(
        self,
        phone_number: str,
        full_name: str,
        password: str,
        email: str | None = None,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        normalized = normalize_iran_phone(phone_number)
        existing = self.repo.get_user_by_phone(normalized)
        if existing:
            raise ConflictError("کاربری با این شماره موبایل قبلاً ثبت‌نام کرده است.", code="PHONE_EXISTS")

        user = self.repo.create_user(
            phone_number=normalized,
            full_name=full_name.strip(),
            password_hash=hash_password(password),
            email=email,
            is_phone_verified=False,
        )
        return self._issue_tokens(user, user_agent=user_agent, ip_address=ip_address)

    def login_with_password(
        self,
        phone_number: str,
        password: str,
        request_id: str = "",
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        normalized = normalize_iran_phone(phone_number)
        user = self.repo.get_user_by_phone(normalized)
        if not user or not verify_password(password, user.get("password_hash")):
            self.repo.insert_audit_log(
                salon_id=None,
                actor_user_id=user["id"] if user else None,
                request_id=request_id,
                action="login_failed_password",
                entity_type="users",
                entity_id=user["id"] if user else None,
                new_values={"phone_number": normalized},
                ip_address=ip_address,
            )
            raise UnauthorizedError("شماره موبایل یا رمز عبور نادرست است.")

        if not user["is_active"]:
            raise ForbiddenError("حساب کاربری شما غیرفعال است.")

        return self._issue_tokens(user, user_agent=user_agent, ip_address=ip_address)

    def refresh_session(
        self,
        refresh_token: str,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        session = self.repo.get_session_by_hash(hash_secret(refresh_token))
        now = datetime.now(timezone.utc)
        if not session or session["revoked_at"] is not None or session["expires_at"] <= now:
            raise UnauthorizedError("نشست نامعتبر یا منقضی شده است.")

        user = self.repo.get_user_by_id(session["user_id"])
        if not user or not user["is_active"]:
            raise UnauthorizedError("حساب کاربری فعال نیست.")

        self.repo.revoke_session(session["id"])
        return self._issue_tokens(user, user_agent=user_agent, ip_address=ip_address)

    def logout(self, refresh_token: str) -> None:
        session = self.repo.get_session_by_hash(hash_secret(refresh_token))
        if session and session["revoked_at"] is None:
            self.repo.revoke_session(session["id"])

    def get_profile(self, user_id: str) -> dict[str, Any]:
        user = self.repo.get_user_by_id(user_id)
        if not user:
            raise NotFoundError("کاربر یافت نشد.")
        memberships = self.repo.get_user_staff_memberships(user_id)
        return {
            "id": user["id"],
            "phone_number": user["phone_number"],
            "full_name": user["full_name"],
            "email": user.get("email"),
            "is_phone_verified": user["is_phone_verified"],
            "is_system_admin": user["is_system_admin"],
            "staff_roles": [
                {
                    "salon_id": m["salon_id"],
                    "salon_slug": m["salon_slug"],
                    "salon_name": m["salon_name"],
                    "staff_id": m["id"],
                    "role": m["role"],
                    "permissions": m.get("permissions", {}),
                }
                for m in memberships
            ],
        }

    def require_staff_role(
        self,
        salon_id: str,
        user_id: str,
        allowed_roles: tuple[str, ...],
        required_permission: str | None = None,
    ) -> dict[str, Any]:
        membership = self.repo.get_staff_membership(salon_id, user_id)
        if not membership:
            raise ForbiddenError("شما دسترسی کارکنان به این سالن را ندارید.")
        if membership["role"] not in allowed_roles:
            raise ForbiddenError("نقش کاربری شما مجوز انجام این عملیات را ندارد.")
        if required_permission and membership["role"] == "receptionist":
            perms = membership.get("permissions") or {}
            if not perms.get(required_permission, False):
                raise ForbiddenError("مجوز جزئی برای انجام این عملیات برای پذیرش فعال نشده است.")
        return membership

    def issue_guest_token(self, salon_id: str, appointment_id: str, expires_at: datetime) -> str:
        raw_token = generate_opaque_token(24)
        self.repo.create_guest_token(
            salon_id=salon_id,
            appointment_id=appointment_id,
            token_hash=hash_secret(raw_token),
            expires_at=expires_at,
        )
        return raw_token

    def verify_guest_token(self, salon_id: str, raw_token: str) -> dict[str, Any]:
        tok = self.repo.get_guest_token(hash_secret(raw_token))
        now = datetime.now(timezone.utc)
        if not tok or tok["salon_id"] != salon_id or tok["revoked_at"] is not None or tok["expires_at"] <= now:
            raise UnauthorizedError("لینک یا کد دسترسی مهمان نامعتبر یا منقضی است.")
        return tok

    def _issue_tokens(
        self,
        user: dict[str, Any],
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        access_token = create_access_token(
            user_id=user["id"],
            phone_number=user["phone_number"],
            is_system_admin=user.get("is_system_admin", False),
        )
        raw_refresh = generate_opaque_token(32)
        expires_at = datetime.now(timezone.utc) + timedelta(days=settings.jwt_refresh_expire_days)
        self.repo.create_session(
            user_id=user["id"],
            refresh_token_hash=hash_secret(raw_refresh),
            expires_at=expires_at,
            user_agent=user_agent,
            ip_address=ip_address,
        )
        return {
            "access_token": access_token,
            "refresh_token": raw_refresh,
            "token_type": "bearer",
            "expires_in_seconds": settings.jwt_access_expire_minutes * 60,
            "user": {
                "id": user["id"],
                "phone_number": user["phone_number"],
                "full_name": user["full_name"],
                "is_phone_verified": user["is_phone_verified"],
            },
        }

