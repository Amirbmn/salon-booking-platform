"""مدل‌های Django ORM اپ bookings منطبق با 001_initial_schema.sql."""

from __future__ import annotations

import uuid

from django.conf import settings
from django.db import models

from salons.models import Discount, Resource, Salon, SalonCustomer, SalonStaff, Service


class Appointment(models.Model):
    CHANNEL_CHOICES = [("online", "آنلاین"), ("phone", "تلفنی"), ("walk_in", "حضوری")]
    STATUS_CHOICES = [
        ("pending", "در انتظار"),
        ("confirmed", "تاییدشده"),
        ("in_progress", "در حال انجام"),
        ("completed", "انجام‌شده"),
        ("cancelled", "لغوشده"),
        ("no_show", "عدم حضور"),
    ]
    PAYMENT_CHOICES = [
        ("unpaid", "پرداخت‌نشده"),
        ("pending", "در انتظار"),
        ("partially_paid", "بخشی پرداخت‌شده"),
        ("paid", "پرداخت‌شده"),
        ("failed", "ناموفق"),
        ("refund_pending", "در انتظار بازپرداخت"),
        ("refunded", "بازپرداخت‌شده"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="appointments")
    salon_customer = models.ForeignKey(SalonCustomer, on_delete=models.PROTECT, related_name="appointments")
    tracking_code = models.CharField(max_length=20)
    booking_channel = models.CharField(max_length=20, choices=CHANNEL_CHOICES, default="online")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    payment_status = models.CharField(max_length=20, choices=PAYMENT_CHOICES, default="unpaid")
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()
    hold_expires_at = models.DateTimeField(null=True, blank=True)
    booked_total_amount = models.BigIntegerField()
    discount = models.ForeignKey(Discount, on_delete=models.SET_NULL, null=True, blank=True)
    discount_amount = models.BigIntegerField(default=0)
    required_deposit_amount = models.BigIntegerField(default=0)
    final_service_amount = models.BigIntegerField(null=True, blank=True)
    policy_snapshot = models.JSONField(default=dict)
    customer_note = models.TextField(null=True, blank=True)
    idempotency_key = models.CharField(max_length=100, null=True, blank=True)
    created_by_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="created_appointments"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "appointments"
        unique_together = [("salon", "tracking_code")]
        indexes = [
            models.Index(fields=["salon", "start_at", "status"], name="idx_appointments_salon_time"),
            models.Index(fields=["salon", "salon_customer", "-start_at"], name="idx_appointments_customer"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["salon", "idempotency_key"],
                condition=models.Q(idempotency_key__isnull=False),
                name="uq_appointments_idempotency",
            ),
        ]


class AppointmentService(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="appointment_services")
    appointment = models.ForeignKey(Appointment, on_delete=models.CASCADE, related_name="services")
    service = models.ForeignKey(Service, on_delete=models.PROTECT)
    staff = models.ForeignKey(SalonStaff, on_delete=models.PROTECT)
    sequence_order = models.SmallIntegerField()
    service_title_snapshot = models.CharField(max_length=200)
    selected_modifiers_snapshot = models.JSONField(default=list)
    planned_duration_minutes = models.IntegerField()
    buffer_before_minutes = models.IntegerField(default=0)
    buffer_after_minutes = models.IntegerField(default=0)
    booked_price = models.BigIntegerField()
    final_price = models.BigIntegerField(null=True, blank=True)
    start_at = models.DateTimeField()
    end_at = models.DateTimeField()
    block_start = models.DateTimeField()
    block_end = models.DateTimeField()
    is_active_slot = models.BooleanField(default=True)
    actual_start_at = models.DateTimeField(null=True, blank=True)
    actual_end_at = models.DateTimeField(null=True, blank=True)
    technical_note = models.TextField(null=True, blank=True)

    class Meta:
        db_table = "appointment_services"
        unique_together = [("appointment", "sequence_order")]
        indexes = [
            models.Index(fields=["salon", "staff", "start_at", "end_at"], name="idx_app_services_staff_time"),
        ]


class AppointmentResourceAllocation(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE)
    appointment_service = models.ForeignKey(
        AppointmentService, on_delete=models.CASCADE, related_name="resource_allocations"
    )
    resource = models.ForeignKey(Resource, on_delete=models.PROTECT)
    resource_unit_no = models.IntegerField(default=1)
    block_start = models.DateTimeField()
    block_end = models.DateTimeField()
    is_active_slot = models.BooleanField(default=True)

    class Meta:
        db_table = "appointment_resource_allocations"


class AppointmentStatusHistory(models.Model):
    EVENT_CHOICES = [("status_change", "تغییر وضعیت"), ("reschedule", "جابه‌جایی"), ("manual_edit", "ویرایش دستی")]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE)
    appointment = models.ForeignKey(Appointment, on_delete=models.CASCADE, related_name="status_history")
    event_type = models.CharField(max_length=20, choices=EVENT_CHOICES)
    from_status = models.CharField(max_length=20, null=True, blank=True)
    to_status = models.CharField(max_length=20)
    old_start_at = models.DateTimeField(null=True, blank=True)
    new_start_at = models.DateTimeField(null=True, blank=True)
    reason = models.TextField(null=True, blank=True)
    is_policy_override = models.BooleanField(default=False)
    changed_by_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "appointment_status_history"


class GuestAccessToken(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE)
    appointment = models.ForeignKey(Appointment, on_delete=models.CASCADE, related_name="guest_tokens")
    token_hash = models.TextField(unique=True)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "guest_access_tokens"


class Transaction(models.Model):
    TYPE_CHOICES = [("deposit", "بیعانه"), ("settlement", "تسویه"), ("refund", "بازپرداخت")]
    METHOD_CHOICES = [
        ("online_gateway", "درگاه آنلاین"),
        ("cash", "نقدی"),
        ("pos_card", "کارت‌خوان"),
        ("card_to_card", "کارت به کارت"),
    ]
    STATUS_CHOICES = [
        ("pending", "در انتظار"),
        ("succeeded", "موفق"),
        ("failed", "ناموفق"),
        ("needs_action", "نیازمند پیگیری"),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    salon = models.ForeignKey(Salon, on_delete=models.CASCADE, related_name="transactions")
    appointment = models.ForeignKey(Appointment, on_delete=models.PROTECT, related_name="transactions")
    transaction_type = models.CharField(max_length=20, choices=TYPE_CHOICES)
    payment_method = models.CharField(max_length=20, choices=METHOD_CHOICES)
    amount = models.BigIntegerField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending")
    gateway_name = models.CharField(max_length=50, null=True, blank=True)
    gateway_ref_id = models.CharField(max_length=150, null=True, blank=True)
    authority_code = models.CharField(max_length=150, null=True, blank=True)
    idempotency_key = models.CharField(max_length=100)
    recorded_by_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True)
    note = models.TextField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "transactions"
        unique_together = [("salon", "idempotency_key")]

