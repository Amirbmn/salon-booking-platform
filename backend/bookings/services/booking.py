"""موتور رزرو اتمیک، idempotency، تخفیف، بیعانه و انقضای hold (FR-026..FR-037, NFR-03)."""

from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import F

from accounts.models import User
from accounts.permissions import require_staff_role
from bookings.models import (
    Appointment,
    AppointmentResourceAllocation,
    AppointmentService,
    AppointmentStatusHistory,
    GuestAccessToken,
)
from bookings.services.availability import AllocationPlan, AvailabilityService
from bookings.services.calendar import build_google_calendar_url
from common.exceptions import ConflictError, DomainValidationError, NotFoundError, UnauthorizedError
from common.jalali import to_jalali_display
from common.validators import generate_opaque_token, hash_secret, normalize_iran_phone
from salons.models import Discount, OperationalNotification, Salon, SalonCustomer


class BookingService:
    @classmethod
    def create_online_booking(
        cls,
        salon: Salon,
        payload: dict[str, Any],
        current_user: User | None = None,
    ) -> dict[str, Any]:
        if not payload.get("accepted_policy"):
            raise DomainValidationError("تایید قوانین لغو و جابه‌جایی سالن پیش از ثبت نوبت الزامی است.")

        idem_key = payload.get("idempotency_key")
        if idem_key:
            existing = Appointment.objects.filter(salon=salon, idempotency_key=idem_key).prefetch_related("services").first()
            if existing:
                return cls.format_appointment_response(salon, existing)

        if current_user and current_user.is_authenticated:
            customer_name = current_user.full_name
            customer_phone = current_user.phone_number
            user_obj: User | None = current_user
        else:
            raw_phone = payload.get("customer_phone")
            raw_name = payload.get("customer_full_name")
            if not raw_phone or not raw_name:
                raise DomainValidationError("برای رزرو مهمان، نام کامل و شماره موبایل الزامی است.")
            customer_phone = normalize_iran_phone(raw_phone)
            customer_name = raw_name.strip()
            user_obj = None

        customer = cls._upsert_customer(salon, customer_name, customer_phone, user_obj)
        return cls._execute_booking(
            salon=salon,
            customer=customer,
            start_at=payload["start_at"],
            requested_items=payload["services"],
            booking_channel="online",
            discount_code=payload.get("discount_code"),
            customer_note=payload.get("customer_note"),
            idempotency_key=idem_key,
            created_by_user=user_obj,
            confirm_immediately=False,
            issue_guest_token=(user_obj is None),
        )

    @classmethod
    def create_walk_in_booking(
        cls,
        salon: Salon,
        payload: dict[str, Any],
        staff_user: User,
    ) -> dict[str, Any]:
        require_staff_role(
            salon=salon,
            user=staff_user,
            allowed_roles=("manager", "receptionist"),
            required_permission="can_book",
        )

        idem_key = payload.get("idempotency_key")
        if idem_key:
            existing = Appointment.objects.filter(salon=salon, idempotency_key=idem_key).prefetch_related("services").first()
            if existing:
                return cls.format_appointment_response(salon, existing)

        customer_phone = normalize_iran_phone(payload["customer_phone"])
        customer = cls._upsert_customer(salon, payload["customer_full_name"].strip(), customer_phone, None)
        return cls._execute_booking(
            salon=salon,
            customer=customer,
            start_at=payload["start_at"],
            requested_items=payload["services"],
            booking_channel=payload.get("booking_channel", "walk_in"),
            discount_code=payload.get("discount_code"),
            customer_note=payload.get("customer_note"),
            idempotency_key=idem_key,
            created_by_user=staff_user,
            confirm_immediately=payload.get("confirm_immediately", True),
            issue_guest_token=True,
        )

    @classmethod
    def list_my_appointments(cls, salon: Salon, user: User) -> list[dict[str, Any]]:
        cust = SalonCustomer.objects.filter(salon=salon, user=user).first()
        if not cust:
            cust = SalonCustomer.objects.filter(salon=salon, phone_number=user.phone_number).first()
        if not cust:
            return []
        apps = (
            Appointment.objects.filter(salon=salon, salon_customer=cust)
            .select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .order_by("-start_at")
        )
        return [cls.format_appointment_response(salon, a) for a in apps]

    @classmethod
    def track_guest_appointment(cls, salon: Salon, tracking_code: str, guest_token: str) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        tok = GuestAccessToken.objects.filter(
            salon=salon,
            token_hash=hash_secret(guest_token),
            revoked_at__isnull=True,
            expires_at__gt=now,
        ).first()
        if not tok:
            raise UnauthorizedError("لینک یا کد دسترسی مهمان نامعتبر یا منقضی است.")
        app = (
            Appointment.objects.filter(salon=salon, tracking_code=tracking_code.strip().upper())
            .select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .first()
        )
        if not app or app.id != tok.appointment_id:
            raise NotFoundError("نوبتی با این کد رهگیری یافت نشد.")
        return cls.format_appointment_response(salon, app)

    @classmethod
    def expire_pending_holds(cls, now: datetime) -> int:
        expired = list(
            Appointment.objects.filter(
                status="pending",
                hold_expires_at__isnull=False,
                hold_expires_at__lte=now,
            )
        )
        for app in expired:
            app.status = "cancelled"
            app.save(update_fields=["status", "updated_at"])
            AppointmentService.objects.filter(appointment=app).update(is_active_slot=False)
            AppointmentResourceAllocation.objects.filter(appointment_service__appointment=app).update(
                is_active_slot=False
            )
        return len(expired)

    @staticmethod
    def _upsert_customer(salon: Salon, full_name: str, phone_number: str, user_obj: User | None) -> SalonCustomer:
        cust = SalonCustomer.objects.filter(salon=salon, phone_number=phone_number).first()
        if cust:
            changed = False
            if user_obj and not cust.user_id:
                cust.user = user_obj
                changed = True
            # تنها در صورت احراز هویت صاحب حساب، نام مشتری به‌روزرسانی می‌شود (جلوگیری از بازنویسی توسط مهمان)
            if user_obj and cust.user_id == user_obj.id and full_name and cust.full_name != full_name:
                cust.full_name = full_name
                changed = True
            if changed:
                cust.save()
            return cust
        return SalonCustomer.objects.create(
            salon=salon,
            user=user_obj,
            full_name=full_name,
            phone_number=phone_number,
            marketing_opt_in=bool(getattr(user_obj, "marketing_opt_in", False)) if user_obj else False,
        )

    @classmethod
    def _execute_booking(
        cls,
        salon: Salon,
        customer: SalonCustomer,
        start_at: datetime,
        requested_items: list[dict[str, Any]],
        booking_channel: str,
        discount_code: str | None,
        customer_note: str | None,
        idempotency_key: str | None,
        created_by_user: User | None,
        confirm_immediately: bool,
        issue_guest_token: bool,
    ) -> dict[str, Any]:
        now_utc = datetime.now(timezone.utc)
        try:
            with transaction.atomic():
                # قفل سطح سالن برای جلوگیری قطعی از تداخل هم‌زمان (BR-02, NFR-03)
                Salon.objects.select_for_update().get(id=salon.id)
                cls.expire_pending_holds(now_utc)

                plan: AllocationPlan = AvailabilityService.validate_and_build_allocation_plan(
                    salon=salon,
                    start_at=start_at,
                    requested_items=requested_items,
                )

                discount_obj = None
                discount_amount = 0
                if discount_code:
                    discount_obj, discount_amount = cls._apply_discount(
                        salon=salon,
                        code=discount_code,
                        total_amount=plan.total_booked_amount,
                        service_ids=[s.service_id for s in plan.service_steps],
                        customer=customer,
                        now=now_utc,
                    )

                requires_deposit = plan.required_deposit_amount > 0 and not confirm_immediately
                initial_status = "pending" if requires_deposit else "confirmed"
                hold_expires_at = (
                    now_utc + timedelta(minutes=salon.hold_timeout_minutes) if requires_deposit else None
                )

                policy_snapshot = {
                    "policy_version": salon.policy_version,
                    "cancellation_hours": salon.default_cancellation_hours,
                    "reschedule_hours": salon.default_reschedule_hours,
                    "policy_text": salon.cancellation_policy_text,
                }
                tracking_code = cls._generate_unique_tracking_code(salon)

                app = Appointment.objects.create(
                    salon=salon,
                    salon_customer=customer,
                    tracking_code=tracking_code,
                    booking_channel=booking_channel,
                    status=initial_status,
                    payment_status="pending" if requires_deposit else "unpaid",
                    start_at=plan.start_at,
                    end_at=plan.end_at,
                    hold_expires_at=hold_expires_at,
                    booked_total_amount=plan.total_booked_amount,
                    discount=discount_obj,
                    discount_amount=discount_amount,
                    required_deposit_amount=plan.required_deposit_amount,
                    policy_snapshot=policy_snapshot,
                    customer_note=customer_note,
                    idempotency_key=idempotency_key,
                    created_by_user=created_by_user,
                )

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
                    event_type="status_change",
                    from_status=None,
                    to_status=initial_status,
                    new_start_at=plan.start_at,
                    reason="ثبت نوبت جدید",
                    is_policy_override=False,
                    changed_by_user=created_by_user,
                )

                OperationalNotification.objects.create(
                    salon=salon,
                    appointment=app,
                    salon_customer=customer,
                    recipient_phone=customer.phone_number,
                    category="operational",
                    event_type="booking_confirmed" if initial_status == "confirmed" else "booking_pending",
                    channel="sms",
                    payload={"tracking_code": tracking_code},
                    status="queued",
                )

                if discount_obj:
                    Discount.objects.filter(id=discount_obj.id).update(used_count=F("used_count") + 1)

                guest_tok = None
                if issue_guest_token:
                    raw_tok = generate_opaque_token(24)
                    GuestAccessToken.objects.create(
                        salon=salon,
                        appointment=app,
                        token_hash=hash_secret(raw_tok),
                        expires_at=plan.end_at + timedelta(days=7),
                    )
                    guest_tok = raw_tok

        except IntegrityError as exc:
            raise ConflictError("درخواست رزرو تکراری یا تداخل زمانی رخ داده است.", code="SLOT_CONFLICT") from exc

        app = (
            Appointment.objects.select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .get(id=app.id)
        )
        resp = cls.format_appointment_response(salon, app)
        if guest_tok:
            resp["guest_token"] = guest_tok
        return resp

    @staticmethod
    def _generate_unique_tracking_code(salon: Salon) -> str:
        for _ in range(30):
            candidate = f"RS-{secrets.randbelow(900000) + 100000}"
            if not Appointment.objects.filter(salon=salon, tracking_code=candidate).exists():
                return candidate
        return f"RS-{uuid.uuid4().hex[:6].upper()}"

    @staticmethod
    def _apply_discount(
        salon: Salon,
        code: str,
        total_amount: int,
        service_ids: list[str],
        customer: SalonCustomer,
        now: datetime,
    ) -> tuple[Discount, int]:
        disc = Discount.objects.filter(salon=salon, code__iexact=code.strip(), is_active=True).first()
        if not disc:
            raise DomainValidationError("کد تخفیف معتبر نیست.")
        if now < disc.starts_at or now > disc.ends_at:
            raise DomainValidationError("مهلت استفاده از کد تخفیف به پایان رسیده است.")
        if disc.usage_limit is not None and disc.used_count >= disc.usage_limit:
            raise DomainValidationError("سقف استفاده از این کد تخفیف تکمیل شده است.")
        if total_amount < disc.min_order_amount:
            raise DomainValidationError("مبلغ سفارش برای استفاده از این کد تخفیف کافی نیست.")
        if disc.applicable_service_id and str(disc.applicable_service_id) not in service_ids:
            raise DomainValidationError("این کد تخفیف شامل خدمات انتخاب‌شده نمی‌شود.")
        if disc.applicable_customer_id and disc.applicable_customer_id != customer.id:
            raise DomainValidationError("این کد تخفیف متعلق به حساب شما نیست.")

        if disc.discount_type == "fixed":
            amount = min(disc.discount_value, total_amount)
        else:
            amount = (total_amount * disc.discount_value) // 100
            if disc.max_discount_amount is not None:
                amount = min(amount, disc.max_discount_amount)
        return disc, amount

    @staticmethod
    def format_appointment_response(salon: Salon, app: Appointment) -> dict[str, Any]:
        tz_name = salon.timezone
        services = sorted(app.services.all(), key=lambda x: x.sequence_order)
        txs = sorted(app.transactions.all(), key=lambda x: x.created_at)
        paid_amount = max(
            0,
            sum(
                -t.amount if t.transaction_type == "refund" else t.amount
                for t in txs
                if t.status == "succeeded"
            ),
        )
        history = sorted(app.status_history.all(), key=lambda x: x.created_at)
        actual_durations = [
            int((s.actual_end_at - s.actual_start_at).total_seconds() // 60)
            for s in services
            if s.actual_start_at and s.actual_end_at
        ]
        total_actual_duration = sum(actual_durations) if actual_durations else None
        primary_staff = services[0].staff if services and services[0].staff_id else None

        return {
            "id": str(app.id),
            "salon_id": str(app.salon_id),
            "customer_id": str(app.salon_customer_id),
            "customer_name": app.salon_customer.full_name if app.salon_customer_id else "",
            "customer_phone": app.salon_customer.phone_number if app.salon_customer_id else "",
            "customer_note": app.customer_note,
            "stylist_id": str(primary_staff.id) if primary_staff else "",
            "stylist_name": primary_staff.display_name if primary_staff else "",
            "tracking_code": app.tracking_code,
            "booking_channel": app.booking_channel,
            "status": app.status,
            "payment_status": app.payment_status,
            "start_at": app.start_at.isoformat(),
            "end_at": app.end_at.isoformat(),
            "hold_expires_at": app.hold_expires_at.isoformat() if app.hold_expires_at else None,
            "jalali_start": to_jalali_display(app.start_at, tz_name),
            "jalali_end": to_jalali_display(app.end_at, tz_name),
            "booked_total_amount": app.booked_total_amount,
            "final_service_amount": app.final_service_amount,
            "discount_code": app.discount.code if app.discount_id else None,
            "discount_amount": app.discount_amount,
            "required_deposit_amount": app.required_deposit_amount,
            "paid_amount": paid_amount,
            "actual_duration_minutes": total_actual_duration,
            "policy_snapshot": app.policy_snapshot,
            "google_calendar_url": build_google_calendar_url(salon, app),
            "created_at": app.created_at.isoformat(),
            "services": [
                {
                    "id": str(s.id),
                    "service_id": str(s.service_id),
                    "staff_id": str(s.staff_id),
                    "staff_name": s.staff.display_name if s.staff_id else "",
                    "sequence_order": s.sequence_order,
                    "title": s.service_title_snapshot,
                    "selected_modifiers": s.selected_modifiers_snapshot or [],
                    "planned_duration_minutes": s.planned_duration_minutes,
                    "buffer_before_minutes": s.buffer_before_minutes,
                    "buffer_after_minutes": s.buffer_after_minutes,
                    "booked_price": s.booked_price,
                    "final_price": s.final_price,
                    "start_at": s.start_at.isoformat(),
                    "end_at": s.end_at.isoformat(),
                    "actual_start_at": s.actual_start_at.isoformat() if s.actual_start_at else None,
                    "actual_end_at": s.actual_end_at.isoformat() if s.actual_end_at else None,
                    "technical_note": s.technical_note,
                }
                for s in services
            ],
            "status_history": [
                {
                    "id": str(ev.id),
                    "event_type": ev.event_type,
                    "from_status": ev.from_status,
                    "to_status": ev.to_status,
                    "old_start_at": ev.old_start_at.isoformat() if ev.old_start_at else None,
                    "new_start_at": ev.new_start_at.isoformat() if ev.new_start_at else None,
                    "reason": ev.reason,
                    "is_policy_override": ev.is_policy_override,
                    "changed_by_name": ev.changed_by_user.full_name if ev.changed_by_user_id else "سیستم",
                    "created_at": ev.created_at.isoformat(),
                }
                for ev in history
            ],
            "transactions": [
                {
                    "id": str(t.id),
                    "appointment_id": str(t.appointment_id),
                    "transaction_type": t.transaction_type,
                    "payment_method": t.payment_method,
                    "amount": t.amount,
                    "status": t.status,
                    "note": t.note,
                    "paid_at": t.paid_at.isoformat() if t.paid_at else None,
                    "created_at": t.created_at.isoformat(),
                }
                for t in txs
            ],
        }

