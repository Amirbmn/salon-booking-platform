"""ماشین وضعیت نوبت، قوانین لغو و جابه‌جایی اتمیک (FR-038..FR-046, BR-07..BR-09, R-11)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from app.core.exceptions import ForbiddenError, NotFoundError, ValidationError
from app.repositories.interfaces import SalonBookingRepositoryProtocol
from app.services.auth_service import AuthService
from app.services.availability_service import AvailabilityService
from app.services.booking_service import BookingService


# گذارهای مجاز وضعیت نوبت (FR-038, FR-039, R-11)
ALLOWED_STATUS_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"confirmed", "cancelled"},
    "confirmed": {"in_progress", "cancelled", "no_show"},
    "in_progress": {"completed"},
    "completed": set(),
    "cancelled": set(),
    "no_show": set(),
}


class AppointmentStateService:
    """سرویس مشترک مدیریت گذار وضعیت، لغو و جابه‌جایی اتمیک (قابل استفاده توسط متین و کیارش)."""

    def __init__(
        self,
        repo: SalonBookingRepositoryProtocol,
        availability_service: AvailabilityService,
        auth_service: AuthService,
    ) -> None:
        self.repo = repo
        self.availability = availability_service
        self.auth = auth_service

    def cancel_appointment(
        self,
        salon_slug: str,
        appointment_id: str,
        reason: str | None = None,
        is_policy_override: bool = False,
        current_user: dict[str, Any] | None = None,
        guest_token: str | None = None,
        request_id: str = "",
    ) -> dict[str, Any]:
        salon = self.repo.get_salon_by_slug(salon_slug)
        if not salon:
            raise NotFoundError("سالن مورد نظر یافت نشد.")

        app = self.repo.get_appointment_detail(salon["id"], appointment_id)
        if not app:
            raise NotFoundError("نوبت مورد نظر یافت نشد.")

        actor_role, actor_user_id = self._authorize_actor(
            salon=salon,
            app=app,
            current_user=current_user,
            guest_token=guest_token,
            required_reception_perm="can_cancel",
        )

        if "cancelled" not in ALLOWED_STATUS_TRANSITIONS.get(app["status"], set()):
            raise ValidationError(
                f"نوبت در وضعیت «{app['status']}» قابل لغو نیست.",
                code="INVALID_STATUS_TRANSITION",
            )

        now_utc = datetime.now(timezone.utc)
        cancel_hours = (app.get("policy_snapshot") or {}).get(
            "cancellation_hours", salon["default_cancellation_hours"]
        )
        deadline = app["start_at"] - timedelta(hours=cancel_hours)

        if now_utc > deadline:
            if actor_role == "manager" and is_policy_override:
                if not reason or not reason.strip():
                    raise ValidationError("برای لغو خارج از مهلت توسط مدیر، ثبت دلیل الزامی است.")
            else:
                raise ValidationError(
                    f"مهلت مجاز لغو ({cancel_hours} ساعت قبل از نوبت) به پایان رسیده است.",
                    code="CANCELLATION_DEADLINE_PASSED",
                )

        if actor_role in ("manager", "receptionist") and (not reason or not reason.strip()):
            raise ValidationError("ثبت دلیل لغو توسط کارکنان سالن الزامی است.")

        audit_entry = None
        if is_policy_override:
            audit_entry = {
                "actor_user_id": actor_user_id,
                "request_id": request_id,
                "action": "policy_override_cancel",
                "entity_type": "appointments",
                "old_values": {"status": app["status"]},
                "new_values": {"status": "cancelled", "reason": reason},
            }

        updated = self.repo.update_appointment_status(
            salon_id=salon["id"],
            appointment_id=app["id"],
            new_status="cancelled",
            history_entry={
                "event_type": "status_change",
                "from_status": app["status"],
                "to_status": "cancelled",
                "reason": reason or "لغو توسط مشتری",
                "is_policy_override": is_policy_override and actor_role == "manager",
                "changed_by_user_id": actor_user_id,
            },
            audit_entry=audit_entry,
        )
        detail = self.repo.get_appointment_detail(salon["id"], updated["id"]) or updated
        return BookingService._format_appointment_response(salon, detail)

    def reschedule_appointment(
        self,
        salon_slug: str,
        appointment_id: str,
        new_start_at: datetime,
        staff_id: str | None = None,
        reason: str | None = None,
        is_policy_override: bool = False,
        current_user: dict[str, Any] | None = None,
        guest_token: str | None = None,
        request_id: str = "",
    ) -> dict[str, Any]:
        """جابه‌جایی اتمیک نوبت؛ در صورت شکست، نوبت قبلی دست‌نخورده حفظ می‌شود (FR-042, BR-08)."""
        salon = self.repo.get_salon_by_slug(salon_slug)
        if not salon:
            raise NotFoundError("سالن مورد نظر یافت نشد.")

        app = self.repo.get_appointment_detail(salon["id"], appointment_id)
        if not app:
            raise NotFoundError("نوبت مورد نظر یافت نشد.")

        actor_role, actor_user_id = self._authorize_actor(
            salon=salon,
            app=app,
            current_user=current_user,
            guest_token=guest_token,
            required_reception_perm="can_cancel",
        )

        if app["status"] not in ("pending", "confirmed"):
            raise ValidationError("فقط نوبت‌های در انتظار یا تاییدشده قابل جابه‌جایی هستند.")

        now_utc = datetime.now(timezone.utc)
        resched_hours = (app.get("policy_snapshot") or {}).get(
            "reschedule_hours", salon["default_reschedule_hours"]
        )
        deadline = app["start_at"] - timedelta(hours=resched_hours)
        if now_utc > deadline and not (actor_role == "manager" and is_policy_override):
            raise ValidationError(
                f"مهلت مجاز جابه‌جایی ({resched_hours} ساعت قبل از نوبت) به پایان رسیده است.",
                code="RESCHEDULE_DEADLINE_PASSED",
            )

        requested_items = [
            {
                "service_id": s["service_id"],
                "staff_id": staff_id or s["staff_id"],
                "modifier_ids": [m["id"] for m in s.get("selected_modifiers_snapshot", [])],
            }
            for s in app.get("services", [])
        ]

        plan = self.availability.validate_and_build_allocation_plan(
            salon=salon,
            start_at=new_start_at,
            requested_items=requested_items,
            exclude_appointment_id=app["id"],
        )

        new_service_items = [
            {
                "id": s.id,
                "service_id": s.service_id,
                "staff_id": s.staff_id,
                "sequence_order": s.sequence_order,
                "service_title_snapshot": s.service_title_snapshot,
                "selected_modifiers_snapshot": s.selected_modifiers_snapshot,
                "planned_duration_minutes": s.planned_duration_minutes,
                "buffer_before_minutes": s.buffer_before_minutes,
                "buffer_after_minutes": s.buffer_after_minutes,
                "booked_price": s.booked_price,
                "start_at": s.start_at,
                "end_at": s.end_at,
                "block_start": s.block_start,
                "block_end": s.block_end,
            }
            for s in plan.service_steps
        ]
        new_allocs = [
            {
                "appointment_service_id": a.appointment_service_id,
                "resource_id": a.resource_id,
                "resource_unit_no": a.resource_unit_no,
                "block_start": a.block_start,
                "block_end": a.block_end,
            }
            for a in plan.resource_allocations
        ]

        updated = self.repo.reschedule_appointment_atomic(
            salon_id=salon["id"],
            appointment_id=app["id"],
            new_start_at=plan.start_at,
            new_end_at=plan.end_at,
            new_service_items=new_service_items,
            new_resource_allocations=new_allocs,
            history_entry={
                "event_type": "reschedule",
                "from_status": app["status"],
                "to_status": app["status"],
                "old_start_at": app["start_at"],
                "new_start_at": plan.start_at,
                "reason": reason or "جابه‌جایی زمان نوبت",
                "is_policy_override": is_policy_override and actor_role == "manager",
                "changed_by_user_id": actor_user_id,
            },
        )
        detail = self.repo.get_appointment_detail(salon["id"], updated["id"]) or updated
        return BookingService._format_appointment_response(salon, detail)

    def transition_status(
        self,
        salon_slug: str,
        appointment_id: str,
        to_status: str,
        staff_user_id: str,
        reason: str | None = None,
    ) -> dict[str, Any]:
        """تغییر وضعیت نوبت توسط کارکنان مجاز (برای استفاده در پنل آرایشگر و مدیر)."""
        salon = self.repo.get_salon_by_slug(salon_slug)
        if not salon:
            raise NotFoundError("سالن مورد نظر یافت نشد.")

        membership = self.auth.require_staff_role(
            salon_id=salon["id"],
            user_id=staff_user_id,
            allowed_roles=("manager", "stylist", "receptionist"),
        )

        app = self.repo.get_appointment_detail(salon["id"], appointment_id)
        if not app:
            raise NotFoundError("نوبت مورد نظر یافت نشد.")

        if membership["role"] == "stylist":
            assigned_staff_ids = {s["staff_id"] for s in app.get("services", [])}
            if membership["id"] not in assigned_staff_ids:
                raise ForbiddenError("آرایشگر فقط می‌تواند وضعیت نوبت‌های متعلق به خود را تغییر دهد.")

        if to_status not in ALLOWED_STATUS_TRANSITIONS.get(app["status"], set()):
            raise ValidationError(
                f"گذار وضعیت از «{app['status']}» به «{to_status}» مجاز نیست.",
                code="INVALID_STATUS_TRANSITION",
            )

        updated = self.repo.update_appointment_status(
            salon_id=salon["id"],
            appointment_id=app["id"],
            new_status=to_status,
            history_entry={
                "event_type": "status_change",
                "from_status": app["status"],
                "to_status": to_status,
                "reason": reason or f"تغییر وضعیت به {to_status}",
                "is_policy_override": False,
                "changed_by_user_id": staff_user_id,
            },
        )
        detail = self.repo.get_appointment_detail(salon["id"], updated["id"]) or updated
        return BookingService._format_appointment_response(salon, detail)

    def _authorize_actor(
        self,
        salon: dict[str, Any],
        app: dict[str, Any],
        current_user: dict[str, Any] | None,
        guest_token: str | None,
        required_reception_perm: str,
    ) -> tuple[str, str | None]:
        if guest_token:
            tok = self.auth.verify_guest_token(salon["id"], guest_token)
            if tok["appointment_id"] != app["id"]:
                raise ForbiddenError("توکن مهمان متعلق به این نوبت نیست.")
            return "customer", None

        if not current_user:
            raise ForbiddenError("برای انجام این عملیات باید وارد حساب کاربری شوید یا توکن مهمان ارائه دهید.")

        staff = self.auth.repo.get_staff_membership(salon["id"], current_user["id"])
        if staff:
            if staff["role"] == "manager":
                return "manager", current_user["id"]
            if staff["role"] == "receptionist":
                if not (staff.get("permissions") or {}).get(required_reception_perm, False):
                    raise ForbiddenError("پذیرش مجوز انجام این عملیات را ندارد.")
                return "receptionist", current_user["id"]

        customer = self.auth.repo.get_salon_customer_by_user(salon["id"], current_user["id"])
        if customer and customer["id"] == app["salon_customer_id"]:
            return "customer", current_user["id"]

        raise ForbiddenError("شما مجوز دسترسی به این نوبت را ندارید.")

