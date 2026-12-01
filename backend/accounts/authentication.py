"""احراز هویت JWT برای DRF."""

from __future__ import annotations

from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.request import Request

from accounts.models import User
from common.exceptions import UnauthorizedError
from common.validators import decode_access_token


class JWTAuthentication(BaseAuthentication):
    def authenticate(self, request: Request):
        header = request.headers.get("Authorization")
        if not header:
            return None
        parts = header.split(" ", 1)
        if len(parts) != 2 or parts[0].lower() != "bearer":
            raise AuthenticationFailed("فرمت هدر Authorization نامعتبر است.")

        try:
            payload = decode_access_token(parts[1])
        except UnauthorizedError as exc:
            raise AuthenticationFailed(exc.message) from exc

        user = User.objects.filter(id=payload["sub"], is_active=True).first()
        if not user:
            raise AuthenticationFailed("حساب کاربری معتبر نیست یا غیرفعال شده است.")
        return (user, payload)

