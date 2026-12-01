"""ساختار یکسان پاسخ‌های RESTful API."""

from __future__ import annotations

from typing import Any

from rest_framework.request import Request
from rest_framework.response import Response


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


def api_ok(
    request: Request,
    data: Any = None,
    message: str = "عملیات با موفقیت انجام شد.",
    status_code: int = 200,
) -> Response:
    req_id = getattr(request, "request_id", "")
    return Response(ok_response(data=data, message=message, request_id=req_id), status=status_code)

