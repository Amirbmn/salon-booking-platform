"""تزریق وابستگی‌ها و احراز هویت JWT در FastAPI."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from fastapi import Depends, Header, Request

from app.core.config import settings
from app.core.database import PostgresSessionManager
from app.core.exceptions import UnauthorizedError
from app.core.security import decode_access_token
from app.repositories.interfaces import AuthRepositoryProtocol, SalonBookingRepositoryProtocol
from app.repositories.memory_repos import InMemoryAuthRepository, InMemoryBookingRepository, InMemoryStore
from app.repositories.postgres_auth_repo import PostgresAuthRepository
from app.repositories.postgres_booking_repo import PostgresBookingRepository
from app.services.auth_service import AuthService
from app.services.availability_service import AvailabilityService
from app.services.booking_service import BookingService
from app.services.lifecycle_service import AppointmentStateService


@dataclass
class ServiceContainer:
    auth_repo: AuthRepositoryProtocol
    booking_repo: SalonBookingRepositoryProtocol
    auth_service: AuthService
    availability_service: AvailabilityService
    booking_service: BookingService
    lifecycle_service: AppointmentStateService


def build_container(store: InMemoryStore | None = None) -> ServiceContainer:
    if settings.database_url and store is None:
        db = PostgresSessionManager(settings.database_url)
        auth_repo: AuthRepositoryProtocol = PostgresAuthRepository(db)
        booking_repo: SalonBookingRepositoryProtocol = PostgresBookingRepository(db)
    else:
        mem_store = store or InMemoryStore(seed=True)
        auth_repo = InMemoryAuthRepository(mem_store)
        booking_repo = InMemoryBookingRepository(mem_store)

    auth_svc = AuthService(auth_repo)
    avail_svc = AvailabilityService(booking_repo)
    booking_svc = BookingService(booking_repo, avail_svc, auth_svc)
    lifecycle_svc = AppointmentStateService(booking_repo, avail_svc, auth_svc)

    return ServiceContainer(
        auth_repo=auth_repo,
        booking_repo=booking_repo,
        auth_service=auth_svc,
        availability_service=avail_svc,
        booking_service=booking_svc,
        lifecycle_service=lifecycle_svc,
    )


def get_container(request: Request) -> ServiceContainer:
    return request.app.state.container


def get_request_id(request: Request) -> str:
    return getattr(request.state, "request_id", "")


def get_optional_user(
    authorization: str | None = Header(default=None),
    container: ServiceContainer = Depends(get_container),
) -> dict[str, Any] | None:
    if not authorization:
        return None
    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise UnauthorizedError("فرمت هدر Authorization نامعتبر است.")
    payload = decode_access_token(parts[1])
    user = container.auth_repo.get_user_by_id(payload["sub"])
    if not user or not user["is_active"]:
        raise UnauthorizedError("حساب کاربری معتبر نیست یا غیرفعال شده است.")
    return user


def get_current_user(
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    if not user:
        raise UnauthorizedError("برای دسترسی به این بخش باید وارد حساب کاربری شوید.")
    return user

