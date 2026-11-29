"""نقطه ورود اصلی FastAPI برای سامانه رزرو و مدیریت آرایشگاه زنانه."""

from __future__ import annotations

import uuid

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.controllers.auth_controller import router as auth_router
from app.controllers.booking_controller import router as booking_router
from app.core.config import settings
from app.core.exceptions import AppError
from app.core.responses import error_response, ok_response
from app.middlewares.dependencies import build_container
from app.repositories.memory_repos import InMemoryStore


def create_app(store: InMemoryStore | None = None) -> FastAPI:
    app = FastAPI(
        title=settings.app_name,
        description="API هسته سامانه چندسالن رزرو و مدیریت آرایشگاه زنانه (نسخه ۱.۰ — تقویم شمسی و فارسی)",
        version="1.0.0",
    )
    app.state.container = build_container(store=store)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_id_middleware(request: Request, call_next):
        req_id = request.headers.get("X-Request-ID") or f"req-{uuid.uuid4().hex[:12]}"
        request.state.request_id = req_id
        response = await call_next(request)
        response.headers["X-Request-ID"] = req_id
        return response

    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError) -> JSONResponse:
        req_id = getattr(request.state, "request_id", "")
        return JSONResponse(
            status_code=exc.status_code,
            content=error_response(
                code=exc.code,
                message=exc.message,
                details=exc.details,
                data=exc.data,
                request_id=req_id,
            ),
        )

    @app.get("/health", tags=["سلامت سیستم"], summary="بررسی سلامت سرویس")
    def health(request: Request) -> dict:
        req_id = getattr(request.state, "request_id", "")
        mode = "postgresql" if (settings.database_url and store is None) else "in_memory"
        return ok_response(data={"status": "سالم", "storage_mode": mode}, request_id=req_id)

    app.include_router(auth_router)
    app.include_router(booking_router)
    return app


app = create_app()

