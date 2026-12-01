"""میان‌افزار اختصاص شناسه یکتای درخواست (NFR-19)."""

from __future__ import annotations

import uuid
from typing import Callable

from django.http import HttpRequest, HttpResponse


class RequestIDMiddleware:
    def __init__(self, get_response: Callable[[HttpRequest], HttpResponse]) -> None:
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        req_id = request.headers.get("X-Request-ID") or f"req-{uuid.uuid4().hex[:12]}"
        request.request_id = req_id  # type: ignore[attr-defined]
        response = self.get_response(request)
        response["X-Request-ID"] = req_id
        return response

