"""استثناهای استاندارد دامنه با پیام‌های فارسی."""

from __future__ import annotations

from typing import Any


class AppError(Exception):
    """کلاس پایه خطاهای منطقی و دامنه در سامانه."""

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


class ValidationError(AppError):
    def __init__(self, message: str, code: str = "VALIDATION_ERROR", details: dict[str, Any] | None = None) -> None:
        super().__init__(code=code, message=message, status_code=422, details=details)

