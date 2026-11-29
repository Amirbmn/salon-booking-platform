"""قراردادهای لایه Repository برای جداسازی کامل منطق از دیتابیس."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Protocol


class AuthRepositoryProtocol(Protocol):
    def get_user_by_phone(self, phone_number: str) -> dict[str, Any] | None: ...
    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None: ...
    def create_user(
        self,
        phone_number: str,
        full_name: str,
        password_hash: str | None = None,
        email: str | None = None,
        is_phone_verified: bool = False,
    ) -> dict[str, Any]: ...
    def mark_phone_verified(self, user_id: str) -> None: ...
    def create_otp(
        self,
        phone_number: str,
        code_hash: str,
        purpose: str,
        expires_at: datetime,
    ) -> dict[str, Any]: ...
    def get_latest_active_otp(self, phone_number: str, purpose: str) -> dict[str, Any] | None: ...
    def increment_otp_attempts(self, otp_id: str) -> int: ...
    def consume_otp(self, otp_id: str) -> None: ...
    def create_session(
        self,
        user_id: str,
        refresh_token_hash: str,
        expires_at: datetime,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]: ...
    def get_session_by_hash(self, refresh_token_hash: str) -> dict[str, Any] | None: ...
    def revoke_session(self, session_id: str) -> None: ...
    def get_user_staff_memberships(self, user_id: str) -> list[dict[str, Any]]: ...
    def get_staff_membership(self, salon_id: str, user_id: str) -> dict[str, Any] | None: ...
    def get_salon_customer_by_user(self, salon_id: str, user_id: str) -> dict[str, Any] | None: ...
    def get_guest_token(self, token_hash: str) -> dict[str, Any] | None: ...
    def create_guest_token(
        self,
        salon_id: str,
        appointment_id: str,
        token_hash: str,
        expires_at: datetime,
    ) -> dict[str, Any]: ...
    def insert_audit_log(
        self,
        salon_id: str | None,
        actor_user_id: str | None,
        request_id: str,
        action: str,
        entity_type: str,
        entity_id: str | None = None,
        old_values: dict[str, Any] | None = None,
        new_values: dict[str, Any] | None = None,
        ip_address: str | None = None,
    ) -> None: ...


class SalonBookingRepositoryProtocol(Protocol):
    def get_salon_by_slug(self, slug: str) -> dict[str, Any] | None: ...
    def get_salon_by_id(self, salon_id: str) -> dict[str, Any] | None: ...
    def get_working_hours(self, salon_id: str, day_of_week: int) -> dict[str, Any] | None: ...
    def get_services_by_ids(self, salon_id: str, service_ids: list[str]) -> list[dict[str, Any]]: ...
    def get_modifiers_by_ids(self, salon_id: str, modifier_ids: list[str]) -> list[dict[str, Any]]: ...
    def get_qualified_staff_for_services(self, salon_id: str, service_ids: list[str]) -> list[dict[str, Any]]: ...
    def get_staff_shifts_for_day(self, salon_id: str, staff_ids: list[str], day_of_week: int) -> list[dict[str, Any]]: ...
    def get_time_offs_in_range(
        self,
        salon_id: str,
        staff_ids: list[str],
        range_start: datetime,
        range_end: datetime,
    ) -> list[dict[str, Any]]: ...
    def get_active_staff_slots_in_range(
        self,
        salon_id: str,
        staff_ids: list[str],
        range_start: datetime,
        range_end: datetime,
        exclude_appointment_id: str | None = None,
    ) -> list[dict[str, Any]]: ...
    def get_service_resources(self, salon_id: str, service_ids: list[str]) -> list[dict[str, Any]]: ...
    def get_active_resource_allocations_in_range(
        self,
        salon_id: str,
        resource_ids: list[str],
        range_start: datetime,
        range_end: datetime,
        exclude_appointment_id: str | None = None,
    ) -> list[dict[str, Any]]: ...
    def get_discount_by_code(self, salon_id: str, code: str) -> dict[str, Any] | None: ...
    def upsert_salon_customer(
        self,
        salon_id: str,
        full_name: str,
        phone_number: str,
        user_id: str | None = None,
    ) -> dict[str, Any]: ...
    def get_appointment_by_idempotency(self, salon_id: str, idempotency_key: str) -> dict[str, Any] | None: ...
    def create_appointment_atomic(
        self,
        salon_id: str,
        appointment_data: dict[str, Any],
        service_items: list[dict[str, Any]],
        resource_allocations: list[dict[str, Any]],
        history_entry: dict[str, Any],
        notification_entry: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...
    def get_appointment_detail(self, salon_id: str, appointment_id: str) -> dict[str, Any] | None: ...
    def get_appointment_by_tracking_code(self, salon_id: str, tracking_code: str) -> dict[str, Any] | None: ...
    def list_customer_appointments(self, salon_id: str, salon_customer_id: str) -> list[dict[str, Any]]: ...
    def update_appointment_status(
        self,
        salon_id: str,
        appointment_id: str,
        new_status: str,
        history_entry: dict[str, Any],
        notification_entry: dict[str, Any] | None = None,
        audit_entry: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...
    def reschedule_appointment_atomic(
        self,
        salon_id: str,
        appointment_id: str,
        new_start_at: datetime,
        new_end_at: datetime,
        new_service_items: list[dict[str, Any]],
        new_resource_allocations: list[dict[str, Any]],
        history_entry: dict[str, Any],
        notification_entry: dict[str, Any] | None = None,
        audit_entry: dict[str, Any] | None = None,
    ) -> dict[str, Any]: ...
    def expire_pending_holds(self, now: datetime) -> int: ...

