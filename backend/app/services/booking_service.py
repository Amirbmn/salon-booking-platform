"""موتور رزرو اتمیک، کنترل idempotency، تخفیف و کد رهگیری (FR-026..FR-037, BR-02, BR-05, NFR-03)."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.core.security import normalize_iran_phone
from app.repositories.interfaces import SalonBookingRepositoryProtocol
from app.services.auth_service import AuthService
from app.services.availability_service import AllocationPlan, AvailabilityService
from app.utils.jalali import to_jalali_display


class BookingService:
    def __init__(
        self,
        repo: SalonBookingRepositoryProtocol,
        availability_service: AvailabilityService,
        auth_service: AuthService,
    ) -> None:
        self.repo = repo
        self.availability = availability_service
        self.auth = auth_service

    def create_online_booking(
        self,
        salon_slug: str,
        payload: dict[str, Any],
        current_user: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        salon = self.repo.get_salon_by_slug(salon_slug)
        if not salon:
            raise NotFoundError("سالن مورد نظر یافت نشد.")

        if not payload.get("accepted_policy"):
            raise ValidationError("تایید قوانین لغو و جابه‌جایی سالن پیش از ثبت نوبت الزامی است.")

        idem_key = payload.get("idempotency_key")
        if idem_key:
            existing = self.repo.get_appointment_by_idempotency(salon["id"], idem_key)
            if existing:
                return self._format_appointment_response(salon, self.repo.get_appointment_detail(salon["id"], existing["id"]) or existing)

        if current_user:
            customer_name = current_user["full_name"]
            customer_phone = current_user["phone_number"]
            user_id = current_user["id"]
        else:
            raw_phone = payload.get("customer_phone")
            raw_name = payload.get("customer_full_name")
            if not raw_phone or not raw_name:
                raise ValidationError("برای رزرو مهمان، نام کامل و شماره موبایل الزامی است.")
            customer_phone = normalize_iran_phone(raw_phone)
            customer_name = raw_name.strip()
            user_id = None

        customer = self.repo.upsert_salon_customer(
            salon_id=salon["id"],
            full_name=customer_name,
            phone_number=customer_phone,
            user_id=user_id,
        )

        return self._execute_booking(
            salon=salon,
            customer=customer,
            start_at=payload["start_at"],
            requested_items=payload["services"],
            booking_channel="online",
            discount_code=payload.get("discount_code"),
            customer_note=payload.get("customer_note"),
            idempotency_key=idem_key,
            created_by_user_id=user_id,
            confirm_immediately=False,
            issue_guest_token=(current_user is None),
        )

    def create_walk_in_booking(
        self,
        salon_slug: str,
        payload: dict[str, Any],
        staff_user_id: str,
    ) -> dict[str, Any]:
        """ثبت نوبت حضوری یا تلفنی توسط مدیر/پذیرش روی تقویم مشترک (FR-030, UC-02)."""
        salon = self.repo.get_salon_by_slug(salon_slug)
        if not salon:
            raise NotFoundError("سالن مورد نظر یافت نشد.")

        self.auth.require_staff_role(
            salon_id=salon["id"],
            user_id=staff_user_id,
            allowed_roles=("manager", "receptionist"),
            required_permission="can_book",
        )

        idem_key = payload.get("idempotency_key")
        if idem_key:
            existing = self.repo.get_appointment_by_idempotency(salon["id"], idem_key)
            if existing:
                return self._format_appointment_response(salon, self.repo.get_appointment_detail(salon["id"], existing["id"]) or existing)

        customer_phone = normalize_iran_phone(payload["customer_phone"])
        customer = self.repo.upsert_salon_customer(
            salon_id=salon["id"],
            full_name=payload["customer_full_name"].strip(),
            phone_number=customer_phone,
            user_id=None,
        )

        return self._execute_booking(
            salon=salon,
            customer=customer,
            start_at=payload["start_at"],
            requested_items=payload["services"],
            booking_channel=payload.get("booking_channel", "walk_in"),
            discount_code=payload.get("discount_code"),
            customer_note=payload.get("customer_note"),
            idempotency_key=idem_key,
            created_by_user_id=staff_user_id,
            confirm_immediately=payload.get("confirm_immediately", True),
            issue_guest_token=True,
        )

    def list_my_appointments(self, salon_slug: str, user_id: str) -> list[dict[str, Any]]:
        salon = self.repo.get_salon_by_slug(salon_slug)
        if not salon:
            raise NotFoundError("سالن مورد نظر یافت نشد.")
        customer = self.auth.repo.get_salon_customer_by_user(salon["id"], user_id)
        if not customer:
            return []
        apps = self.repo.list_customer_appointments(salon["id"], customer["id"])
        return [self._format_appointment_response(salon, a) for a in apps]

    def track_guest_appointment(self, salon_slug: str, tracking_code: str, guest_token: str) -> dict[str, Any]:
        salon = self.repo.get_salon_by_slug(salon_slug)
        if not salon:
            raise NotFoundError("سالن مورد نظر یافت نشد.")
        tok = self.auth.verify_guest_token(salon["id"], guest_token)
        app = self.repo.get_appointment_by_tracking_code(salon["id"], tracking_code.strip().upper())
        if not app or app["id"] != tok["appointment_id"]:
            raise NotFoundError("نوبتی با این کد رهگیری یافت نشد.")
        return self._format_appointment_response(salon, app)

    def _execute_booking(
        self,
        salon: dict[str, Any],
        customer: dict[str, Any],
        start_at: datetime,
        requested_items: list[dict[str, Any]],
        booking_channel: str,
        discount_code: str | None,
        customer_note: str | None,
        idempotency_key: str | None,
        created_by_user_id: str | None,
        confirm_immediately: bool,
        issue_guest_token: bool,
    ) -> dict[str, Any]:
        # پاک‌سازی نگهداری‌های منقضی‌شده پیش از بررسی ظرفیت (FR-036)
        now_utc = datetime.now(timezone.utc)
        self.repo.expire_pending_holds(now_utc)

        plan: AllocationPlan = self.availability.validate_and_build_allocation_plan(
            salon=salon,
            start_at=start_at,
            requested_items=requested_items,
        )

        discount_id = None
        discount_amount = 0
        if discount_code:
            discount_id, discount_amount = self._apply_discount(
                salon_id=salon["id"],
                code=discount_code,
                total_amount=plan.total_booked_amount,
                service_ids=[s.service_id for s in plan.service_steps],
                customer_id=customer["id"],
                now=now_utc,
            )

        requires_deposit = plan.required_deposit_amount > 0 and not confirm_immediately
        initial_status = "pending" if requires_deposit else "confirmed"
        hold_expires_at = (
            now_utc + timedelta(minutes=salon["hold_timeout_minutes"])
            if requires_deposit
            else None
        )

        # بیشترین مهلت لغو در بین خدمات انتخابی یا پیش‌فرض سالن برای snapshot (BR-07)
        cancel_hours = salon["default_cancellation_hours"]
        reschedule_hours = salon["default_reschedule_hours"]
        policy_snapshot = {
            "policy_version": salon["policy_version"],
            "cancellation_hours": cancel_hours,
            "reschedule_hours": reschedule_hours,
            "policy_text": salon.get("cancellation_policy_text"),
        }

        app_id = str(uuid.uuid4())
        tracking_code = f"RS-{secrets.randbelow(900000) + 100000}"

        app_data = {
            "id": app_id,
            "salon_customer_id": customer["id"],
            "tracking_code": tracking_code,
            "booking_channel": booking_channel,
            "status": initial_status,
            "payment_status": "pending" if requires_deposit else "unpaid",
            "start_at": plan.start_at,
            "end_at": plan.end_at,
            "hold_expires_at": hold_expires_at,
            "booked_total_amount": plan.total_booked_amount,
            "discount_id": discount_id,
            "discount_amount": discount_amount,
            "required_deposit_amount": plan.required_deposit_amount,
            "policy_snapshot": policy_snapshot,
            "customer_note": customer_note,
            "idempotency_key": idempotency_key,
            "created_by_user_id": created_by_user_id,
        }

        service_items = [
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

        resource_allocations = [
            {
                "appointment_service_id": a.appointment_service_id,
                "resource_id": a.resource_id,
                "resource_unit_no": a.resource_unit_no,
                "block_start": a.block_start,
                "block_end": a.block_end,
            }
            for a in plan.resource_allocations
        ]

        history_entry = {
            "event_type": "status_change",
            "from_status": None,
            "to_status": initial_status,
            "new_start_at": plan.start_at,
            "reason": "ثبت نوبت جدید",
            "is_policy_override": False,
            "changed_by_user_id": created_by_user_id,
        }

        notification_entry = {
            "recipient_phone": customer["phone_number"],
            "event_type": "booking_confirmed" if initial_status == "confirmed" else "booking_pending",
            "payload": {"tracking_code": tracking_code},
        }

        created = self.repo.create_appointment_atomic(
            salon_id=salon["id"],
            appointment_data=app_data,
            service_items=service_items,
            resource_allocations=resource_allocations,
            history_entry=history_entry,
            notification_entry=notification_entry,
        )

        guest_tok = None
        if issue_guest_token:
            guest_tok = self.auth.issue_guest_token(
                salon_id=salon["id"],
                appointment_id=created["id"],
                expires_at=plan.end_at + timedelta(days=7),
            )

        detail = self.repo.get_appointment_detail(salon["id"], created["id"]) or created
        resp = self._format_appointment_response(salon, detail)
        if guest_tok:
            resp["guest_token"] = guest_tok
        return resp

    def _apply_discount(
        self,
        salon_id: str,
        code: str,
        total_amount: int,
        service_ids: list[str],
        customer_id: str,
        now: datetime,
    ) -> tuple[str, int]:
        disc = self.repo.get_discount_by_code(salon_id, code)
        if not disc:
            raise ValidationError("کد تخفیف معتبر نیست.")
        if now < disc["starts_at"] or now > disc["ends_at"]:
            raise ValidationError("مهلت استفاده از کد تخفیف به پایان رسیده است.")
        if disc.get("usage_limit") is not None and disc["used_count"] >= disc["usage_limit"]:
            raise ValidationError("سقف استفاده از این کد تخفیف تکمیل شده است.")
        if total_amount < disc["min_order_amount"]:
            raise ValidationError("مبلغ سفارش برای استفاده از این کد تخفیف کافی نیست.")
        if disc.get("applicable_service_id") and disc["applicable_service_id"] not in service_ids:
            raise ValidationError("این کد تخفیف شامل خدمات انتخاب‌شده نمی‌شود.")
        if disc.get("applicable_customer_id") and disc["applicable_customer_id"] != customer_id:
            raise ValidationError("این کد تخفیف متعلق به حساب شما نیست.")

        if disc["discount_type"] == "fixed":
            amount = min(disc["discount_value"], total_amount)
        else:
            amount = (total_amount * disc["discount_value"]) // 100
            if disc.get("max_discount_amount") is not None:
                amount = min(amount, disc["max_discount_amount"])
        return disc["id"], amount

    @staticmethod
    def _format_appointment_response(salon: dict[str, Any], app: dict[str, Any]) -> dict[str, Any]:
        tz_name = salon["timezone"]
        return {
            "id": app["id"],
            "salon_id": app["salon_id"],
            "tracking_code": app["tracking_code"],
            "booking_channel": app["booking_channel"],
            "status": app["status"],
            "payment_status": app["payment_status"],
            "start_at": app["start_at"].isoformat(),
            "end_at": app["end_at"].isoformat(),
            "jalali_start": to_jalali_display(app["start_at"], tz_name),
            "jalali_end": to_jalali_display(app["end_at"], tz_name),
            "booked_total_amount": app["booked_total_amount"],
            "discount_amount": app.get("discount_amount", 0),
            "required_deposit_amount": app.get("required_deposit_amount", 0),
            "policy_snapshot": app["policy_snapshot"],
            "services": [
                {
                    "id": s["id"],
                    "service_id": s["service_id"],
                    "staff_id": s["staff_id"],
                    "sequence_order": s["sequence_order"],
                    "title": s["service_title_snapshot"],
                    "planned_duration_minutes": s["planned_duration_minutes"],
                    "booked_price": s["booked_price"],
                    "start_at": s["start_at"].isoformat(),
                    "end_at": s["end_at"].isoformat(),
                }
                for s in app.get("services", [])
            ],
        }

