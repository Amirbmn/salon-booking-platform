"""تنظیمات مرکزی برنامه."""

from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    app_name: str = os.getenv("APP_NAME", "سامانه رزرو و مدیریت آرایشگاه زنانه")
    app_env: str = os.getenv("APP_ENV", "development")
    database_url: str = os.getenv("DATABASE_URL", "")
    jwt_secret_key: str = os.getenv(
        "JWT_SECRET_KEY",
        "dev-only-salon-booking-secret-key-change-in-production-2026",
    )
    jwt_algorithm: str = "HS256"
    jwt_access_expire_minutes: int = int(os.getenv("JWT_ACCESS_EXPIRE_MINUTES", "15"))
    jwt_refresh_expire_days: int = int(os.getenv("JWT_REFRESH_EXPIRE_DAYS", "14"))
    default_timezone: str = os.getenv("DEFAULT_TIMEZONE", "Asia/Tehran")
    otp_expire_minutes: int = int(os.getenv("OTP_EXPIRE_MINUTES", "5"))
    expose_dev_otp: bool = os.getenv("EXPOSE_DEV_OTP", "true").lower() == "true"


settings = Settings()

