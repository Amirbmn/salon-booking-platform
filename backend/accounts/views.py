"""ویوهای DRF برای احراز هویت و پروفایل کاربر."""

from __future__ import annotations

from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from accounts.serializers import (
    LoginSerializer,
    LogoutSerializer,
    OtpRequestSerializer,
    OtpVerifySerializer,
    ProfileUpdateSerializer,
    RefreshTokenSerializer,
    RegisterSerializer,
)
from accounts.services import AuthService
from common.responses import api_ok


def _client_meta(request: Request) -> tuple[str | None, str | None]:
    ip = request.META.get("REMOTE_ADDR")
    ua = request.headers.get("User-Agent")
    return ua, ip


class OtpRequestView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "otp_request"

    def post(self, request: Request):
        ser = OtpRequestSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = AuthService.request_otp(
            phone_number=ser.validated_data["phone_number"],
            purpose=ser.validated_data["purpose"],
        )
        return api_ok(request, data=data, message="کد تایید تولید و در پاسخ ارائه شد.")


class OtpVerifyView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "otp_verify"

    def post(self, request: Request):
        ser = OtpVerifySerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        ua, ip = _client_meta(request)
        data = AuthService.verify_otp(
            phone_number=ser.validated_data["phone_number"],
            code=ser.validated_data["code"],
            purpose=ser.validated_data["purpose"],
            full_name=ser.validated_data.get("full_name"),
            username=ser.validated_data.get("username"),
            request_id=getattr(request, "request_id", ""),
            user_agent=ua,
            ip_address=ip,
        )
        return api_ok(request, data=data, message="ورود با موفقیت انجام شد.")


class RegisterView(APIView):
    def post(self, request: Request):
        ser = RegisterSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        ua, ip = _client_meta(request)
        data = AuthService.register_with_password(
            phone_number=ser.validated_data["phone_number"],
            full_name=ser.validated_data["full_name"],
            username=ser.validated_data.get("username"),
            password=ser.validated_data["password"],
            email=ser.validated_data.get("email"),
            marketing_opt_in=ser.validated_data.get("marketing_opt_in", False),
            user_agent=ua,
            ip_address=ip,
        )
        return api_ok(request, data=data, message="ثبت‌نام با موفقیت انجام شد.", status_code=201)


class LoginView(APIView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth_login"

    def post(self, request: Request):
        ser = LoginSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        ua, ip = _client_meta(request)
        data = AuthService.login_with_password(
            identifier=ser.validated_data["identifier"],
            password=ser.validated_data["password"],
            request_id=getattr(request, "request_id", ""),
            user_agent=ua,
            ip_address=ip,
        )
        return api_ok(request, data=data, message="ورود با موفقیت انجام شد.")


class RefreshTokenView(APIView):
    def post(self, request: Request):
        ser = RefreshTokenSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        ua, ip = _client_meta(request)
        data = AuthService.refresh_session(
            refresh_token=ser.validated_data["refresh_token"],
            user_agent=ua,
            ip_address=ip,
        )
        return api_ok(request, data=data, message="نشست با موفقیت تمدید شد.")


class LogoutView(APIView):
    def post(self, request: Request):
        ser = LogoutSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        AuthService.logout(ser.validated_data["refresh_token"])
        return api_ok(request, data=None, message="خروج با موفقیت انجام شد.")


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request):
        data = AuthService.get_profile(request.user)
        return api_ok(request, data=data)

    def patch(self, request: Request):
        ser = ProfileUpdateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = AuthService.update_profile(request.user, ser.validated_data)
        return api_ok(request, data=data, message="اطلاعات حساب به‌روزرسانی شد.")

