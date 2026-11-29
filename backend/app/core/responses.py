"""ساختار یکسان پاسخ‌های API."""

from __future__ import annotations

from typing import Any


def ok_response(
    data: Any = None,
    message: str = "عملیات با موفقیت انجام شد.",
    request_id: str = "",
) -> dict[str, Any]:
    return {
        "success": True,
        "message": message,
        "data": data,
        "error": None,
        "request_id": request_id,
    }


def error_response(
    code: str,
    message: str,
    details: dict[str, Any] | None = None,
    data: Any = None,
    request_id: str = "",
) -> dict[str, Any]:
    return {
        "success": False,
        "message": message,
        "data": data,
        "error": {
            "code": code,
            "details": details or {},
        },
        "request_id": request_id,
    }

