"""ماشین وضعیت نوبت، قوانین لغو و جابه‌جایی اتمیک (FR-038..FR-046, BR-07..BR-09, R-11)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from django.db import transaction

from accounts.models import AuditLog, User
from accounts.permissions import require_staff_role
from bookings.models import (
    Appointment,
    AppointmentResourceAllocation,
    AppointmentService,
    AppointmentStatusHistory,
    GuestAccessToken,
)
from bookings.services.availability import AvailabilityService
from bookings.services.booking import BookingService
from common.exceptions import ConflictError, DomainValidationError, ForbiddenError, NotFoundError, UnauthorizedError
from common.jalali import local_day_bounds_utc
from common.validators import hash_secret
from salons.models import OperationalNotification, Salon, SalonCustomer, SalonStaff

ALLOWED_STATUS_TRANSITIONS: dict[str, set[str]] = {
    "pending": {"confirmed", "cancelled"},
    "confirmed": {"in_progress", "cancelled", "no_show"},
    "in_progress": {"completed"},
    "completed": set(),
    "cancelled": set(),
    "no_show": set(),
}


class AppointmentStateService:
    @classmethod
    def cancel_appointment(
        cls,
        salon: Salon,
        appointment_id: str,
        reason: str | None = None,
        is_policy_override: bool = False,
        current_user: User | None = None,
        guest_token: str | None = None,
        request_id: str = "",
        auto_rearrange: bool = True,
    ) -> dict[str, Any]:
        app = (
            Appointment.objects.filter(salon=salon, id=appointment_id)
            .select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .first()
        )
        if not app:
            raise NotFoundError("نوبت مورد نظر یافت نشد.")

        actor_role, actor_user = cls._authorize_actor(
            salon=salon,
            app=app,
            current_user=current_user,
            guest_token=guest_token,
            required_reception_perm="can_cancel",
        )

        if "cancelled" not in ALLOWED_STATUS_TRANSITIONS.get(app.status, set()):
            raise DomainValidationError(
                f"نوبت در وضعیت «{app.status}» قابل لغو نیست.",
                code="INVALID_STATUS_TRANSITION",
            )

        now_utc = datetime.now(timezone.utc)
        cancel_hours = (app.policy_snapshot or {}).get("cancellation_hours", salon.default_cancellation_hours)
        deadline = app.start_at - timedelta(hours=cancel_hours)

        if now_utc > deadline:
            if actor_role == "manager" and is_policy_override:
                if not reason or not reason.strip():
                    raise DomainValidationError("برای لغو خارج از مهلت توسط مدیر، ثبت دلیل الزامی است.")
            else:
                raise DomainValidationError(
                    f"مهلت مجاز لغو ({cancel_hours} ساعت قبل از نوبت) به پایان رسیده است.",
                    code="CANCELLATION_DEADLINE_PASSED",
                )

        if actor_role in ("manager", "receptionist") and (not reason or not reason.strip()):
            raise DomainValidationError("ثبت دلیل لغو توسط کارکنان سالن الزامی است.")

        rearranged: list[dict[str, Any]] = []
        affected_staff_ids = [str(s.staff_id) for s in app.services.all()]
        vacated_start = app.start_at

        with transaction.atomic():
            Salon.objects.select_for_update().get(id=salon.id)
            old_status = app.status
            app.status = "cancelled"
            app.save(update_fields=["status", "updated_at"])
            AppointmentService.objects.filter(appointment=app).update(is_active_slot=False)
            AppointmentResourceAllocation.objects.filter(appointment_service__appointment=app).update(
                is_active_slot=False
            )

            AppointmentStatusHistory.objects.create(
                salon=salon,
                appointment=app,
                event_type="status_change",
                from_status=old_status,
                to_status="cancelled",
                reason=reason or "لغو توسط مشتری",
                is_policy_override=is_policy_override and actor_role == "manager",
                changed_by_user=actor_user,
            )

            OperationalNotification.objects.create(
                salon=salon,
                appointment=app,
                salon_customer=app.salon_customer,
                recipient_phone=app.salon_customer.phone_number,
                category="operational",
                event_type="cancelled",
                channel="sms",
                payload={"tracking_code": app.tracking_code, "reason": reason or "لغو نوبت"},
                status="queued",
            )

            if is_policy_override and actor_role == "manager":
                AuditLog.objects.create(
                    salon=salon,
                    actor_user=actor_user,
                    request_id=request_id,
                    action="policy_override_cancel",
                    entity_type="appointments",
                    entity_id=app.id,
                    old_values={"status": old_status},
                    new_values={"status": "cancelled", "reason": reason},
                )

            if auto_rearrange:
                rearranged = cls.rearrange_subsequent_appointments(
                    salon=salon,
                    staff_ids=affected_staff_ids,
                    vacated_start=vacated_start,
                    exclude_appointment_id=str(app.id),
                    changed_by_user=actor_user,
                )

        app = (
            Appointment.objects.select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .get(id=app.id)
        )
        resp = BookingService.format_appointment_response(salon, app)
        resp["rearranged_appointments"] = rearranged
        return resp

    @classmethod
    def reschedule_appointment(
        cls,
        salon: Salon,
        appointment_id: str,
        new_start_at: datetime,
        staff_id: str | None = None,
        reason: str | None = None,
        is_policy_override: bool = False,
        current_user: User | None = None,
        guest_token: str | None = None,
        auto_rearrange: bool = True,
    ) -> dict[str, Any]:
        app = (
            Appointment.objects.filter(salon=salon, id=appointment_id)
            .select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .first()
        )
        if not app:
            raise NotFoundError("نوبت مورد نظر یافت نشد.")

        actor_role, actor_user = cls._authorize_actor(
            salon=salon,
            app=app,
            current_user=current_user,
            guest_token=guest_token,
            required_reception_perm="can_cancel",
        )

        if app.status not in ("pending", "confirmed"):
            raise DomainValidationError("فقط نوبت‌های در انتظار یا تاییدشده قابل جابه‌جایی هستند.")

        now_utc = datetime.now(timezone.utc)
        resched_hours = (app.policy_snapshot or {}).get("reschedule_hours", salon.default_reschedule_hours)
        deadline = app.start_at - timedelta(hours=resched_hours)
        if now_utc > deadline and not (actor_role == "manager" and is_policy_override):
            raise DomainValidationError(
                f"مهلت مجاز جابه‌جایی ({resched_hours} ساعت قبل از نوبت) به پایان رسیده است.",
                code="RESCHEDULE_DEADLINE_PASSED",
            )

        requested_items = [
            {
                "service_id": str(s.service_id),
                "staff_id": str(staff_id or s.staff_id),
                "modifier_ids": [m["id"] for m in (s.selected_modifiers_snapshot or [])],
            }
            for s in sorted(app.services.all(), key=lambda x: x.sequence_order)
        ]

        old_staff_ids = [str(s.staff_id) for s in app.services.all()]
        rearranged: list[dict[str, Any]] = []

        with transaction.atomic():
            Salon.objects.select_for_update().get(id=salon.id)
            plan = AvailabilityService.validate_and_build_allocation_plan(
                salon=salon,
                start_at=new_start_at,
                requested_items=requested_items,
                exclude_appointment_id=str(app.id),
            )

            old_start = app.start_at
            AppointmentService.objects.filter(salon=salon, appointment=app).delete()
            app.start_at = plan.start_at
            app.end_at = plan.end_at
            app.save(update_fields=["start_at", "end_at", "updated_at"])

            aps_map: dict[str, AppointmentService] = {}
            for step in plan.service_steps:
                aps = AppointmentService.objects.create(
                    id=step.id,
                    salon=salon,
                    appointment=app,
                    service_id=step.service_id,
                    staff_id=step.staff_id,
                    sequence_order=step.sequence_order,
                    service_title_snapshot=step.service_title_snapshot,
                    selected_modifiers_snapshot=step.selected_modifiers_snapshot,
                    planned_duration_minutes=step.planned_duration_minutes,
                    buffer_before_minutes=step.buffer_before_minutes,
                    buffer_after_minutes=step.buffer_after_minutes,
                    booked_price=step.booked_price,
                    start_at=step.start_at,
                    end_at=step.end_at,
                    block_start=step.block_start,
                    block_end=step.block_end,
                    is_active_slot=True,
                )
                aps_map[step.id] = aps

            for alloc in plan.resource_allocations:
                AppointmentResourceAllocation.objects.create(
                    salon=salon,
                    appointment_service=aps_map[alloc.appointment_service_id],
                    resource_id=alloc.resource_id,
                    resource_unit_no=alloc.resource_unit_no,
                    block_start=alloc.block_start,
                    block_end=alloc.block_end,
                    is_active_slot=True,
                )

            AppointmentStatusHistory.objects.create(
                salon=salon,
                appointment=app,
                event_type="reschedule",
                from_status=app.status,
                to_status=app.status,
                old_start_at=old_start,
                new_start_at=plan.start_at,
                reason=reason or "جابه‌جایی زمان نوبت",
                is_policy_override=is_policy_override and actor_role == "manager",
                changed_by_user=actor_user,
            )

            OperationalNotification.objects.create(
                salon=salon,
                appointment=app,
                salon_customer=app.salon_customer,
                recipient_phone=app.salon_customer.phone_number,
                category="operational",
                event_type="rescheduled",
                channel="sms",
                payload={"tracking_code": app.tracking_code, "new_start_at": plan.start_at.isoformat()},
                status="queued",
            )

            if auto_rearrange:
                rearranged = cls.rearrange_subsequent_appointments(
                    salon=salon,
                    staff_ids=old_staff_ids,
                    vacated_start=old_start,
                    exclude_appointment_id=str(app.id),
                    changed_by_user=actor_user,
                )

        app = (
            Appointment.objects.select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .get(id=app.id)
        )
        resp = BookingService.format_appointment_response(salon, app)
        resp["rearranged_appointments"] = rearranged
        return resp

    @classmethod
    def rearrange_subsequent_appointments(
        cls,
        salon: Salon,
        staff_ids: list[str],
        vacated_start: datetime,
        exclude_appointment_id: str | None = None,
        changed_by_user: User | None = None,
    ) -> list[dict[str, Any]]:
        """فشرده‌سازی و چیدمان مجدد خودکار نوبت‌های بعدی همان روز برای آرایشگران متأثر پس از لغو یا جابه‌جایی."""
        if not staff_ids:
            return []
        tz = ZoneInfo(salon.timezone)
        local_date = vacated_start.astimezone(tz).date()
        _, day_end_utc = local_day_bounds_utc(local_date, salon.timezone)
        now_utc = datetime.now(timezone.utc)

        subsequent = list(
            Appointment.objects.filter(
                salon=salon,
                status__in=("pending", "confirmed"),
                start_at__gt=vacated_start,
                start_at__lt=day_end_utc,
                services__staff_id__in=staff_ids,
            )
            .exclude(id=exclude_appointment_id)
            .distinct()
            .prefetch_related("services", "salon_customer")
            .order_by("start_at")
        )

        moved: list[dict[str, Any]] = []
        step_delta = timedelta(minutes=AvailabilityService.SLOT_STEP_MINUTES)

        for sub in subsequent:
            if sub.start_at <= now_utc:
                continue
            steps = sorted(sub.services.all(), key=lambda x: x.sequence_order)
            if not steps:
                continue
            requested_items = [
                {
                    "service_id": str(s.service_id),
                    "staff_id": str(s.staff_id),
                    "modifier_ids": [m["id"] for m in (s.selected_modifiers_snapshot or [])],
                }
                for s in steps
            ]
            candidate = max(vacated_start, now_utc + timedelta(minutes=15))
            # رند کردن رو به بالا به مضرب ۱۵ دقیقه
            minute_mod = candidate.minute % 15
            if minute_mod or candidate.second or candidate.microsecond:
                candidate = candidate.replace(second=0, microsecond=0) + timedelta(minutes=(15 - minute_mod) % 15)

            chosen_plan = None
            while candidate < sub.start_at:
                try:
                    chosen_plan = AvailabilityService.validate_and_build_allocation_plan(
                        salon=salon,
                        start_at=candidate,
                        requested_items=requested_items,
                        exclude_appointment_id=str(sub.id),
                    )
                    break
                except ConflictError:
                    candidate += step_delta

            if chosen_plan is None or chosen_plan.start_at >= sub.start_at:
                continue

            old_start = sub.start_at
            AppointmentService.objects.filter(salon=salon, appointment=sub).delete()
            sub.start_at = chosen_plan.start_at
            sub.end_at = chosen_plan.end_at
            sub.save(update_fields=["start_at", "end_at", "updated_at"])

            aps_map: dict[str, AppointmentService] = {}
            for stp in chosen_plan.service_steps:
                aps = AppointmentService.objects.create(
                    id=stp.id,
                    salon=salon,
                    appointment=sub,
                    service_id=stp.service_id,
                    staff_id=stp.staff_id,
                    sequence_order=stp.sequence_order,
                    service_title_snapshot=stp.service_title_snapshot,
                    selected_modifiers_snapshot=stp.selected_modifiers_snapshot,
                    planned_duration_minutes=stp.planned_duration_minutes,
                    buffer_before_minutes=stp.buffer_before_minutes,
                    buffer_after_minutes=stp.buffer_after_minutes,
                    booked_price=stp.booked_price,
                    start_at=stp.start_at,
                    end_at=stp.end_at,
                    block_start=stp.block_start,
                    block_end=stp.block_end,
                    is_active_slot=True,
                )
                aps_map[stp.id] = aps

            for alloc in chosen_plan.resource_allocations:
                AppointmentResourceAllocation.objects.create(
                    salon=salon,
                    appointment_service=aps_map[alloc.appointment_service_id],
                    resource_id=alloc.resource_id,
                    resource_unit_no=alloc.resource_unit_no,
                    block_start=alloc.block_start,
                    block_end=alloc.block_end,
                    is_active_slot=True,
                )

            AppointmentStatusHistory.objects.create(
                salon=salon,
                appointment=sub,
                event_type="reschedule",
                from_status=sub.status,
                to_status=sub.status,
                old_start_at=old_start,
                new_start_at=chosen_plan.start_at,
                reason="چیدمان مجدد خودکار پس از تغییر/لغو نوبت قبلی",
                is_policy_override=False,
                changed_by_user=changed_by_user,
            )
            OperationalNotification.objects.create(
                salon=salon,
                appointment=sub,
                salon_customer=sub.salon_customer,
                recipient_phone=sub.salon_customer.phone_number,
                category="operational",
                event_type="rescheduled",
                channel="sms",
                payload={
                    "tracking_code": sub.tracking_code,
                    "old_start_at": old_start.isoformat(),
                    "new_start_at": chosen_plan.start_at.isoformat(),
                    "auto_rearranged": True,
                },
                status="queued",
            )
            moved.append({
                "id": str(sub.id),
                "tracking_code": sub.tracking_code,
                "old_start_at": old_start.isoformat(),
                "new_start_at": chosen_plan.start_at.isoformat(),
            })

        return moved

    @classmethod
    def transition_status(
        cls,
        salon: Salon,
        appointment_id: str,
        to_status: str,
        staff_user: User,
        reason: str | None = None,
        actual_start_at: datetime | None = None,
        actual_end_at: datetime | None = None,
        actual_duration_minutes: int | None = None,
        technical_note: str | None = None,
        final_price: int | None = None,
        final_service_amount: int | None = None,
        appointment_service_id: str | None = None,
    ) -> dict[str, Any]:
        membership = require_staff_role(salon, staff_user, ("manager", "stylist", "receptionist"))
        app = (
            Appointment.objects.filter(salon=salon, id=appointment_id)
            .select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .first()
        )
        if not app:
            raise NotFoundError("نوبت مورد نظر یافت نشد.")

        if membership.role == "stylist":
            assigned_ids = {s.staff_id for s in app.services.all()}
            if membership.id not in assigned_ids:
                raise ForbiddenError("آرایشگر فقط می‌تواند وضعیت نوبت‌های متعلق به خود را تغییر دهد.")

        if to_status not in ALLOWED_STATUS_TRANSITIONS.get(app.status, set()):
            raise DomainValidationError(
                f"گذار وضعیت از «{app.status}» به «{to_status}» مجاز نیست.",
                code="INVALID_STATUS_TRANSITION",
            )

        now_utc = datetime.now(timezone.utc)
        with transaction.atomic():
            old_status = app.status
            app.status = to_status
            if final_service_amount is not None:
                app.final_service_amount = final_service_amount
            elif to_status == "completed" and app.final_service_amount is None:
                app.final_service_amount = max(0, app.booked_total_amount - app.discount_amount)
            app.save(update_fields=["status", "final_service_amount", "updated_at"])

            active_slot = to_status in ("pending", "confirmed", "in_progress")
            AppointmentService.objects.filter(appointment=app).update(is_active_slot=active_slot)
            AppointmentResourceAllocation.objects.filter(appointment_service__appointment=app).update(
                is_active_slot=active_slot
            )

            services_list = sorted(app.services.all(), key=lambda x: x.sequence_order)
            target_svc = None
            if appointment_service_id:
                target_svc = next((s for s in services_list if str(s.id) == str(appointment_service_id)), None)
                if not target_svc:
                    raise NotFoundError("خدمت مشخص‌شده در این نوبت یافت نشد.")
            elif services_list:
                target_svc = (
                    next((s for s in services_list if s.staff_id == membership.id), services_list[0])
                    if membership.role == "stylist"
                    else services_list[0]
                )

            if target_svc is not None:
                svc_updates: list[str] = []
                if to_status == "in_progress" and not target_svc.actual_start_at:
                    target_svc.actual_start_at = actual_start_at or now_utc
                    svc_updates.append("actual_start_at")
                if to_status == "completed":
                    if actual_start_at is not None:
                        target_svc.actual_start_at = actual_start_at
                        svc_updates.append("actual_start_at")
                    end_val = actual_end_at or now_utc
                    if not target_svc.actual_start_at:
                        dur_mins = (
                            actual_duration_minutes
                            if actual_duration_minutes and actual_duration_minutes > 0
                            else target_svc.planned_duration_minutes
                        )
                        target_svc.actual_start_at = end_val - timedelta(minutes=dur_mins)
                        svc_updates.append("actual_start_at")
                    elif actual_duration_minutes and actual_duration_minutes > 0 and actual_end_at is None:
                        end_val = target_svc.actual_start_at + timedelta(minutes=actual_duration_minutes)
                    if end_val < target_svc.actual_start_at:
                        raise DomainValidationError("زمان پایان واقعی نمی‌تواند پیش از شروع واقعی باشد.")
                    target_svc.actual_end_at = end_val
                    svc_updates.append("actual_end_at")

                if technical_note is not None:
                    target_svc.technical_note = technical_note.strip() or None
                    svc_updates.append("technical_note")
                if final_price is not None:
                    target_svc.final_price = final_price
                    svc_updates.append("final_price")
                if svc_updates:
                    target_svc.save(update_fields=list(dict.fromkeys(svc_updates)))

            AppointmentStatusHistory.objects.create(
                salon=salon,
                appointment=app,
                event_type="status_change",
                from_status=old_status,
                to_status=to_status,
                reason=reason or f"تغییر وضعیت به {to_status}",
                is_policy_override=False,
                changed_by_user=staff_user,
            )

        app = (
            Appointment.objects.select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .get(id=app.id)
        )
        return BookingService.format_appointment_response(salon, app)

    @staticmethod
    def _authorize_actor(
        salon: Salon,
        app: Appointment,
        current_user: User | None,
        guest_token: str | None,
        required_reception_perm: str,
    ) -> tuple[str, User | None]:
        if guest_token:
            now = datetime.now(timezone.utc)
            tok = GuestAccessToken.objects.filter(
                salon=salon,
                token_hash=hash_secret(guest_token),
                revoked_at__isnull=True,
                expires_at__gt=now,
            ).first()
            if not tok:
                raise UnauthorizedError("لینک یا کد دسترسی مهمان نامعتبر یا منقضی است.")
            if tok.appointment_id != app.id:
                raise ForbiddenError("توکن مهمان متعلق به این نوبت نیست.")
            return "customer", None

        if not current_user or not current_user.is_authenticated:
            raise ForbiddenError("برای انجام این عملیات باید وارد حساب کاربری شوید یا توکن مهمان ارائه دهید.")

        staff = SalonStaff.objects.filter(salon=salon, user=current_user, is_active=True).first()
        if staff:
            if staff.role == "manager":
                return "manager", current_user
            if staff.role == "receptionist":
                if not (staff.permissions or {}).get(required_reception_perm, False):
                    raise ForbiddenError("پذیرش مجوز انجام این عملیات را ندارد.")
                return "receptionist", current_user

        cust = SalonCustomer.objects.filter(salon=salon, user=current_user).first()
        if cust and cust.id == app.salon_customer_id:
            return "customer", current_user

        raise ForbiddenError("شما مجوز دسترسی به این نوبت را ندارید.")

