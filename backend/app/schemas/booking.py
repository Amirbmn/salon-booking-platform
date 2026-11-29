"""مدل‌های ورودی و خروجی ظرفیت، رزرو، لغو و جابه‌جایی (FR-019..FR-046)."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class BookingServiceItemInput(BaseModel):
    service_id: str = Field(..., description="شناسه خدمت")
    staff_id: str | None = Field(default=None, description="شناسه آرایشگر؛ در صورت خالی‌بودن اولین آرایشگر آزاد")
    modifier_ids: list[str] = Field(default_factory=list, description="عوامل تغییر مثل طول مو")


class CreateOnlineBookingSchema(BaseModel):
    start_at: datetime = Field(..., description="زمان شروع نوبت (ISO-8601 با منطقه زمانی)")
    services: list[BookingServiceItemInput] = Field(..., min_length=1, description="لیست خدمات متوالی")
    customer_full_name: str | None = Field(default=None, max_length=150, description="نام مشتری (برای مهمان الزامی)")
    customer_phone: str | None = Field(default=None, description="شماره موبایل مشتری (برای مهمان الزامی)")
    customer_note: str | None = Field(default=None, max_length=1000)
    discount_code: str | None = Field(default=None, max_length=50)
    accepted_policy: bool = Field(default=False, description="تایید قوانین لغو سالن (FR-033)")
    idempotency_key: str | None = Field(default=None, max_length=100, description="کلید یکتایی جلوگیری از رزرو تکراری")


class CreateWalkInBookingSchema(BaseModel):
    start_at: datetime = Field(..., description="زمان شروع نوبت")
    services: list[BookingServiceItemInput] = Field(..., min_length=1)
    booking_channel: Literal["phone", "walk_in"] = Field(default="walk_in")
    customer_full_name: str = Field(..., min_length=2, max_length=150)
    customer_phone: str = Field(..., description="شماره موبایل مشتری")
    customer_note: str | None = Field(default=None, max_length=1000)
    discount_code: str | None = Field(default=None, max_length=50)
    confirm_immediately: bool = Field(default=True, description="تایید فوری نوبت حضوری/تلفنی")
    idempotency_key: str | None = Field(default=None, max_length=100)


class CancelAppointmentSchema(BaseModel):
    reason: str | None = Field(default=None, max_length=500, description="دلیل لغو")
    is_policy_override: bool = Field(default=False, description="استثنای مدیر برای عبور از مهلت لغو")
    guest_token: str | None = Field(default=None, description="توکن مهمان در صورت نبود نشست کاربری")


class RescheduleAppointmentSchema(BaseModel):
    new_start_at: datetime = Field(..., description="زمان شروع جدید")
    staff_id: str | None = Field(default=None, description="تغییر آرایشگر در صورت نیاز")
    reason: str | None = Field(default=None, max_length=500)
    is_policy_override: bool = Field(default=False)
    guest_token: str | None = Field(default=None)


class UpdateStatusSchema(BaseModel):
    to_status: Literal["confirmed", "in_progress", "completed", "cancelled", "no_show"]
    reason: str | None = Field(default=None, max_length=500)
    is_policy_override: bool = Field(default=False)

