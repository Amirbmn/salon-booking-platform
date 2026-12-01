"""سریالایزرهای اپ salons."""

from __future__ import annotations

from django.db.models import Avg, Count, Sum
from rest_framework import serializers

from salons.models import (
    CustomerNote,
    Discount,
    Resource,
    Review,
    Salon,
    SalonCustomer,
    SalonStaff,
    SalonWorkingHours,
    Service,
    ServiceCategory,
    ServiceModifier,
    ServiceResource,
    StaffService,
    StaffShift,
    StaffTimeOff,
)


class SalonWorkingHoursSerializer(serializers.ModelSerializer):
    class Meta:
        model = SalonWorkingHours
        fields = ["id", "day_of_week", "open_time", "close_time", "is_closed"]


class SalonSerializer(serializers.ModelSerializer):
    working_hours = SalonWorkingHoursSerializer(many=True, read_only=True)

    class Meta:
        model = Salon
        fields = [
            "id",
            "name",
            "slug",
            "description",
            "phone_number",
            "address",
            "logo_url",
            "timezone",
            "reminder_hours_before",
            "default_cancellation_hours",
            "default_reschedule_hours",
            "default_deposit_type",
            "default_deposit_value",
            "hold_timeout_minutes",
            "policy_version",
            "cancellation_policy_text",
            "is_active",
            "working_hours",
        ]


class ServiceCategorySerializer(serializers.ModelSerializer):
    class Meta:
        model = ServiceCategory
        fields = ["id", "name", "sort_order", "is_active"]


class ServiceModifierSerializer(serializers.ModelSerializer):
    class Meta:
        model = ServiceModifier
        fields = [
            "id",
            "service_id",
            "group_name",
            "option_name",
            "extra_duration_minutes",
            "extra_price_min",
            "extra_price_max",
            "is_active",
        ]


class ServiceSerializer(serializers.ModelSerializer):
    modifiers = ServiceModifierSerializer(many=True, read_only=True)
    resource_ids = serializers.SerializerMethodField()

    class Meta:
        model = Service
        fields = [
            "id",
            "category",
            "title",
            "description",
            "base_duration_minutes",
            "buffer_before_minutes",
            "buffer_after_minutes",
            "pricing_type",
            "base_price",
            "max_price",
            "estimation_note",
            "deposit_type",
            "deposit_value",
            "cancellation_hours_override",
            "is_active",
            "modifiers",
            "resource_ids",
        ]

    def get_resource_ids(self, obj: Service) -> list[str]:
        return [str(sr.resource_id) for sr in obj.service_resources.all()]


class ServiceResourceSerializer(serializers.ModelSerializer):
    resource_name = serializers.CharField(source="resource.name", read_only=True)

    class Meta:
        model = ServiceResource
        fields = ["id", "service_id", "resource_id", "resource_name", "required_quantity"]


class StaffServiceSerializer(serializers.ModelSerializer):
    service_title = serializers.CharField(source="service.title", read_only=True)

    class Meta:
        model = StaffService
        fields = ["id", "staff_id", "service_id", "service_title", "custom_duration_minutes", "custom_price", "is_active"]


class ResourceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Resource
        fields = ["id", "name", "resource_type", "capacity", "is_active"]


class StaffShiftSerializer(serializers.ModelSerializer):
    class Meta:
        model = StaffShift
        fields = [
            "id",
            "day_of_week",
            "start_time",
            "end_time",
            "break_start_time",
            "break_end_time",
            "is_working",
        ]


class StaffTimeOffSerializer(serializers.ModelSerializer):
    staff_name = serializers.SerializerMethodField()

    class Meta:
        model = StaffTimeOff
        fields = ["id", "staff_id", "staff_name", "block_type", "start_at", "end_at", "reason", "created_at"]

    def get_staff_name(self, obj: StaffTimeOff) -> str | None:
        return obj.staff.display_name if obj.staff_id else None


class SalonStaffSerializer(serializers.ModelSerializer):
    shifts = StaffShiftSerializer(many=True, read_only=True)
    service_ids = serializers.SerializerMethodField()
    rating = serializers.SerializerMethodField()
    review_count = serializers.SerializerMethodField()

    class Meta:
        model = SalonStaff
        fields = [
            "id",
            "user_id",
            "role",
            "display_name",
            "bio",
            "specialties",
            "avatar_url",
            "permissions",
            "is_bookable",
            "is_active",
            "shifts",
            "service_ids",
            "rating",
            "review_count",
        ]

    def get_service_ids(self, obj: SalonStaff) -> list[str]:
        return [str(ss.service_id) for ss in obj.staff_services.filter(is_active=True)]

    def get_rating(self, obj: SalonStaff) -> float:
        agg = obj.reviews.filter(status="published").aggregate(avg=Avg("rating"))
        return round(float(agg["avg"]), 2) if agg["avg"] is not None else 5.0

    def get_review_count(self, obj: SalonStaff) -> int:
        return obj.reviews.filter(status="published").count()


class CustomerNoteSerializer(serializers.ModelSerializer):
    author_name = serializers.CharField(source="author_staff.display_name", read_only=True)

    class Meta:
        model = CustomerNote
        fields = ["id", "salon_customer_id", "author_staff_id", "author_name", "visibility", "content", "created_at"]


class SalonCustomerSerializer(serializers.ModelSerializer):
    notes = serializers.SerializerMethodField()
    visits = serializers.SerializerMethodField()
    total_spent = serializers.SerializerMethodField()

    class Meta:
        model = SalonCustomer
        fields = [
            "id",
            "user_id",
            "full_name",
            "phone_number",
            "marketing_opt_in",
            "preferences",
            "data_deletion_requested_at",
            "is_blocked",
            "created_at",
            "notes",
            "visits",
            "total_spent",
        ]

    def get_notes(self, obj: SalonCustomer) -> list[dict]:
        qs = obj.notes.select_related("author_staff").order_by("-created_at")
        if self.context.get("hide_manager_notes"):
            qs = qs.filter(visibility="assigned_staff")
        return CustomerNoteSerializer(qs, many=True).data

    def get_visits(self, obj: SalonCustomer) -> int:
        return obj.appointments.exclude(status__in=("cancelled", "no_show")).count()

    def get_total_spent(self, obj: SalonCustomer) -> int:
        agg = obj.appointments.filter(status="completed").aggregate(s=Sum("final_service_amount"))
        return int(agg["s"] or 0)


class DiscountSerializer(serializers.ModelSerializer):
    class Meta:
        model = Discount
        fields = [
            "id",
            "code",
            "title",
            "discount_type",
            "discount_value",
            "max_discount_amount",
            "min_order_amount",
            "starts_at",
            "ends_at",
            "usage_limit",
            "used_count",
            "applicable_service",
            "applicable_customer",
            "is_active",
        ]


class ReviewSerializer(serializers.ModelSerializer):
    customer_name = serializers.CharField(source="salon_customer.full_name", read_only=True)
    staff_name = serializers.CharField(source="staff.display_name", read_only=True)
    service_name = serializers.CharField(source="service.title", read_only=True)

    class Meta:
        model = Review
        fields = [
            "id",
            "appointment_id",
            "appointment_service_id",
            "salon_customer_id",
            "customer_name",
            "staff_id",
            "staff_name",
            "service_id",
            "service_name",
            "rating",
            "comment",
            "status",
            "flagged_reason",
            "manager_reply",
            "replied_at",
            "created_at",
        ]

