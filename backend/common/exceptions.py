"""استثناهای دامنه و هندلر یکپارچه خطا برای DRF با پیام‌های فارسی."""

from __future__ import annotations

from typing import Any

from rest_framework.exceptions import (
    AuthenticationFailed,
    NotAuthenticated,
    PermissionDenied,
    Throttled,
    ValidationError as DrfValidationError,
)
from rest_framework.response import Response

from common.responses import error_response


class AppError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
        details: dict[str, Any] | None = None,
        data: Any = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}
        self.data = data


class UnauthorizedError(AppError):
    def __init__(self, message: str = "احراز هویت انجام نشده یا نشست نامعتبر است.", code: str = "UNAUTHORIZED") -> None:
        super().__init__(code=code, message=message, status_code=401)


class ForbiddenError(AppError):
    def __init__(self, message: str = "شما مجوز انجام این عملیات را ندارید.", code: str = "FORBIDDEN") -> None:
        super().__init__(code=code, message=message, status_code=403)


class NotFoundError(AppError):
    def __init__(self, message: str = "مورد درخواستی یافت نشد.", code: str = "NOT_FOUND") -> None:
        super().__init__(code=code, message=message, status_code=404)


class ConflictError(AppError):
    def __init__(
        self,
        message: str = "تداخل زمانی یا تکراری‌بودن عملیات رخ داده است.",
        code: str = "CONFLICT",
        data: Any = None,
    ) -> None:
        super().__init__(code=code, message=message, status_code=409, data=data)


class DomainValidationError(AppError):
    def __init__(self, message: str, code: str = "VALIDATION_ERROR", details: dict[str, Any] | None = None) -> None:
        super().__init__(code=code, message=message, status_code=422, details=details)


def custom_exception_handler(exc: Exception, context: dict[str, Any]) -> Response | None:
    request = context.get("request")
    req_id = getattr(request, "request_id", "") if request else ""

    if isinstance(exc, AppError):
        return Response(
            error_response(
                code=exc.code,
                message=exc.message,
                details=exc.details,
                data=exc.data,
                request_id=req_id,
            ),
            status=exc.status_code,
        )

    from rest_framework.views import exception_handler

    response = exception_handler(exc, context)
    if response is None:
        return None

    if isinstance(exc, (NotAuthenticated, AuthenticationFailed)):
        code = "UNAUTHORIZED"
        msg = str(exc.detail) if exc.detail else "برای دسترسی به این بخش باید وارد حساب کاربری شوید."
    elif isinstance(exc, PermissionDenied):
        code = "FORBIDDEN"
        msg = str(exc.detail) if exc.detail else "شما مجوز انجام این عملیات را ندارید."
    elif isinstance(exc, Throttled):
        code = "RATE_LIMITED"
        msg = "تعداد درخواست‌های شما بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید."
    elif isinstance(exc, DrfValidationError):
        code = "VALIDATION_ERROR"
        msg = "اطلاعات ورودی نامعتبر است."
    else:
        code = "HTTP_ERROR"
        msg = "خطایی در پردازش درخواست رخ داد."

    details = response.data if isinstance(response.data, dict) else {"detail": response.data}
    return Response(
        error_response(code=code, message=msg, details=details, request_id=req_id),
        status=response.status_code,
    )
