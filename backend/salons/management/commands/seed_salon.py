"""دستور مدیریتی برای ایجاد داده‌های پایه سالن آزمایشی (بدون رزرو قبلی)."""

from __future__ import annotations

from datetime import time

from django.core.management.base import BaseCommand

from accounts.models import User
from salons.models import (
    Resource,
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
)


class Command(BaseCommand):
    help = "ایجاد داده‌های پایه سالن آزمایشی رز (بدون رزرو قبلی)"

    def handle(self, *args, **options):
        salon, _ = Salon.objects.get_or_create(
            id="10000000-0000-0000-0000-000000000001",
            defaults={
                "name": "سالن زیبایی رز",
                "slug": "rose-salon",
                "phone_number": "+982188000001",
                "timezone": "Asia/Tehran",
                "cancellation_policy_text": "لغو تا ۱۲ ساعت قبل رایگان است.",
            },
        )

        for dow in range(6):
            SalonWorkingHours.objects.get_or_create(
                salon=salon,
                day_of_week=dow,
                defaults={"open_time": time(9, 0), "close_time": time(20, 0), "is_closed": False},
            )
        SalonWorkingHours.objects.get_or_create(
            salon=salon,
            day_of_week=6,
            defaults={"open_time": None, "close_time": None, "is_closed": True},
        )

        u_mgr, _ = User.objects.get_or_create(
            phone_number="+989120000001",
            defaults={"username": "admin", "full_name": "سارا رضایی", "is_phone_verified": True},
        )
        if not u_mgr.username:
            u_mgr.username = "admin"
            u_mgr.save(update_fields=["username"])
        if not u_mgr.has_usable_password():
            u_mgr.set_password("admin")
            u_mgr.save()

        u_sty1, _ = User.objects.get_or_create(
            phone_number="+989120000002",
            defaults={"username": "stylist", "full_name": "نگین محمدی", "is_phone_verified": True},
        )
        if not u_sty1.username:
            u_sty1.username = "stylist"
            u_sty1.save(update_fields=["username"])
        if not u_sty1.has_usable_password():
            u_sty1.set_password("stylist1234")
            u_sty1.save()

        u_sty2, _ = User.objects.get_or_create(
            phone_number="+989120000005",
            defaults={"username": "stylist2", "full_name": "الهام نوری", "is_phone_verified": True},
        )
        if not u_sty2.username:
            u_sty2.username = "stylist2"
            u_sty2.save(update_fields=["username"])
        if not u_sty2.has_usable_password():
            u_sty2.set_password("stylist1234")
            u_sty2.save()

        u_test, _ = User.objects.get_or_create(
            phone_number="+989123456789",
            defaults={"username": "testuser", "full_name": "کیارش تستی", "is_phone_verified": True},
        )
        if not u_test.username:
            u_test.username = "testuser"
            u_test.save(update_fields=["username"])
        if not u_test.has_usable_password():
            u_test.set_password("TestUser1234")
            u_test.save()

        SalonStaff.objects.get_or_create(
            salon=salon,
            user=u_mgr,
            defaults={"role": "manager", "display_name": "سارا رضایی", "is_bookable": False},
        )
        st1, _ = SalonStaff.objects.get_or_create(
            salon=salon,
            user=u_sty1,
            defaults={"role": "stylist", "display_name": "نگین محمدی", "is_bookable": True},
        )
        st2, _ = SalonStaff.objects.get_or_create(
            salon=salon,
            user=u_sty2,
            defaults={"role": "stylist", "display_name": "الهام نوری", "is_bookable": True},
        )

        SalonCustomer.objects.get_or_create(
            salon=salon,
            phone_number="+989123456789",
            defaults={"user": u_test, "full_name": "کیارش تستی"},
        )

        cat, _ = ServiceCategory.objects.get_or_create(
            salon=salon, name="خدمات مو", defaults={"sort_order": 1}
        )
        srv1, _ = Service.objects.get_or_create(
            id="60000000-0000-0000-0000-000000000001",
            defaults={
                "salon": salon,
                "category": cat,
                "title": "کوتاهی ژورنالی",
                "base_duration_minutes": 60,
                "buffer_after_minutes": 15,
                "pricing_type": "fixed",
                "base_price": 5000000,
            },
        )
        srv2, _ = Service.objects.get_or_create(
            id="60000000-0000-0000-0000-000000000002",
            defaults={
                "salon": salon,
                "category": cat,
                "title": "رنگ و مش",
                "base_duration_minutes": 90,
                "buffer_after_minutes": 15,
                "pricing_type": "range",
                "base_price": 12000000,
                "max_price": 25000000,
                "deposit_type": "fixed",
                "deposit_value": 2000000,
            },
        )
        ServiceModifier.objects.get_or_create(
            salon=salon,
            service=srv2,
            group_name="طول مو",
            option_name="بلند (تا کمر)",
            defaults={"extra_duration_minutes": 30, "extra_price_min": 5000000, "extra_price_max": 8000000},
        )

        StaffService.objects.get_or_create(salon=salon, staff=st1, service=srv1)
        StaffService.objects.get_or_create(salon=salon, staff=st1, service=srv2)
        StaffService.objects.get_or_create(salon=salon, staff=st2, service=srv1)

        res1, _ = Resource.objects.get_or_create(
            salon=salon, name="صندلی VIP کوتاهی", defaults={"resource_type": "chair", "capacity": 1}
        )
        ServiceResource.objects.get_or_create(salon=salon, service=srv1, resource=res1)

        for st in (st1, st2):
            for dow in range(6):
                StaffShift.objects.get_or_create(
                    salon=salon,
                    staff=st,
                    day_of_week=dow,
                    defaults={
                        "start_time": time(9, 0),
                        "end_time": time(18, 0),
                        "break_start_time": time(13, 0),
                        "break_end_time": time(14, 0),
                        "is_working": True,
                    },
                )

        self.stdout.write(self.style.SUCCESS("داده‌های پایه سالن آزمایشی رز با موفقیت ایجاد شد."))

