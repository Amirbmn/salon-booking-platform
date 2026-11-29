"""مدل‌های ورودی و خروجی احراز هویت و کنترل دسترسی (FR-001..FR-007)."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field


class OtpRequestSchema(BaseModel):
    phone_number: str = Field(..., description="شماره موبایل کاربر")
    purpose: Literal["login", "register", "guest_verify"] = Field(
        default="login",
        description="هدف ارسال کد تایید",
    )


class OtpVerifySchema(BaseModel):
    phone_number: str = Field(..., description="شماره موبایل کاربر")
    code: str = Field(..., min_length=4, max_length=10, description="کد تایید ۶ رقمی")
    purpose: Literal["login", "register", "guest_verify"] = Field(default="login")
    full_name: str | None = Field(default=None, max_length=150, description="نام کامل برای ثبت‌نام اولیه")


class RegisterSchema(BaseModel):
    phone_number: str = Field(..., description="شماره موبایل")
    full_name: str = Field(..., min_length=2, max_length=150, description="نام و نام خانوادگی")
    password: str = Field(..., min_length=8, max_length=128, description="رمز عبور حداقل ۸ کاراکتر")
    email: str | None = Field(default=None, max_length=255)


class LoginSchema(BaseModel):
    phone_number: str = Field(..., description="شماره موبایل")
    password: str = Field(..., min_length=1, max_length=128)


class RefreshTokenSchema(BaseModel):
    refresh_token: str = Field(..., min_length=10)


class LogoutSchema(BaseModel):
    refresh_token: str = Field(..., min_length=10)

