"""سریالایزرهای اپ bookings."""

from __future__ import annotations

from rest_framework import serializers


class BookingServiceItemSerializer(serializers.Serializer):
    service_id = serializers.UUIDField()
    staff_id = serializers.UUIDField(required=False, allow_null=True)
    modifier_ids = serializers.ListField(child=serializers.UUIDField(), required=False, default=list)


class CreateOnlineBookingSerializer(serializers.Serializer):
    start_at = serializers.DateTimeField()
    services = BookingServiceItemSerializer(many=True, min_length=1)
    customer_full_name = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=150)
    customer_phone = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    customer_note = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=1000)
    discount_code = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=50)
    accepted_policy = serializers.BooleanField(default=False)
    idempotency_key = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=100)


class CreateWalkInBookingSerializer(serializers.Serializer):
    start_at = serializers.DateTimeField()
    services = BookingServiceItemSerializer(many=True, min_length=1)
    booking_channel = serializers.ChoiceField(choices=["phone", "walk_in"], default="walk_in")
    customer_full_name = serializers.CharField(min_length=2, max_length=150)
    customer_phone = serializers.CharField()
    customer_note = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=1000)
    discount_code = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=50)
    confirm_immediately = serializers.BooleanField(default=True)
    idempotency_key = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=100)


class CancelAppointmentSerializer(serializers.Serializer):
    reason = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=500)
    is_policy_override = serializers.BooleanField(default=False)
    guest_token = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    auto_rearrange = serializers.BooleanField(default=True)


class RescheduleAppointmentSerializer(serializers.Serializer):
    new_start_at = serializers.DateTimeField()
    staff_id = serializers.UUIDField(required=False, allow_null=True)
    reason = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=500)
    is_policy_override = serializers.BooleanField(default=False)
    guest_token = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    auto_rearrange = serializers.BooleanField(default=True)


class UpdateStatusSerializer(serializers.Serializer):
    to_status = serializers.ChoiceField(choices=["confirmed", "in_progress", "completed", "cancelled", "no_show"])
    reason = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=500)
    actual_start_at = serializers.DateTimeField(required=False, allow_null=True)
    actual_end_at = serializers.DateTimeField(required=False, allow_null=True)
    actual_duration_minutes = serializers.IntegerField(required=False, allow_null=True, min_value=1, max_value=1440)
    technical_note = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=2000)
    final_price = serializers.IntegerField(required=False, allow_null=True, min_value=0)
    final_service_amount = serializers.IntegerField(required=False, allow_null=True, min_value=0)
    appointment_service_id = serializers.UUIDField(required=False, allow_null=True)


class PaymentInitiateSerializer(serializers.Serializer):
    guest_token = serializers.CharField(required=False, allow_null=True, allow_blank=True)
    amount = serializers.IntegerField(required=False, allow_null=True, min_value=1)
    idempotency_key = serializers.CharField(required=False, allow_null=True, allow_blank=True, max_length=100)


class PaymentVerifySerializer(serializers.Serializer):
    authority_code = serializers.CharField(max_length=150)
    success = serializers.BooleanField(default=True)
    guest_token = serializers.CharField(required=False, allow_null=True, allow_blank=True)

