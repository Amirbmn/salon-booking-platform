"""کنترلر احراز هویت و پروفایل کاربر (FR-001..FR-007)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Request

from app.core.responses import ok_response
from app.middlewares.dependencies import ServiceContainer, get_container, get_current_user, get_request_id
from app.schemas.auth import (
    LoginSchema,
    LogoutSchema,
    OtpRequestSchema,
    OtpVerifySchema,
    RefreshTokenSchema,
    RegisterSchema,
)

router = APIRouter(prefix="/api/v1/auth", tags=["احراز هویت و نشست"])


@router.post("/otp/request", summary="درخواست کد تایید یک‌بارمصرف (OTP)")
def request_otp(
    body: OtpRequestSchema,
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.auth_service.request_otp(body.phone_number, body.purpose)
    return ok_response(data=data, message="کد تایید ارسال شد.", request_id=request_id)


@router.post("/otp/verify", summary="تایید کد OTP و ورود / ثبت‌نام")
def verify_otp(
    body: OtpVerifySchema,
    request: Request,
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    data = container.auth_service.verify_otp(
        phone_number=body.phone_number,
        code=body.code,
        purpose=body.purpose,
        full_name=body.full_name,
        request_id=request_id,
        user_agent=ua,
        ip_address=ip,
    )
    return ok_response(data=data, message="ورود با موفقیت انجام شد.", request_id=request_id)


@router.post("/register", status_code=201, summary="ثبت‌نام با رمز عبور")
def register(
    body: RegisterSchema,
    request: Request,
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    data = container.auth_service.register_with_password(
        phone_number=body.phone_number,
        full_name=body.full_name,
        password=body.password,
        email=body.email,
        user_agent=ua,
        ip_address=ip,
    )
    return ok_response(data=data, message="ثبت‌نام با موفقیت انجام شد.", request_id=request_id)


@router.post("/login", summary="ورود با شماره موبایل و رمز عبور")
def login(
    body: LoginSchema,
    request: Request,
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    data = container.auth_service.login_with_password(
        phone_number=body.phone_number,
        password=body.password,
        request_id=request_id,
        user_agent=ua,
        ip_address=ip,
    )
    return ok_response(data=data, message="ورود با موفقیت انجام شد.", request_id=request_id)


@router.post("/refresh", summary="تمدید نشست با Refresh Token")
def refresh_token(
    body: RefreshTokenSchema,
    request: Request,
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    ip = request.client.host if request.client else None
    ua = request.headers.get("user-agent")
    data = container.auth_service.refresh_session(body.refresh_token, user_agent=ua, ip_address=ip)
    return ok_response(data=data, message="نشست با موفقیت تمدید شد.", request_id=request_id)


@router.post("/logout", summary="خروج و ابطال نشست")
def logout(
    body: LogoutSchema,
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    container.auth_service.logout(body.refresh_token)
    return ok_response(data=None, message="خروج با موفقیت انجام شد.", request_id=request_id)


@router.get("/me", summary="دریافت اطلاعات پروفایل و نقش‌های کاربر")
def me(
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.auth_service.get_profile(current_user["id"])
    return ok_response(data=data, request_id=request_id)

