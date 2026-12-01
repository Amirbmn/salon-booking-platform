"""مدل‌های Django ORM اپ salons منطبق با 001_initial_schema.sql."""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models


class Salon(models.Model):
    DEPOSIT_CHOICES = [("none", "بدون بیعانه"), ("fixed", "ثابت"), ("percentage", "درصدی")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=150)
    slug = models.CharField(max_length=100, unique=True)
    description = models.TextField(null=True, blank=True)
    phone_number = models.CharField(max_length=20)
    address = models.TextField(null=True, blank=True)
    logo_url = models.TextField(null=True, blank=True)
    timezone = models.CharField(max_length=64, default="Asia/Tehran")
    reminder_hours_before = models.IntegerField(default=24)
    default_cancellation_hours = models.IntegerField(default=12)
    default_reschedule_hours = models.IntegerField(default=12)
    default_deposit_type = models.CharField(max_length=20, choices=DEPOSIT_CHOICES, default="none")
    default_deposit_value = models.BigIntegerField(default=0)
    hold_timeout_minutes = models.IntegerField(default=15)
    policy_version = models.IntegerField(default=1)
    cancellation_policy_text = models.TextField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "salons"

    def __str__(self) -> str:
        return self.name


class SalonWorkingHours(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="working_hours")
    day_of_week = models.SmallIntegerField()  # 0=شنبه .. 6=جمعه
    open_time = models.TimeField(null=True, blank=True)
    close_time = models.TimeField(null=True, blank=True)
    is_closed = models.BooleanField(default=False)

    class Meta:
        db_table = "salon_working_hours"
        unique_together = [("salon", "day_of_week")]


class SalonStaff(models.Model):
    ROLE_CHOICES = [("manager", "مدیر"), ("stylist", "آرایشگر"), ("receptionist", "پذیرش")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="staff_members")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="staff_profiles")
    role = models.CharField(max_length=20, choices=ROLE_CHOICES)
    display_name = models.CharField(max_length=150)
    bio = models.TextField(null=True, blank=True)
    specialties = models.JSONField(default=list, blank=True)
    avatar_url = models.TextField(null=True, blank=True)
    permissions = models.JSONField(default=dict, blank=True)
    is_bookable = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "salon_staff"
        unique_together = [("salon", "user")]


class SalonCustomer(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="customers")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="salon_customers",
    )
    full_name = models.CharField(max_length=150)
    phone_number = models.CharField(max_length=20)
    marketing_opt_in = models.BooleanField(default=False)
    marketing_opt_in_updated_at = models.DateTimeField(null=True, blank=True)
    preferences = models.JSONField(default=dict, blank=True)
    data_deletion_requested_at = models.DateTimeField(null=True, blank=True)
    is_blocked = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "salon_customers"
        unique_together = [("salon", "phone_number")]


class CustomerNote(models.Model):
    VISIBILITY_CHOICES = [("manager_only", "فقط مدیر"), ("assigned_staff", "کارکنان مرتبط")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="customer_notes")
    salon_customer = models.ForeignKey(SalonCustomer, on_delete=models.CASCADE, related_name="notes")
    author_staff = models.ForeignKey(SalonStaff, on_delete=models.PROTECT, related_name="authored_notes")
    visibility = models.CharField(max_length=20, choices=VISIBILITY_CHOICES, default="assigned_staff")
    content = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "customer_notes"


class ServiceCategory(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="service_categories")
    name = models.CharField(max_length=120)
    sort_order = models.IntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "service_categories"
        unique_together = [("salon", "name")]


class Service(models.Model):
    PRICING_CHOICES = [("fixed", "ثابت"), ("range", "بازه قیمت")]
    DEPOSIT_CHOICES = [
        ("inherit", "ارث‌بری از سالن"),
        ("none", "بدون بیعانه"),
        ("fixed", "ثابت"),
        ("percentage", "درصدی"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="services")
    category = models.ForeignKey(
        ServiceCategory, on_delete=models.SET_NULL, null=True, blank=True, related_name="services"
    )
    title = models.CharField(max_length=200)
    description = models.TextField(null=True, blank=True)
    base_duration_minutes = models.IntegerField()
    buffer_before_minutes = models.IntegerField(default=0)
    buffer_after_minutes = models.IntegerField(default=0)
    pricing_type = models.CharField(max_length=20, choices=PRICING_CHOICES, default="fixed")
    base_price = models.BigIntegerField()
    max_price = models.BigIntegerField(null=True, blank=True)
    estimation_note = models.TextField(null=True, blank=True)
    deposit_type = models.CharField(max_length=20, choices=DEPOSIT_CHOICES, default="inherit")
    deposit_value = models.BigIntegerField(null=True, blank=True)
    cancellation_hours_override = models.IntegerField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "services"


class ServiceModifier(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="service_modifiers")
    service = models.ForeignKey(Service, on_delete=models.CASCADE, related_name="modifiers")
    group_name = models.CharField(max_length=100)
    option_name = models.CharField(max_length=100)
    extra_duration_minutes = models.IntegerField(default=0)
    extra_price_min = models.BigIntegerField(default=0)
    extra_price_max = models.BigIntegerField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "service_modifiers"
        unique_together = [("service", "group_name", "option_name")]


class StaffService(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="staff_services")
    staff = models.ForeignKey(SalonStaff, on_delete=models.CASCADE, related_name="staff_services")
    service = models.ForeignKey(Service, on_delete=models.CASCADE, related_name="staff_services")
    custom_duration_minutes = models.IntegerField(null=True, blank=True)
    custom_price = models.BigIntegerField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "staff_services"
        unique_together = [("staff", "service")]


class Resource(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="resources")
    name = models.CharField(max_length=120)
    resource_type = models.CharField(max_length=60)
    capacity = models.IntegerField(default=1)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = "resources"
        unique_together = [("salon", "name")]


class ServiceResource(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="service_resources")
    service = models.ForeignKey(Service, on_delete=models.CASCADE, related_name="service_resources")
    resource = models.ForeignKey(Resource, on_delete=models.CASCADE, related_name="service_resources")
    required_quantity = models.IntegerField(default=1)

    class Meta:
        db_table = "service_resources"
        unique_together = [("service", "resource")]


class StaffShift(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="staff_shifts")
    staff = models.ForeignKey(SalonStaff, on_delete=models.CASCADE, related_name="shifts")
    day_of_week = models.SmallIntegerField()
    start_time = models.TimeField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)
    break_start_time = models.TimeField(null=True, blank=True)
    break_end_time = models.TimeField(null=True, blank=True)
    is_working = models.BooleanField(default=True)

    class Meta:
        db_table = "staff_shifts"
        unique_together = [("staff", "day_of_week")]


class StaffTimeOff(models.Model):
    TYPE_CHOICES = [
        ("leave", "مرخصی"),
        ("holiday", "تعطیلی"),
        ("emergency_block", "بلوک اضطراری"),
        ("break_override", "تغییر استراحت"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="time_offs")
    staff = models.ForeignKey(SalonStaff, on_delete=models.CASCADE, null=True, blank=True, related_name="time_offs")
    block_type = models.CharField(max_length=20, choices=TYPE_CHOICES)
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()
    reason = models.TextField(null=True, blank=True)
    created_by_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="created_time_offs"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "staff_time_offs"
        indexes = [
            models.Index(fields=["salon", "staff", "start_at", "end_at"], name="idx_time_offs_salon_range"),
        ]


class Discount(models.Model):
    TYPE_CHOICES = [("fixed", "ثابت"), ("percentage", "درصدی")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="discounts")
    code = models.CharField(max_length=50)
    title = models.CharField(max_length=150)
    discount_type = models.CharField(max_length=20, choices=TYPE_CHOICES)
    discount_value = models.BigIntegerField()
    max_discount_amount = models.BigIntegerField(null=True, blank=True)
    min_order_amount = models.BigIntegerField(default=0)
    starts_at = models.DateTimeField()
    ends_at = models.DateTimeField()
    usage_limit = models.IntegerField(null=True, blank=True)
    used_count = models.IntegerField(default=0)
    applicable_service = models.ForeignKey(Service, on_delete=models.SET_NULL, null=True, blank=True)
    applicable_customer = models.ForeignKey(SalonCustomer, on_delete=models.SET_NULL, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "discounts"
        unique_together = [("salon", "code")]


class Review(models.Model):
    STATUS_CHOICES = [("published", "منتشرشده"), ("flagged", "علامت‌گذاری‌شده"), ("hidden", "مخفی")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="reviews")
    appointment = models.ForeignKey("bookings.Appointment", on_delete=models.PROTECT, related_name="reviews")
    appointment_service = models.ForeignKey(
        "bookings.AppointmentService", on_delete=models.PROTECT, related_name="reviews"
    )
    salon_customer = models.ForeignKey(SalonCustomer, on_delete=models.PROTECT, related_name="reviews")
    staff = models.ForeignKey(SalonStaff, on_delete=models.PROTECT, related_name="reviews")
    service = models.ForeignKey(Service, on_delete=models.PROTECT, related_name="reviews")
    rating = models.SmallIntegerField()
    comment = models.TextField(null=True, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="published")
    flagged_reason = models.TextField(null=True, blank=True)
    manager_reply = models.TextField(null=True, blank=True)
    replied_by_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="replied_reviews"
    )
    replied_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "reviews"
        unique_together = [("appointment_service", "salon_customer")]


class OperationalNotification(models.Model):
    CATEGORY_CHOICES = [("operational", "عملیاتی"), ("marketing", "تبلیغاتی")]
    CHANNEL_CHOICES = [("sms", "پیامک"), ("in_app", "درون‌برنامه‌ای")]
    STATUS_CHOICES = [("queued", "در صف"), ("sent", "ارسال‌شده"), ("failed", "ناموفق"), ("cancelled", "لغوشده")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="notifications")
    appointment = models.ForeignKey(
        "bookings.Appointment", on_delete=models.SET_NULL, null=True, blank=True, related_name="notifications"
    )
    salon_customer = models.ForeignKey(
        SalonCustomer, on_delete=models.SET_NULL, null=True, blank=True, related_name="notifications"
    )
    recipient_phone = models.CharField(max_length=20)
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, default="operational")
    event_type = models.CharField(max_length=60)
    channel = models.CharField(max_length=20, choices=CHANNEL_CHOICES, default="sms")
    payload = models.JSONField(default=dict, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="queued")
    retry_count = models.SmallIntegerField(default=0)
    scheduled_at = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    error_message = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "notifications"

