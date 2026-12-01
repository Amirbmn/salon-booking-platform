"""ویوهای DRF برای مدیریت سالن، خدمات، منابع، کارکنان، مشتریان، تخفیف‌ها، نظرات و گزارش‌ها."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import jdatetime
from django.db import IntegrityError, transaction
from django.db.models import Sum
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import AuditLog, User
from accounts.permissions import get_active_salon_or_404, require_staff_role
from bookings.models import Appointment, AppointmentService, Transaction
from common.exceptions import ConflictError, DomainValidationError, ForbiddenError, NotFoundError
from common.jalali import PERSIAN_MONTHS, local_day_bounds_utc, python_weekday_to_salon_dow
from common.responses import api_ok, error_response
from common.validators import normalize_iran_phone
from salons.models import (
    CustomerNote,
    Discount,
    OperationalNotification,
    Resource,
    Review,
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
from salons.serializers import (
    DiscountSerializer,
    ResourceSerializer,
    ReviewSerializer,
    SalonCustomerSerializer,
    SalonSerializer,
    SalonStaffSerializer,
    ServiceCategorySerializer,
    ServiceModifierSerializer,
    ServiceResourceSerializer,
    ServiceSerializer,
    StaffServiceSerializer,
    StaffTimeOffSerializer,
)


class SalonDetailView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        return api_ok(request, data=SalonSerializer(salon).data)

    def put(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        ser = SalonSerializer(salon, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return api_ok(request, data=ser.data, message="مشخصات سالن به‌روزرسانی شد.")


class SalonWorkingHoursView(APIView):
    permission_classes = [IsAuthenticated]

    def put(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        items = request.data.get("working_hours", [])
        for item in items:
            dow = item.get("day_of_week", item.get("weekday"))
            if dow is None:
                continue
            SalonWorkingHours.objects.update_or_create(
                salon=salon,
                day_of_week=dow,
                defaults={
                    "open_time": item.get("open_time") or item.get("openTime"),
                    "close_time": item.get("close_time") or item.get("closeTime"),
                    "is_closed": bool(item.get("is_closed", item.get("isClosed", False))),
                },
            )
        return api_ok(request, data=SalonSerializer(salon).data, message="ساعات کاری سالن ذخیره شد.")


class ServiceCategoryListCreateView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        cats = ServiceCategory.objects.filter(salon=salon).order_by("sort_order", "name")
        return api_ok(request, data=ServiceCategorySerializer(cats, many=True).data)

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        ser = ServiceCategorySerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        obj = ser.save(salon=salon)
        return api_ok(request, data=ServiceCategorySerializer(obj).data, status_code=201)


class ServiceCategoryDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def put(self, request: Request, slug: str, cat_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        obj = ServiceCategory.objects.filter(salon=salon, id=cat_id).first()
        if not obj:
            raise NotFoundError("دسته‌بندی یافت نشد.")
        ser = ServiceCategorySerializer(obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return api_ok(request, data=ser.data)


def _sync_service_resources(salon, service: Service, resource_items) -> None:
    ServiceResource.objects.filter(salon=salon, service=service).delete()
    for item in resource_items:
        if isinstance(item, dict):
            res_id = item.get("resource_id")
            qty = max(1, int(item.get("required_quantity", 1)))
        else:
            res_id = item
            qty = 1
        res = Resource.objects.filter(salon=salon, id=res_id).first()
        if not res:
            raise NotFoundError("منبع مشترک مشخص‌شده یافت نشد.")
        ServiceResource.objects.create(salon=salon, service=service, resource=res, required_quantity=qty)


def _sync_staff_services(salon, staff: SalonStaff, service_items) -> None:
    StaffService.objects.filter(salon=salon, staff=staff).delete()
    for item in service_items:
        if isinstance(item, dict):
            sid = item.get("service_id")
            custom_dur = item.get("custom_duration_minutes")
            custom_price = item.get("custom_price")
            is_active = bool(item.get("is_active", True))
        else:
            sid = item
            custom_dur = None
            custom_price = None
            is_active = True
        srv = Service.objects.filter(salon=salon, id=sid).first()
        if not srv:
            raise NotFoundError("خدمت مشخص‌شده یافت نشد.")
        StaffService.objects.create(
            salon=salon,
            staff=staff,
            service=srv,
            custom_duration_minutes=custom_dur,
            custom_price=custom_price,
            is_active=is_active,
        )


class ServiceListCreateView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        qs = (
            Service.objects.filter(salon=salon)
            .prefetch_related("modifiers", "service_resources")
            .order_by("title")
        )
        if request.query_params.get("active_only") == "true":
            qs = qs.filter(is_active=True)
        return api_ok(request, data=ServiceSerializer(qs, many=True).data)

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        ser = ServiceSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        with transaction.atomic():
            obj = ser.save(salon=salon)
            if "resource_ids" in request.data and isinstance(request.data["resource_ids"], list):
                _sync_service_resources(salon, obj, request.data["resource_ids"])
            if "modifiers" in request.data and isinstance(request.data["modifiers"], list):
                for m in request.data["modifiers"]:
                    m_ser = ServiceModifierSerializer(data=m)
                    m_ser.is_valid(raise_exception=True)
                    m_ser.save(salon=salon, service=obj)
        obj = Service.objects.prefetch_related("modifiers", "service_resources").get(id=obj.id)
        return api_ok(request, data=ServiceSerializer(obj).data, status_code=201)


class ServiceDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def put(self, request: Request, slug: str, service_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        obj = Service.objects.filter(salon=salon, id=service_id).first()
        if not obj:
            raise NotFoundError("خدمت یافت نشد.")
        ser = ServiceSerializer(obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        with transaction.atomic():
            ser.save()
            if "resource_ids" in request.data and isinstance(request.data["resource_ids"], list):
                _sync_service_resources(salon, obj, request.data["resource_ids"])
        obj = Service.objects.prefetch_related("modifiers", "service_resources").get(id=obj.id)
        return api_ok(request, data=ServiceSerializer(obj).data)


class ServiceModifierListCreateView(APIView):
    def get(self, request: Request, slug: str, service_id: str):
        salon = get_active_salon_or_404(slug)
        srv = Service.objects.filter(salon=salon, id=service_id).first()
        if not srv:
            raise NotFoundError("خدمت یافت نشد.")
        qs = ServiceModifier.objects.filter(salon=salon, service=srv).order_by("group_name", "option_name")
        return api_ok(request, data=ServiceModifierSerializer(qs, many=True).data)

    def post(self, request: Request, slug: str, service_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        srv = Service.objects.filter(salon=salon, id=service_id).first()
        if not srv:
            raise NotFoundError("خدمت یافت نشد.")
        ser = ServiceModifierSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            obj = ser.save(salon=salon, service=srv)
        except IntegrityError as exc:
            raise ConflictError("این عامل تغییر برای خدمت قبلاً ثبت شده است.") from exc
        return api_ok(request, data=ServiceModifierSerializer(obj).data, status_code=201)


class ServiceModifierDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def put(self, request: Request, slug: str, service_id: str, modifier_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        obj = ServiceModifier.objects.filter(salon=salon, service_id=service_id, id=modifier_id).first()
        if not obj:
            raise NotFoundError("عامل تغییر یافت نشد.")
        ser = ServiceModifierSerializer(obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return api_ok(request, data=ser.data)

    def delete(self, request: Request, slug: str, service_id: str, modifier_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        deleted, _ = ServiceModifier.objects.filter(salon=salon, service_id=service_id, id=modifier_id).delete()
        if not deleted:
            raise NotFoundError("عامل تغییر یافت نشد.")
        return api_ok(request, data=None, message="عامل تغییر حذف شد.")


class ServiceResourceSyncView(APIView):
    def get(self, request: Request, slug: str, service_id: str):
        salon = get_active_salon_or_404(slug)
        srv = Service.objects.filter(salon=salon, id=service_id).first()
        if not srv:
            raise NotFoundError("خدمت یافت نشد.")
        qs = ServiceResource.objects.filter(salon=salon, service=srv).select_related("resource")
        return api_ok(request, data=ServiceResourceSerializer(qs, many=True).data)

    def put(self, request: Request, slug: str, service_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        srv = Service.objects.filter(salon=salon, id=service_id).first()
        if not srv:
            raise NotFoundError("خدمت یافت نشد.")
        items = request.data.get("resources", request.data.get("resource_ids", []))
        if not isinstance(items, list):
            raise DomainValidationError("لیست منابع نامعتبر است.")
        with transaction.atomic():
            _sync_service_resources(salon, srv, items)
        qs = ServiceResource.objects.filter(salon=salon, service=srv).select_related("resource")
        return api_ok(request, data=ServiceResourceSerializer(qs, many=True).data, message="منابع خدمت به‌روزرسانی شد.")


class ServiceToggleActiveView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, slug: str, service_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        obj = Service.objects.filter(salon=salon, id=service_id).first()
        if not obj:
            raise NotFoundError("خدمت یافت نشد.")
        obj.is_active = bool(request.data.get("is_active", not obj.is_active))
        obj.save(update_fields=["is_active", "updated_at"])
        return api_ok(request, data=ServiceSerializer(obj).data)


class ResourceListCreateView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        qs = Resource.objects.filter(salon=salon).order_by("name")
        return api_ok(request, data=ResourceSerializer(qs, many=True).data)

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        ser = ResourceSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        obj = ser.save(salon=salon)
        return api_ok(request, data=ResourceSerializer(obj).data, status_code=201)


class ResourceDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def put(self, request: Request, slug: str, resource_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        obj = Resource.objects.filter(salon=salon, id=resource_id).first()
        if not obj:
            raise NotFoundError("منبع یافت نشد.")
        ser = ResourceSerializer(obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return api_ok(request, data=ser.data)


class StaffListCreateView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        qs = (
            SalonStaff.objects.filter(salon=salon)
            .prefetch_related("shifts", "staff_services", "reviews")
            .order_by("display_name")
        )
        return api_ok(request, data=SalonStaffSerializer(qs, many=True).data)

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        phone = normalize_iran_phone(request.data.get("phone_number", ""))
        display_name = (request.data.get("display_name") or "").strip()
        if not display_name:
            raise DomainValidationError("نام نمایشی همکار الزامی است.")
        username = (request.data.get("username") or "").strip() or None
        raw_password = request.data.get("password")

        user = User.objects.filter(phone_number=phone).first()
        if not user:
            if username and User.objects.filter(username__iexact=username).exists():
                raise ConflictError("این نام کاربری قبلاً ثبت شده است.", code="USERNAME_EXISTS")
            user = User.objects.create_user(
                phone_number=phone,
                full_name=display_name,
                username=username,
                password=raw_password or None,
                is_phone_verified=True,
            )
        if SalonStaff.objects.filter(salon=salon, user=user).exists():
            raise ConflictError("این کاربر قبلاً به‌عنوان همکار در این سالن ثبت شده است.")

        with transaction.atomic():
            staff = SalonStaff.objects.create(
                salon=salon,
                user=user,
                role=request.data.get("role", "stylist"),
                display_name=display_name,
                bio=request.data.get("bio"),
                specialties=request.data.get("specialties", []),
                permissions=request.data.get("permissions", {}),
                is_bookable=bool(request.data.get("is_bookable", True)),
            )
            if "service_ids" in request.data and isinstance(request.data["service_ids"], list):
                _sync_staff_services(salon, staff, request.data["service_ids"])
        staff = SalonStaff.objects.prefetch_related("shifts", "staff_services", "reviews").get(id=staff.id)
        return api_ok(request, data=SalonStaffSerializer(staff).data, status_code=201)


class StaffDetailView(APIView):
    def get(self, request: Request, slug: str, staff_id: str):
        salon = get_active_salon_or_404(slug)
        obj = (
            SalonStaff.objects.filter(salon=salon, id=staff_id)
            .prefetch_related("shifts", "staff_services", "reviews")
            .first()
        )
        if not obj:
            raise NotFoundError("آرایشگر یا همکار یافت نشد.")
        return api_ok(request, data=SalonStaffSerializer(obj).data)

    def put(self, request: Request, slug: str, staff_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        obj = SalonStaff.objects.filter(salon=salon, id=staff_id).first()
        if not obj:
            raise NotFoundError("آرایشگر یا همکار یافت نشد.")
        ser = SalonStaffSerializer(obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        with transaction.atomic():
            ser.save()
            if "service_ids" in request.data and isinstance(request.data["service_ids"], list):
                _sync_staff_services(salon, obj, request.data["service_ids"])
        obj = SalonStaff.objects.prefetch_related("shifts", "staff_services", "reviews").get(id=obj.id)
        return api_ok(request, data=SalonStaffSerializer(obj).data)


class StaffServiceSyncView(APIView):
    def get(self, request: Request, slug: str, staff_id: str):
        salon = get_active_salon_or_404(slug)
        staff = SalonStaff.objects.filter(salon=salon, id=staff_id).first()
        if not staff:
            raise NotFoundError("همکار یافت نشد.")
        qs = StaffService.objects.filter(salon=salon, staff=staff).select_related("service")
        return api_ok(request, data=StaffServiceSerializer(qs, many=True).data)

    def put(self, request: Request, slug: str, staff_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        staff = SalonStaff.objects.filter(salon=salon, id=staff_id).first()
        if not staff:
            raise NotFoundError("همکار یافت نشد.")
        items = request.data.get("services", request.data.get("service_ids", []))
        if not isinstance(items, list):
            raise DomainValidationError("لیست خدمات همکار نامعتبر است.")
        with transaction.atomic():
            _sync_staff_services(salon, staff, items)
        qs = StaffService.objects.filter(salon=salon, staff=staff).select_related("service")
        return api_ok(request, data=StaffServiceSerializer(qs, many=True).data, message="خدمات مجاز همکار ذخیره شد.")


class StaffToggleActiveView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, slug: str, staff_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        obj = SalonStaff.objects.filter(salon=salon, id=staff_id).first()
        if not obj:
            raise NotFoundError("همکار یافت نشد.")
        obj.is_active = bool(request.data.get("is_active", not obj.is_active))
        obj.save(update_fields=["is_active", "updated_at"])
        return api_ok(request, data=SalonStaffSerializer(obj).data)


class StaffShiftsUpdateView(APIView):
    permission_classes = [IsAuthenticated]

    def put(self, request: Request, slug: str, staff_id: str):
        salon = get_active_salon_or_404(slug)
        membership = require_staff_role(salon, request.user, ("manager", "stylist"))
        staff = SalonStaff.objects.filter(salon=salon, id=staff_id).first()
        if not staff:
            raise NotFoundError("همکار یافت نشد.")
        if membership.role == "stylist" and membership.id != staff.id:
            raise ForbiddenError("آرایشگر فقط می‌تواند برنامه حضور و شیفت خود را اعلام کند.")
        items = request.data.get("working_hours", [])
        for item in items:
            dow = item.get("day_of_week", item.get("weekday"))
            if dow is None:
                continue
            StaffShift.objects.update_or_create(
                salon=salon,
                staff=staff,
                day_of_week=dow,
                defaults={
                    "start_time": item.get("start_time") or item.get("start"),
                    "end_time": item.get("end_time") or item.get("end"),
                    "break_start_time": item.get("break_start_time") or item.get("breakStart"),
                    "break_end_time": item.get("break_end_time") or item.get("breakEnd"),
                    "is_working": not bool(item.get("off", False)) if "off" in item else bool(item.get("is_working", True)),
                },
            )
        staff = SalonStaff.objects.prefetch_related("shifts", "staff_services", "reviews").get(id=staff.id)
        return api_ok(request, data=SalonStaffSerializer(staff).data, message="شیفت کاری ثبت شد.")


class TimeOffCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        membership = require_staff_role(salon, request.user, ("manager", "stylist", "receptionist"))
        qs = StaffTimeOff.objects.filter(salon=salon).select_related("staff").order_by("-start_at")
        if membership.role == "stylist":
            qs = qs.filter(staff=membership)
        else:
            staff_id = request.query_params.get("staff_id")
            if staff_id:
                qs = qs.filter(staff_id=staff_id)
        return api_ok(request, data=StaffTimeOffSerializer(qs, many=True).data)

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        membership = require_staff_role(salon, request.user, ("manager", "stylist"))
        ser = StaffTimeOffSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        raw_staff_id = request.data.get("staff_id")
        if membership.role == "stylist":
            # آرایشگر فقط مجاز به ثبت مرخصی برای خودش است و نمی‌تواند بلوک کل سالن یا همکار دیگر ثبت کند
            if "staff_id" in request.data and (raw_staff_id is None or str(raw_staff_id) != str(membership.id)):
                raise ForbiddenError("آرایشگر فقط مجاز به ثبت مرخصی برای حساب خود است.")
            staff = membership
            if ser.validated_data["block_type"] == "holiday":
                raise ForbiddenError("ثبت تعطیلی کل سالن فقط توسط مدیر مجاز است.")
        else:
            staff = SalonStaff.objects.filter(salon=salon, id=raw_staff_id).first() if raw_staff_id else None
            if raw_staff_id and not staff:
                raise NotFoundError("همکار مشخص‌شده یافت نشد.")

        obj = StaffTimeOff.objects.create(
            salon=salon,
            staff=staff,
            block_type=ser.validated_data["block_type"],
            start_at=ser.validated_data["start_at"],
            end_at=ser.validated_data["end_at"],
            reason=ser.validated_data.get("reason"),
            created_by_user=request.user,
        )
        return api_ok(request, data=StaffTimeOffSerializer(obj).data, status_code=201)


class TimeOffDeleteView(APIView):
    permission_classes = [IsAuthenticated]

    def delete(self, request: Request, slug: str, timeoff_id: str):
        salon = get_active_salon_or_404(slug)
        membership = require_staff_role(salon, request.user, ("manager", "stylist"))
        obj = StaffTimeOff.objects.filter(salon=salon, id=timeoff_id).first()
        if not obj:
            raise NotFoundError("مرخصی یا بلوک یافت نشد.")
        if membership.role == "stylist" and obj.staff_id != membership.id:
            raise ForbiddenError("آرایشگر فقط مجاز به حذف مرخصی‌های خود است.")
        obj.delete()
        return api_ok(request, data=None, message="حذف با موفقیت انجام شد.")


def _get_or_create_my_customer(salon, user: User) -> SalonCustomer:
    cust = SalonCustomer.objects.filter(salon=salon, user=user).first()
    if not cust:
        cust = SalonCustomer.objects.filter(salon=salon, phone_number=user.phone_number).first()
        if cust:
            if not cust.user_id:
                cust.user = user
                cust.save(update_fields=["user", "updated_at"])
        else:
            cust = SalonCustomer.objects.create(
                salon=salon,
                user=user,
                full_name=user.full_name,
                phone_number=user.phone_number,
                marketing_opt_in=user.marketing_opt_in,
            )
    return cust


class MyCustomerProfileView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        cust = _get_or_create_my_customer(salon, request.user)
        return api_ok(request, data=SalonCustomerSerializer(cust, context={"hide_manager_notes": True}).data)

    def patch(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        cust = _get_or_create_my_customer(salon, request.user)
        updated_fields: list[str] = []
        if "full_name" in request.data and request.data["full_name"]:
            cust.full_name = str(request.data["full_name"]).strip()
            request.user.full_name = cust.full_name
            request.user.save(update_fields=["full_name", "updated_at"])
            updated_fields.append("full_name")
        if "marketing_opt_in" in request.data:
            opt = bool(request.data["marketing_opt_in"])
            cust.marketing_opt_in = opt
            cust.marketing_opt_in_updated_at = datetime.now(timezone.utc)
            request.user.marketing_opt_in = opt
            request.user.save(update_fields=["marketing_opt_in", "updated_at"])
            updated_fields.extend(["marketing_opt_in", "marketing_opt_in_updated_at"])
        if "preferences" in request.data and isinstance(request.data["preferences"], dict):
            cust.preferences = request.data["preferences"]
            updated_fields.append("preferences")
        if updated_fields:
            cust.save(update_fields=[*updated_fields, "updated_at"])
        return api_ok(request, data=SalonCustomerSerializer(cust, context={"hide_manager_notes": True}).data, message="پروفایل با موفقیت ذخیره شد.")


class MyCustomerDeletionRequestView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        cust = _get_or_create_my_customer(salon, request.user)
        cust.data_deletion_requested_at = datetime.now(timezone.utc)
        cust.save(update_fields=["data_deletion_requested_at", "updated_at"])
        return api_ok(
            request,
            data=SalonCustomerSerializer(cust, context={"hide_manager_notes": True}).data,
            message="درخواست حذف داده ثبت شد.",
        )


class CustomerListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager", "receptionist"))
        qs = SalonCustomer.objects.filter(salon=salon).prefetch_related("notes__author_staff").order_by("-created_at")
        return api_ok(request, data=SalonCustomerSerializer(qs, many=True).data)


class CustomerDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, slug: str, customer_id: str):
        salon = get_active_salon_or_404(slug)
        cust = SalonCustomer.objects.filter(salon=salon, id=customer_id).prefetch_related("notes__author_staff").first()
        if not cust:
            raise NotFoundError("مشتری یافت نشد.")
        hide_mgr = False
        if cust.user_id != request.user.id:
            membership = require_staff_role(salon, request.user, ("manager", "receptionist", "stylist"))
            hide_mgr = membership.role != "manager"
        else:
            hide_mgr = True
        return api_ok(request, data=SalonCustomerSerializer(cust, context={"hide_manager_notes": hide_mgr}).data)

    def patch(self, request: Request, slug: str, customer_id: str):
        salon = get_active_salon_or_404(slug)
        cust = SalonCustomer.objects.filter(salon=salon, id=customer_id).first()
        if not cust:
            raise NotFoundError("مشتری یافت نشد.")
        if cust.user_id != request.user.id:
            require_staff_role(salon, request.user, ("manager", "receptionist"))
        ser = SalonCustomerSerializer(cust, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return api_ok(request, data=ser.data)


class CustomerNoteCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, slug: str, customer_id: str):
        salon = get_active_salon_or_404(slug)
        staff = require_staff_role(salon, request.user, ("manager", "stylist", "receptionist"))
        cust = SalonCustomer.objects.filter(salon=salon, id=customer_id).first()
        if not cust:
            raise NotFoundError("مشتری یافت نشد.")
        content = (request.data.get("content") or "").strip()
        if not content:
            raise DomainValidationError("متن یادداشت الزامی است.")
        note = CustomerNote.objects.create(
            salon=salon,
            salon_customer=cust,
            author_staff=staff,
            visibility=request.data.get("visibility", "assigned_staff"),
            content=content,
        )
        return api_ok(
            request,
            data={"id": str(note.id), "visibility": note.visibility, "content": note.content},
            status_code=201,
        )


class CustomerBlockView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, slug: str, customer_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        cust = SalonCustomer.objects.filter(salon=salon, id=customer_id).first()
        if not cust:
            raise NotFoundError("مشتری یافت نشد.")
        cust.is_blocked = bool(request.data.get("is_blocked", True))
        cust.save(update_fields=["is_blocked", "updated_at"])
        return api_ok(request, data=SalonCustomerSerializer(cust).data)


class CustomerDeletionRequestView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, slug: str, customer_id: str):
        salon = get_active_salon_or_404(slug)
        cust = SalonCustomer.objects.filter(salon=salon, id=customer_id).first()
        if not cust:
            raise NotFoundError("مشتری یافت نشد.")
        if cust.user_id != request.user.id:
            require_staff_role(salon, request.user, ("manager",))
        cust.data_deletion_requested_at = datetime.now(timezone.utc)
        cust.save(update_fields=["data_deletion_requested_at", "updated_at"])
        return api_ok(request, data=SalonCustomerSerializer(cust).data, message="درخواست حذف داده ثبت شد.")


class DiscountListCreateView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        is_staff = False
        if request.user and request.user.is_authenticated:
            is_staff = SalonStaff.objects.filter(
                salon=salon,
                user=request.user,
                is_active=True,
                role__in=("manager", "receptionist"),
            ).exists()
        if is_staff and request.query_params.get("public") != "true":
            qs = Discount.objects.filter(salon=salon).order_by("-created_at")
            return api_ok(request, data=DiscountSerializer(qs, many=True).data)
        now = datetime.now(timezone.utc)
        qs = Discount.objects.filter(
            salon=salon,
            is_active=True,
            applicable_customer__isnull=True,
            starts_at__lte=now,
            ends_at__gte=now,
        ).order_by("-created_at")
        return api_ok(request, data=DiscountSerializer(qs, many=True).data)

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        ser = DiscountSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        obj = ser.save(salon=salon)
        return api_ok(request, data=DiscountSerializer(obj).data, status_code=201)


class DiscountDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def put(self, request: Request, slug: str, discount_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        obj = Discount.objects.filter(salon=salon, id=discount_id).first()
        if not obj:
            raise NotFoundError("کد تخفیف یافت نشد.")
        ser = DiscountSerializer(obj, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return api_ok(request, data=ser.data)


class DiscountToggleActiveView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, slug: str, discount_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        obj = Discount.objects.filter(salon=salon, id=discount_id).first()
        if not obj:
            raise NotFoundError("کد تخفیف یافت نشد.")
        obj.is_active = bool(request.data.get("is_active", not obj.is_active))
        obj.save(update_fields=["is_active"])
        return api_ok(request, data=DiscountSerializer(obj).data)


class DiscountValidateView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        code = (request.query_params.get("code") or "").strip().upper()
        disc = Discount.objects.filter(salon=salon, code__iexact=code, is_active=True).first()
        now = datetime.now(timezone.utc)
        if not disc or now < disc.starts_at or now > disc.ends_at:
            raise DomainValidationError("کد تخفیف معتبر نیست یا منقضی شده است.")
        if disc.usage_limit is not None and disc.used_count >= disc.usage_limit:
            raise DomainValidationError("سقف استفاده از این کد تخفیف تکمیل شده است.")
        return api_ok(request, data=DiscountSerializer(disc).data)


class ReviewListCreateView(APIView):
    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        qs = (
            Review.objects.filter(salon=salon)
            .select_related("salon_customer", "staff", "service")
            .order_by("-created_at")
        )
        status_filter = request.query_params.get("status")
        if status_filter and status_filter != "all":
            qs = qs.filter(status=status_filter)
        staff_id = request.query_params.get("staff_id")
        if staff_id:
            qs = qs.filter(staff_id=staff_id)
        service_id = request.query_params.get("service_id")
        if service_id:
            qs = qs.filter(service_id=service_id)
        customer_id = request.query_params.get("customer_id")
        if customer_id:
            qs = qs.filter(salon_customer_id=customer_id)
        return api_ok(request, data=ReviewSerializer(qs, many=True).data)

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        if not request.user or not request.user.is_authenticated:
            raise ForbiddenError("برای ثبت نظر باید وارد حساب کاربری شوید.")
        app_id = request.data.get("appointment_id")
        app = Appointment.objects.filter(salon=salon, id=app_id).prefetch_related("services").first()
        if not app:
            raise NotFoundError("نوبت یافت نشد.")
        if app.salon_customer.user_id != request.user.id:
            raise ForbiddenError("فقط مشتری صاحب نوبت می‌تواند نظر ثبت کند.")
        if app.status != "completed":
            raise DomainValidationError("ثبت نظر فقط پس از انجام‌شده بودن نوبت مجاز است.")

        aps_id = request.data.get("appointment_service_id")
        if aps_id:
            target_srv = app.services.filter(id=aps_id).first()
            if not target_srv:
                raise NotFoundError("خدمت مشخص‌شده در این نوبت یافت نشد.")
        else:
            target_srv = app.services.order_by("sequence_order").first()

        if not target_srv:
            raise DomainValidationError("خدمتی برای این نوبت ثبت نشده است.")
        if Review.objects.filter(appointment_service=target_srv, salon_customer=app.salon_customer).exists():
            raise DomainValidationError("شما قبلاً برای این خدمت نظر ثبت کرده‌اید.")
        rating = int(request.data.get("rating", 5))
        if rating < 1 or rating > 5:
            raise DomainValidationError("امتیاز باید بین ۱ تا ۵ باشد.")
        rev = Review.objects.create(
            salon=salon,
            appointment=app,
            appointment_service=target_srv,
            salon_customer=app.salon_customer,
            staff=target_srv.staff,
            service=target_srv.service,
            rating=rating,
            comment=request.data.get("comment"),
        )
        return api_ok(request, data=ReviewSerializer(rev).data, status_code=201)


class ReviewDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request: Request, slug: str, review_id: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        rev = Review.objects.filter(salon=salon, id=review_id).first()
        if not rev:
            raise NotFoundError("نظر یافت نشد.")
        if "status" in request.data:
            rev.status = request.data["status"]
        if "flagged_reason" in request.data:
            rev.flagged_reason = request.data["flagged_reason"]
        if "manager_reply" in request.data:
            rev.manager_reply = request.data["manager_reply"]
            rev.replied_by_user = request.user
            rev.replied_at = datetime.now(timezone.utc)
        rev.save()
        return api_ok(request, data=ReviewSerializer(rev).data)


class DashboardReportView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager", "receptionist"), required_permission="can_view_reports")
        range_param = request.query_params.get("range", "week")
        days = 1 if range_param == "today" else 7 if range_param == "week" else 30
        tz = ZoneInfo(salon.timezone)
        now = datetime.now(timezone.utc)
        now_local = now.astimezone(tz)
        today_local = now_local.date()
        range_start_local = today_local if days == 1 else (today_local - timedelta(days=days - 1))
        range_start, _ = local_day_bounds_utc(range_start_local, salon.timezone)
        today_start, today_end = local_day_bounds_utc(today_local, salon.timezone)

        apps = Appointment.objects.filter(salon=salon, start_at__gte=range_start).prefetch_related("services")
        today_apps = Appointment.objects.filter(salon=salon, start_at__gte=today_start, start_at__lt=today_end).exclude(status="cancelled")

        realized_tx = (
            Transaction.objects.filter(
                salon=salon,
                status="succeeded",
                transaction_type__in=("deposit", "settlement"),
                created_at__gte=range_start,
            ).aggregate(total=Sum("amount"))["total"]
            or 0
        )
        refunded_tx = (
            Transaction.objects.filter(
                salon=salon,
                status="succeeded",
                transaction_type="refund",
                created_at__gte=range_start,
            ).aggregate(total=Sum("amount"))["total"]
            or 0
        )
        realized = max(0, realized_tx - refunded_tx)

        today_in = (
            Transaction.objects.filter(
                salon=salon,
                status="succeeded",
                transaction_type__in=("deposit", "settlement"),
                created_at__gte=today_start,
                created_at__lt=today_end,
            ).aggregate(total=Sum("amount"))["total"]
            or 0
        )
        today_out = (
            Transaction.objects.filter(
                salon=salon,
                status="succeeded",
                transaction_type="refund",
                created_at__gte=today_start,
                created_at__lt=today_end,
            ).aggregate(total=Sum("amount"))["total"]
            or 0
        )
        today_realized = max(0, today_in - today_out)

        upcoming_val = (
            Appointment.objects.filter(
                salon=salon,
                start_at__gte=now,
                status__in=("pending", "confirmed", "in_progress"),
            ).aggregate(total=Sum("booked_total_amount"))["total"]
            or 0
        )

        # روند روزانه درآمد واقعی در برابر رزروهای ثبت‌شده
        chart_days = 14 if range_param == "month" else 7
        revenue_by_day = []
        for i in range(chart_days):
            d = today_local - timedelta(days=(chart_days - 1 - i))
            d_s, d_e = local_day_bounds_utc(d, salon.timezone)
            j_d = jdatetime.date.fromgregorian(date=d)
            label = f"{j_d.day} {PERSIAN_MONTHS[j_d.month - 1]}"
            day_realized_in = (
                Transaction.objects.filter(
                    salon=salon,
                    status="succeeded",
                    transaction_type__in=("deposit", "settlement"),
                    paid_at__gte=d_s,
                    paid_at__lt=d_e,
                ).aggregate(t=Sum("amount"))["t"]
                or 0
            )
            day_realized_out = (
                Transaction.objects.filter(
                    salon=salon,
                    status="succeeded",
                    transaction_type="refund",
                    paid_at__gte=d_s,
                    paid_at__lt=d_e,
                ).aggregate(t=Sum("amount"))["t"]
                or 0
            )
            day_booked = (
                Appointment.objects.filter(
                    salon=salon,
                    start_at__gte=d_s,
                    start_at__lt=d_e,
                    status__in=("pending", "confirmed", "in_progress"),
                ).aggregate(t=Sum("booked_total_amount"))["t"]
                or 0
            )
            revenue_by_day.append({
                "label": label,
                "realized": max(0, day_realized_in - day_realized_out),
                "booked": day_booked,
            })

        # پرفروش‌ترین خدمات
        valid_apps = apps.exclude(status__in=("cancelled", "no_show"))
        svc_stats: dict[str, dict[str, int]] = {}
        for a in valid_apps:
            for s in a.services.all():
                cur = svc_stats.setdefault(s.service_title_snapshot, {"count": 0, "value": 0})
                cur["count"] += 1
                cur["value"] += s.final_price if s.final_price is not None else s.booked_price
        top_services = [
            {"name": name, "count": info["count"], "value": info["value"]}
            for name, info in sorted(svc_stats.items(), key=lambda kv: kv[1]["count"], reverse=True)[:6]
        ]

        # ساعات برنامه‌ریزی‌شده در برابر واقعی و درصد اشغال هر آرایشگر
        stylists = SalonStaff.objects.filter(salon=salon, is_bookable=True, is_active=True).prefetch_related("shifts")
        stylist_hours = []
        for st in stylists:
            st_steps = AppointmentService.objects.filter(
                salon=salon,
                staff=st,
                appointment__start_at__gte=range_start,
            ).exclude(appointment__status__in=("cancelled", "no_show")).select_related("appointment")

            planned_min = sum(s.planned_duration_minutes for s in st_steps)
            actual_min = 0
            for s in st_steps:
                if s.appointment.status == "completed":
                    if s.actual_start_at and s.actual_end_at:
                        actual_min += max(0, int((s.actual_end_at - s.actual_start_at).total_seconds() // 60))
                    else:
                        actual_min += s.planned_duration_minutes

            shifts_by_dow = {sh.day_of_week: sh for sh in st.shifts.all()}
            cap_min = 0
            for i in range(days):
                d = range_start_local + timedelta(days=i)
                dow = python_weekday_to_salon_dow(d.weekday())
                sh = shifts_by_dow.get(dow)
                if sh and sh.is_working and sh.start_time and sh.end_time:
                    shift_mins = (
                        (sh.end_time.hour * 60 + sh.end_time.minute)
                        - (sh.start_time.hour * 60 + sh.start_time.minute)
                    )
                    if sh.break_start_time and sh.break_end_time:
                        shift_mins -= (
                            (sh.break_end_time.hour * 60 + sh.break_end_time.minute)
                            - (sh.break_start_time.hour * 60 + sh.break_start_time.minute)
                        )
                    cap_min += max(0, shift_mins)
            if cap_min == 0:
                cap_min = max(1, days * 6 * 60)

            occ = min(1.0, round(planned_min / max(1, cap_min), 2))
            stylist_hours.append({
                "name": st.display_name,
                "planned_hours": round(planned_min / 60, 1),
                "actual_hours": round(actual_min / 60, 1),
                "occupancy": occ,
            })

        avg_occ = round(sum(x["occupancy"] for x in stylist_hours) / len(stylist_hours), 2) if stylist_hours else 0.0
        past_apps = apps.filter(start_at__lt=now)
        past_total = past_apps.count()
        cancel_rate = round(past_apps.filter(status="cancelled").count() / past_total, 2) if past_total else 0.0

        data = {
            "range": range_param,
            "realized_revenue": realized,
            "today_realized_revenue": today_realized,
            "upcoming_booked_value": upcoming_val,
            "total_appointments": apps.count(),
            "today_appointments": today_apps.count(),
            "confirmed_count": apps.filter(status="confirmed").count(),
            "pending_count": apps.filter(status="pending").count(),
            "in_progress_count": apps.filter(status="in_progress").count(),
            "completed_count": apps.filter(status="completed").count(),
            "cancelled_count": apps.filter(status="cancelled").count(),
            "no_show_count": apps.filter(status="no_show").count(),
            "unique_customers": valid_apps.values("salon_customer_id").distinct().count(),
            "total_visits": valid_apps.count(),
            "occupancy": avg_occ,
            "cancellation_rate": cancel_rate,
            "revenue_by_day": revenue_by_day,
            "top_services": top_services,
            "stylist_hours": stylist_hours,
        }
        return api_ok(request, data=data)


class AuditLogListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        logs = AuditLog.objects.filter(salon=salon).order_by("-created_at")[:100]
        data = [
            {
                "id": str(l.id),
                "action": l.action,
                "entity_type": l.entity_type,
                "entity_id": str(l.entity_id) if l.entity_id else None,
                "old_values": l.old_values,
                "new_values": l.new_values,
                "created_at": l.created_at.isoformat(),
            }
            for l in logs
        ]
        return api_ok(request, data=data)


class NotificationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        qs = OperationalNotification.objects.filter(salon=salon).order_by("-created_at")[:50]
        is_staff = SalonStaff.objects.filter(salon=salon, user=request.user, is_active=True).exists()
        if not is_staff:
            qs = qs.filter(recipient_phone=request.user.phone_number)
        data = [
            {
                "id": str(n.id),
                "appointment_id": str(n.appointment_id) if n.appointment_id else None,
                "recipient_phone": n.recipient_phone,
                "category": n.category,
                "event_type": n.event_type,
                "channel": n.channel,
                "status": n.status,
                "payload": n.payload,
                "created_at": n.created_at.isoformat(),
            }
            for n in qs
        ]
        return api_ok(request, data=data)


def process_due_reminders_for_salon(salon) -> int:
    """ایجاد رکوردهای یادآور خودکار در جدول اعلان‌ها بر اساس reminder_hours_before سالن."""
    now = datetime.now(timezone.utc)
    horizon = now + timedelta(hours=max(0, salon.reminder_hours_before))
    due_apps = Appointment.objects.filter(
        salon=salon,
        status__in=("confirmed", "pending"),
        start_at__gt=now,
        start_at__lte=horizon,
    ).select_related("salon_customer")

    created_count = 0
    for app in due_apps:
        already = OperationalNotification.objects.filter(
            salon=salon,
            appointment=app,
            event_type="reminder",
        ).exists()
        if not already:
            OperationalNotification.objects.create(
                salon=salon,
                appointment=app,
                salon_customer=app.salon_customer,
                recipient_phone=app.salon_customer.phone_number,
                category="operational",
                event_type="reminder",
                channel="sms",
                payload={
                    "tracking_code": app.tracking_code,
                    "start_at": app.start_at.isoformat(),
                    "hours_before": salon.reminder_hours_before,
                },
                status="queued",
            )
            created_count += 1
    return created_count


class NotificationProcessRemindersView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager", "receptionist"))
        created = process_due_reminders_for_salon(salon)
        return api_ok(
            request,
            data={"queued_reminders": created, "reminder_hours_before": salon.reminder_hours_before},
            message=f"{created} اعلان یادآور در صف ثبت شد.",
        )


def _ai_not_available_response(request: Request, feature: str) -> Response:
    req_id = getattr(request, "request_id", "")
    return Response(
        error_response(
            code="FEATURE_NOT_AVAILABLE",
            message="این قابلیت هنوز در دسترس نیست",
            data={"available": False, "feature": feature},
            request_id=req_id,
        ),
        status=501,
    )


class AiDetectServicesView(APIView):
    """اندپوینت ساختاریافته تشخیص خدمات از زبان طبیعی (Placeholder هوش مصنوعی)."""

    def post(self, request: Request, slug: str):
        get_active_salon_or_404(slug)
        text = (request.data.get("text") or "").strip()
        if not text:
            raise DomainValidationError("متن درخواست به زبان طبیعی الزامی است.")
        return _ai_not_available_response(request, "detect_services")


class AiEstimateView(APIView):
    """اندپوینت ساختاریافته برآورد هوشمند زمان و هزینه (Placeholder هوش مصنوعی)."""

    def post(self, request: Request, slug: str):
        get_active_salon_or_404(slug)
        service_ids = request.data.get("service_ids", [])
        if not isinstance(service_ids, list) or not service_ids:
            raise DomainValidationError("انتخاب حداقل یک خدمت برای برآورد الزامی است.")
        return _ai_not_available_response(request, "smart_estimate")


class AiCustomerSummaryView(APIView):
    """اندپوینت ساختاریافته خلاصه سوابق مشتری برای آرایشگر (Placeholder هوش مصنوعی)."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager", "stylist", "receptionist"))
        customer_id = request.data.get("customer_id")
        if not customer_id:
            raise DomainValidationError("شناسه مشتری الزامی است.")
        return _ai_not_available_response(request, "customer_summary")


class AiCampaignDraftView(APIView):
    """اندپوینت ساختاریافته تولید پیام یادآوری یا تخفیف برای مدیر (Placeholder هوش مصنوعی)."""

    permission_classes = [IsAuthenticated]

    def post(self, request: Request, slug: str):
        salon = get_active_salon_or_404(slug)
        require_staff_role(salon, request.user, ("manager",))
        return _ai_not_available_response(request, "campaign_draft")

