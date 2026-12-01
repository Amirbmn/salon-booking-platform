"""ویوهای DRF برای ظرفیت شمسی، رزرو اتمیک، لغو، جابه‌جایی و تراکنش‌ها."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from django.db import transaction
from django.db.models import Q, Sum
from django.http import HttpResponse
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.views import APIView

from accounts.models import AuditLog
from accounts.permissions import get_active_salon_or_404, require_staff_role
from bookings.models import Appointment, AppointmentResourceAllocation, AppointmentService, AppointmentStatusHistory, GuestAccessToken, Transaction
from bookings.serializers import (
    CancelAppointmentSerializer,
    CreateOnlineBookingSerializer,
    CreateWalkInBookingSerializer,
    PaymentInitiateSerializer,
    PaymentVerifySerializer,
    RescheduleAppointmentSerializer,
    UpdateStatusSerializer,
)
from bookings.services.availability import AvailabilityService
from bookings.services.booking import BookingService
from bookings.services.calendar import build_ics_content
from bookings.services.lifecycle import AppointmentStateService
from common.exceptions import DomainValidationError, ForbiddenError, NotFoundError, UnauthorizedError
from common.jalali import local_day_bounds_utc, parse_jalali_date
from common.responses import api_ok
from common.validators import generate_opaque_token, hash_secret
from salons.models import OperationalNotification, SalonCustomer


class AvailabilityView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        service_ids = request.query_params.getlist("service_ids")
        jalali_date = request.query_params.get("jalali_date")
        date_str = request.query_params.get("date")
        gregorian_date = date.fromisoformat(date_str) if date_str else None
        modifier_ids = request.query_params.getlist("modifier_ids")
        staff_id = request.query_params.get("staff_id")

        data = AvailabilityService.get_available_slots(
            salon=salon,
            service_ids=service_ids,
            jalali_date=jalali_date,
            gregorian_date=gregorian_date,
            modifier_ids=modifier_ids,
            staff_id=staff_id,
        )
        return api_ok(request, data=data)


class AppointmentListCreateView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        membership = require_staff_role(salon, request.user, ("manager", "receptionist", "stylist"))
        qs = (
            Appointment.objects.filter(salon=salon)
            .select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .order_by("start_at" if membership.role == "stylist" else "-start_at")
        )
        if membership.role == "stylist":
            qs = qs.filter(services__staff=membership).distinct()
        else:
            staff_id = request.query_params.get("staff_id")
            if staff_id and staff_id != "all":
                qs = qs.filter(services__staff_id=staff_id).distinct()

        status_f = request.query_params.get("status")
        if status_f and status_f != "all":
            qs = qs.filter(status=status_f)

        source_f = request.query_params.get("source") or request.query_params.get("booking_channel")
        if source_f and source_f != "all":
            qs = qs.filter(booking_channel=source_f)

        jalali_f = request.query_params.get("jalali_date")
        date_f = request.query_params.get("date")
        if jalali_f:
            d_obj = parse_jalali_date(jalali_f)
            d_start, d_end = local_day_bounds_utc(d_obj, salon.timezone)
            qs = qs.filter(start_at__gte=d_start, start_at__lt=d_end)
        elif date_f:
            d_obj = date.fromisoformat(date_f)
            d_start, d_end = local_day_bounds_utc(d_obj, salon.timezone)
            qs = qs.filter(start_at__gte=d_start, start_at__lt=d_end)

        q_str = (request.query_params.get("q") or "").strip()
        if q_str:
            qs = qs.filter(
                Q(tracking_code__icontains=q_str)
                | Q(salon_customer__full_name__icontains=q_str)
                | Q(salon_customer__phone_number__icontains=q_str)
            )

        data = [BookingService.format_appointment_response(salon, a) for a in qs[:200]]
        return api_ok(request, data=data)

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        ser = CreateOnlineBookingSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = request.user if getattr(request.user, "is_authenticated", False) else None
        data = BookingService.create_online_booking(
            salon=salon,
            payload=ser.validated_data,
            current_user=user,
        )
        return api_ok(request, data=data, message="نوبت شما با موفقیت ثبت شد.", status_code=201)


class WalkInAppointmentView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        ser = CreateWalkInBookingSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = BookingService.create_walk_in_booking(
            salon=salon,
            payload=ser.validated_data,
            staff_user=request.user,
        )
        return api_ok(request, data=data, message="نوبت حضوری/تلفنی با موفقیت ثبت شد.", status_code=201)


class MyAppointmentsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        data = BookingService.list_my_appointments(salon, request.user)
        return api_ok(request, data=data)


class TrackGuestAppointmentView(APIView):
    def get(self, request: Request, slug: str, tracking_code: str):
        salon = get_active_salon_or_404(slug)
        guest_token = request.query_params.get("guest_token", "")
        if not guest_token:
            raise DomainValidationError("ارائه توکن مهمان الزامی است.")
        data = BookingService.track_guest_appointment(salon, tracking_code, guest_token)
        return api_ok(request, data=data)


class AppointmentDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, slug: str, appointment_id: str):
        salon = get_active_salon_or_404(slug)
        app = (
            Appointment.objects.filter(salon=salon, id=appointment_id)
            .select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .first()
        )
        if not app:
            raise NotFoundError("نوبت یافت نشد.")
        if app.salon_customer.user_id != request.user.id:
            membership = require_staff_role(salon, request.user, ("manager", "receptionist", "stylist"))
            if membership.role == "stylist" and not any(s.staff_id == membership.id for s in app.services.all()):
                raise ForbiddenError("شما مجوز مشاهده این نوبت را ندارید.")
        return api_ok(request, data=BookingService.format_appointment_response(salon, app))


class CancelAppointmentView(APIView):
    def post(self, request: Request, slug: str, appointment_id: str):
        salon = get_active_salon_or_404(slug)
        ser = CancelAppointmentSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = request.user if getattr(request.user, "is_authenticated", False) else None
        data = AppointmentStateService.cancel_appointment(
            salon=salon,
            appointment_id=appointment_id,
            reason=ser.validated_data.get("reason"),
            is_policy_override=ser.validated_data.get("is_policy_override", False),
            current_user=user,
            guest_token=ser.validated_data.get("guest_token"),
            request_id=getattr(request, "request_id", ""),
            auto_rearrange=ser.validated_data.get("auto_rearrange", True),
        )
        return api_ok(request, data=data, message="نوبت با موفقیت لغو شد.")


class RescheduleAppointmentView(APIView):
    def post(self, request: Request, slug: str, appointment_id: str):
        salon = get_active_salon_or_404(slug)
        ser = RescheduleAppointmentSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        user = request.user if getattr(request.user, "is_authenticated", False) else None
        data = AppointmentStateService.reschedule_appointment(
            salon=salon,
            appointment_id=appointment_id,
            new_start_at=ser.validated_data["new_start_at"],
            staff_id=str(ser.validated_data["staff_id"]) if ser.validated_data.get("staff_id") else None,
            reason=ser.validated_data.get("reason"),
            is_policy_override=ser.validated_data.get("is_policy_override", False),
            current_user=user,
            guest_token=ser.validated_data.get("guest_token"),
            auto_rearrange=ser.validated_data.get("auto_rearrange", True),
        )
        return api_ok(request, data=data, message="زمان نوبت با موفقیت جابه‌جا شد.")


class UpdateAppointmentStatusView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, slug: str, appointment_id: str):
        salon = get_active_salon_or_404(slug)
        ser = UpdateStatusSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        data = AppointmentStateService.transition_status(
            salon=salon,
            appointment_id=appointment_id,
            to_status=v["to_status"],
            staff_user=request.user,
            reason=v.get("reason"),
            actual_start_at=v.get("actual_start_at"),
            actual_end_at=v.get("actual_end_at"),
            actual_duration_minutes=v.get("actual_duration_minutes"),
            technical_note=v.get("technical_note"),
            final_price=v.get("final_price"),
            final_service_amount=v.get("final_service_amount"),
            appointment_service_id=str(v["appointment_service_id"]) if v.get("appointment_service_id") else None,
        )
        return api_ok(request, data=data, message="وضعیت نوبت به‌روزرسانی شد.")


def _recompute_payment_status(salon, app: Appointment) -> str:
    txs = Transaction.objects.filter(salon=salon, appointment=app, status="succeeded")
    paid_in = txs.filter(transaction_type__in=("deposit", "settlement")).aggregate(s=Sum("amount"))["s"] or 0
    refunded_out = txs.filter(transaction_type="refund").aggregate(s=Sum("amount"))["s"] or 0
    net_paid = max(0, paid_in - refunded_out)

    target_total = app.final_service_amount if app.final_service_amount is not None else app.booked_total_amount
    net_target = max(0, target_total - app.discount_amount)

    if refunded_out > 0 and net_paid == 0:
        app.payment_status = "refunded"
    elif net_paid >= net_target and net_target > 0:
        app.payment_status = "paid"
    elif net_paid > 0:
        app.payment_status = "partially_paid"
    else:
        app.payment_status = "unpaid"
    app.save(update_fields=["payment_status", "updated_at"])
    return app.payment_status


class AppointmentTransactionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, slug: str, appointment_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager", "receptionist"), required_permission="can_collect_payment")
        app = Appointment.objects.filter(salon=salon, id=appointment_id).first()
        if not app:
            raise NotFoundError("نوبت یافت نشد.")

        amount = int(request.data.get("amount", 0))
        if amount <= 0:
            raise DomainValidationError("مبلغ تراکنش باید بزرگتر از صفر باشد.")

        tx_type = request.data.get("transaction_type", "settlement")
        if tx_type not in ("deposit", "settlement", "refund"):
            raise DomainValidationError("نوع تراکنش نامعتبر است.")
        method = request.data.get("payment_method", "pos_card")
        if method not in ("online_gateway", "cash", "pos_card", "card_to_card"):
            raise DomainValidationError("روش پرداخت نامعتبر است.")

        idem = (request.data.get("idempotency_key") or "").strip() or generate_opaque_token(12)
        existing = Transaction.objects.filter(salon=salon, idempotency_key=idem).first()
        if existing:
            return api_ok(
                request,
                data={"id": str(existing.id), "amount": existing.amount, "payment_status": app.payment_status},
                message="تراکنش قبلی با همین کلید ثبت شده است.",
                status_code=200,
            )

        if request.data.get("final_service_amount") is not None:
            app.final_service_amount = int(request.data["final_service_amount"])
            app.save(update_fields=["final_service_amount", "updated_at"])

        tx = Transaction.objects.create(
            salon=salon,
            appointment=app,
            transaction_type=tx_type,
            payment_method=method,
            amount=amount,
            status="succeeded",
            idempotency_key=idem,
            recorded_by_user=request.user,
            note=request.data.get("note"),
            paid_at=datetime.now(timezone.utc),
        )

        new_payment_status = _recompute_payment_status(salon, app)
        return api_ok(
            request,
            data={"id": str(tx.id), "amount": tx.amount, "payment_status": new_payment_status},
            message="تراکنش مالی با موفقیت ثبت شد.",
            status_code=201,
        )


class AppointmentAuditEditView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, slug: str, appointment_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        app = (
            Appointment.objects.filter(salon=salon, id=appointment_id)
            .select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .first()
        )
        if not app:
            raise NotFoundError("نوبت یافت نشد.")
        reason = (request.data.get("reason") or "").strip() or "اصلاح ممیزی توسط مدیر"
        old_val = {"final_service_amount": app.final_service_amount, "customer_note": app.customer_note}
        if "final_service_amount" in request.data:
            app.final_service_amount = request.data["final_service_amount"]
        if "customer_note" in request.data:
            app.customer_note = request.data["customer_note"]
        app.save()

        first_svc = sorted(app.services.all(), key=lambda x: x.sequence_order)[0] if app.services.exists() else None
        if first_svc and ("actual_duration_minutes" in request.data or "technical_note" in request.data):
            if request.data.get("actual_duration_minutes"):
                dur_m = int(request.data["actual_duration_minutes"])
                if not first_svc.actual_start_at:
                    first_svc.actual_start_at = app.start_at
                first_svc.actual_end_at = first_svc.actual_start_at + timedelta(minutes=dur_m)
            if "technical_note" in request.data:
                first_svc.technical_note = request.data["technical_note"]
            first_svc.save()

        AppointmentStatusHistory.objects.create(
            salon=salon,
            appointment=app,
            event_type="manual_edit",
            from_status=app.status,
            to_status=app.status,
            reason=reason,
            is_policy_override=True,
            changed_by_user=request.user,
        )
        AuditLog.objects.create(
            salon=salon,
            actor_user=request.user,
            request_id=getattr(request, "request_id", ""),
            action="manual_audit_edit",
            entity_type="appointments",
            entity_id=app.id,
            old_values=old_val,
            new_values={"final_service_amount": app.final_service_amount, "customer_note": app.customer_note, "reason": reason},
        )
        app.refresh_from_db()
        return api_ok(request, data=BookingService.format_appointment_response(salon, app))


class AppointmentCalendarIcsView(APIView):
    def get(self, request: Request, slug: str, appointment_id: str):
        salon = get_active_salon_or_404(slug)
        app = Appointment.objects.filter(salon=salon, id=appointment_id).prefetch_related("services__staff").first()
        if not app:
            raise NotFoundError("نوبت یافت نشد.")

        guest_token = request.query_params.get("guest_token")
        if guest_token:
            now = datetime.now(timezone.utc)
            tok = GuestAccessToken.objects.filter(
                salon=salon,
                appointment=app,
                token_hash=hash_secret(guest_token),
                revoked_at__isnull=True,
                expires_at__gt=now,
            ).first()
            if not tok:
                raise UnauthorizedError("توکن مهمان نامعتبر است.")
        elif request.user and request.user.is_authenticated:
            if app.salon_customer.user_id != request.user.id:
                require_staff_role(salon, request.user, ("manager", "receptionist", "stylist"))
        else:
            raise UnauthorizedError("برای دریافت فایل تقویم باید وارد شوید یا توکن مهمان ارائه دهید.")

        ics = build_ics_content(salon, app)
        response = HttpResponse(ics, content_type="text/calendar; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="appointment-{app.tracking_code}.ics"'
        return response


class InitiateDepositPaymentView(APIView):
    """شروع شبیه‌سازی پرداخت آنلاین بیعانه برای نوبت در انتظار."""

    def post(self, request: Request, slug: str, appointment_id: str):
        salon = get_active_salon_or_404(slug)
        ser = PaymentInitiateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        app = Appointment.objects.filter(salon=salon, id=appointment_id).first()
        if not app:
            raise NotFoundError("نوبت یافت نشد.")

        user = request.user if getattr(request.user, "is_authenticated", False) else None
        AppointmentStateService._authorize_actor(
            salon=salon,
            app=app,
            current_user=user,
            guest_token=ser.validated_data.get("guest_token"),
            required_reception_perm="can_collect_payment",
        )

        if app.status not in ("pending", "confirmed"):
            raise DomainValidationError("پرداخت آنلاین فقط برای نوبت‌های در انتظار یا تاییدشده مجاز است.")

        amount = ser.validated_data.get("amount") or app.required_deposit_amount or app.booked_total_amount
        if amount <= 0:
            raise DomainValidationError("مبلغ قابل پرداخت برای این نوبت صفر است.")

        idem = (ser.validated_data.get("idempotency_key") or "").strip() or generate_opaque_token(12)
        existing = Transaction.objects.filter(salon=salon, idempotency_key=idem).first()
        if existing:
            return api_ok(
                request,
                data={
                    "transaction_id": str(existing.id),
                    "authority_code": existing.authority_code,
                    "amount": existing.amount,
                    "gateway_name": existing.gateway_name,
                    "payment_url": f"/appointments/{app.id}?authority={existing.authority_code}",
                },
            )

        authority = f"AUTH-{generate_opaque_token(8).upper()}"
        tx = Transaction.objects.create(
            salon=salon,
            appointment=app,
            transaction_type="deposit",
            payment_method="online_gateway",
            amount=amount,
            status="pending",
            gateway_name="sandbox_zarinpal",
            authority_code=authority,
            idempotency_key=idem,
            recorded_by_user=user,
            note="آغاز پرداخت آنلاین بیعانه (شبیه‌سازی درگاه)",
        )
        return api_ok(
            request,
            data={
                "transaction_id": str(tx.id),
                "authority_code": authority,
                "amount": amount,
                "gateway_name": tx.gateway_name,
                "payment_url": f"/appointments/{app.id}?authority={authority}",
            },
            message="تراکنش درگاه آنلاین ایجاد شد.",
            status_code=201,
        )


class VerifyDepositPaymentView(APIView):
    """تایید پرداخت آنلاین بیعانه و قطعی‌سازی نوبت در انتظار."""

    def post(self, request: Request, slug: str, appointment_id: str):
        salon = get_active_salon_or_404(slug)
        ser = PaymentVerifySerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        app = (
            Appointment.objects.filter(salon=salon, id=appointment_id)
            .select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .first()
        )
        if not app:
            raise NotFoundError("نوبت یافت نشد.")

        user = request.user if getattr(request.user, "is_authenticated", False) else None
        AppointmentStateService._authorize_actor(
            salon=salon,
            app=app,
            current_user=user,
            guest_token=ser.validated_data.get("guest_token"),
            required_reception_perm="can_collect_payment",
        )

        tx = Transaction.objects.filter(
            salon=salon,
            appointment=app,
            authority_code=ser.validated_data["authority_code"],
        ).first()
        if not tx:
            raise NotFoundError("تراکنش درگاه با این کد پیگیری یافت نشد.")

        now_utc = datetime.now(timezone.utc)
        with transaction.atomic():
            if ser.validated_data["success"]:
                if tx.status != "succeeded":
                    tx.status = "succeeded"
                    tx.gateway_ref_id = f"REF-{generate_opaque_token(6).upper()}"
                    tx.paid_at = now_utc
                    tx.save(update_fields=["status", "gateway_ref_id", "paid_at", "updated_at"])

                if app.status == "pending":
                    app.status = "confirmed"
                    app.hold_expires_at = None
                    app.save(update_fields=["status", "hold_expires_at", "updated_at"])
                    AppointmentService.objects.filter(appointment=app).update(is_active_slot=True)
                    AppointmentResourceAllocation.objects.filter(appointment_service__appointment=app).update(
                        is_active_slot=True
                    )
                    AppointmentStatusHistory.objects.create(
                        salon=salon,
                        appointment=app,
                        event_type="status_change",
                        from_status="pending",
                        to_status="confirmed",
                        reason="پرداخت آنلاین بیعانه و تایید قطعی نوبت",
                        is_policy_override=False,
                        changed_by_user=user,
                    )
                    OperationalNotification.objects.create(
                        salon=salon,
                        appointment=app,
                        salon_customer=app.salon_customer,
                        recipient_phone=app.salon_customer.phone_number,
                        category="operational",
                        event_type="booking_confirmed",
                        channel="sms",
                        payload={"tracking_code": app.tracking_code, "gateway_ref_id": tx.gateway_ref_id},
                        status="queued",
                    )
                _recompute_payment_status(salon, app)
            else:
                tx.status = "failed"
                tx.save(update_fields=["status", "updated_at"])
                if app.payment_status == "pending":
                    app.payment_status = "failed"
                    app.save(update_fields=["payment_status", "updated_at"])

        app = (
            Appointment.objects.select_related("salon_customer", "discount")
            .prefetch_related("services__staff", "status_history__changed_by_user", "transactions")
            .get(id=app.id)
        )
        msg = "پرداخت با موفقیت تایید و نوبت قطعی شد." if ser.validated_data["success"] else "پرداخت ناموفق بود."
        return api_ok(request, data=BookingService.format_appointment_response(salon, app), message=msg)

