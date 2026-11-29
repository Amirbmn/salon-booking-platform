"""کنترلر ظرفیت شمسی، رزرو اتمیک، لغو و جابه‌جایی نوبت (FR-019..FR-046)."""

from __future__ import annotations

from datetime import date
from typing import Any

from fastapi import APIRouter, Depends, Query

from app.core.responses import ok_response
from app.middlewares.dependencies import (
    ServiceContainer,
    get_container,
    get_current_user,
    get_optional_user,
    get_request_id,
)
from app.schemas.booking import (
    CancelAppointmentSchema,
    CreateOnlineBookingSchema,
    CreateWalkInBookingSchema,
    RescheduleAppointmentSchema,
    UpdateStatusSchema,
)

router = APIRouter(prefix="/api/v1/salons/{slug}", tags=["رزرو و زمان‌بندی"])


@router.get("/availability", summary="محاسبه بازه‌های آزاد با تقویم شمسی و ظرفیت واقعی")
def get_availability(
    slug: str,
    service_ids: list[str] = Query(..., description="شناسه خدمات انتخابی"),
    jalali_date: str | None = Query(default=None, description="تاریخ شمسی مثل 1405-09-10"),
    gregorian_date: date | None = Query(default=None, alias="date", description="تاریخ میلادی YYYY-MM-DD"),
    modifier_ids: list[str] | None = Query(default=None, description="عوامل تغییر قیمت/زمان"),
    staff_id: str | None = Query(default=None, description="شناسه آرایشگر؛ خالی = اولین آرایشگر آزاد"),
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.availability_service.get_available_slots(
        salon_slug=slug,
        service_ids=service_ids,
        jalali_date=jalali_date,
        gregorian_date=gregorian_date,
        modifier_ids=modifier_ids,
        staff_id=staff_id,
    )
    return ok_response(data=data, request_id=request_id)


@router.post("/appointments", status_code=201, summary="ثبت اتمیک نوبت آنلاین (مشتری یا مهمان)")
def create_online_appointment(
    slug: str,
    body: CreateOnlineBookingSchema,
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.booking_service.create_online_booking(
        salon_slug=slug,
        payload=body.model_dump(),
        current_user=current_user,
    )
    return ok_response(data=data, message="نوبت شما با موفقیت ثبت شد.", request_id=request_id)


@router.post("/appointments/walk-in", status_code=201, summary="ثبت سریع نوبت حضوری یا تلفنی (مدیر/پذیرش)")
def create_walk_in_appointment(
    slug: str,
    body: CreateWalkInBookingSchema,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.booking_service.create_walk_in_booking(
        salon_slug=slug,
        payload=body.model_dump(),
        staff_user_id=current_user["id"],
    )
    return ok_response(data=data, message="نوبت حضوری/تلفنی با موفقیت ثبت شد.", request_id=request_id)


@router.get("/appointments/my", summary="مشاهده فهرست نوبت‌های مشتری جاری")
def list_my_appointments(
    slug: str,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.booking_service.list_my_appointments(slug, current_user["id"])
    return ok_response(data=data, request_id=request_id)


@router.get("/appointments/track/{tracking_code}", summary="پیگیری نوبت مهمان با کد رهگیری و توکن امن")
def track_guest_appointment(
    slug: str,
    tracking_code: str,
    guest_token: str = Query(..., description="توکن امن مهمان"),
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.booking_service.track_guest_appointment(slug, tracking_code, guest_token)
    return ok_response(data=data, request_id=request_id)


@router.post("/appointments/{appointment_id}/cancel", summary="لغو نوبت با بررسی قوانین سالن")
def cancel_appointment(
    slug: str,
    appointment_id: str,
    body: CancelAppointmentSchema,
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.lifecycle_service.cancel_appointment(
        salon_slug=slug,
        appointment_id=appointment_id,
        reason=body.reason,
        is_policy_override=body.is_policy_override,
        current_user=current_user,
        guest_token=body.guest_token,
        request_id=request_id,
    )
    return ok_response(data=data, message="نوبت با موفقیت لغو شد.", request_id=request_id)


@router.post("/appointments/{appointment_id}/reschedule", summary="جابه‌جایی اتمیک نوبت به زمان جدید")
def reschedule_appointment(
    slug: str,
    appointment_id: str,
    body: RescheduleAppointmentSchema,
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.lifecycle_service.reschedule_appointment(
        salon_slug=slug,
        appointment_id=appointment_id,
        new_start_at=body.new_start_at,
        staff_id=body.staff_id,
        reason=body.reason,
        is_policy_override=body.is_policy_override,
        current_user=current_user,
        guest_token=body.guest_token,
        request_id=request_id,
    )
    return ok_response(data=data, message="زمان نوبت با موفقیت جابه‌جا شد.", request_id=request_id)


@router.patch("/appointments/{appointment_id}/status", summary="تغییر وضعیت نوبت توسط کارکنان مجاز")
def update_appointment_status(
    slug: str,
    appointment_id: str,
    body: UpdateStatusSchema,
    current_user: dict[str, Any] = Depends(get_current_user),
    container: ServiceContainer = Depends(get_container),
    request_id: str = Depends(get_request_id),
) -> dict[str, Any]:
    data = container.lifecycle_service.transition_status(
        salon_slug=slug,
        appointment_id=appointment_id,
        to_status=body.to_status,
        staff_user_id=current_user["id"],
        reason=body.reason,
    )
    return ok_response(data=data, message="وضعیت نوبت به‌روزرسانی شد.", request_id=request_id)

