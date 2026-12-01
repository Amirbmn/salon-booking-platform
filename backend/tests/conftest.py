"""فیکسچرهای پایه تست‌های pytest-django."""

from __future__ import annotations

from datetime import time

import pytest
from rest_framework.test import APIClient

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


@pytest.fixture
def api_client() -> APIClient:
    return APIClient()


@pytest.fixture
def salon_fixture(db) -> dict:
    salon = Salon.objects.create(
        id="10000000-0000-0000-0000-000000000001",
        name="سالن زیبایی رز",
        slug="rose-salon",
        phone_number="+982188000001",
        timezone="Asia/Tehran",
        cancellation_policy_text="لغو تا ۱۲ ساعت قبل رایگان است.",
    )
    salon2 = Salon.objects.create(
        id="10000000-0000-0000-0000-000000000002",
        name="سالن زیبایی یاس",
        slug="yas-salon",
        phone_number="+982188000002",
        timezone="Asia/Tehran",
    )

    for dow in range(6):
        SalonWorkingHours.objects.create(
            salon=salon, day_of_week=dow, open_time=time(9, 0), close_time=time(20, 0), is_closed=False
        )
    SalonWorkingHours.objects.create(salon=salon, day_of_week=6, is_closed=True)

    u_mgr = User.objects.create_user("+989120000001", "سارا رضایی", "Manager1234", is_phone_verified=True)
    u_sty1 = User.objects.create_user("+989120000002", "نگین محمدی", "Stylist1234", is_phone_verified=True)
    u_cust = User.objects.create_user("+989120000003", "مهسا کریمی", "Cust1234", is_phone_verified=True)
    u_sty2 = User.objects.create_user("+989120000005", "الهام نوری", "Stylist1234", is_phone_verified=True)
    u_mgr2 = User.objects.create_user("+989120000006", "مریم کاظمی", "Manager1234", is_phone_verified=True)

    st_mgr = SalonStaff.objects.create(salon=salon, user=u_mgr, role="manager", display_name="سارا رضایی")
    st_sty1 = SalonStaff.objects.create(
        salon=salon, user=u_sty1, role="stylist", display_name="نگین محمدی", is_bookable=True
    )
    st_sty2 = SalonStaff.objects.create(
        salon=salon, user=u_sty2, role="stylist", display_name="الهام نوری", is_bookable=True
    )
    SalonStaff.objects.create(salon=salon2, user=u_mgr2, role="manager", display_name="مریم کاظمی")

    cust = SalonCustomer.objects.create(
        salon=salon, user=u_cust, full_name="مهسا کریمی", phone_number="+989120000003"
    )

    cat = ServiceCategory.objects.create(salon=salon, name="خدمات مو", sort_order=1)
    srv1 = Service.objects.create(
        id="60000000-0000-0000-0000-000000000001",
        salon=salon,
        category=cat,
        title="کوتاهی ژورنالی",
        base_duration_minutes=60,
        buffer_after_minutes=15,
        pricing_type="fixed",
        base_price=5000000,
    )
    srv2 = Service.objects.create(
        id="60000000-0000-0000-0000-000000000002",
        salon=salon,
        category=cat,
        title="رنگ و مش",
        base_duration_minutes=90,
        buffer_after_minutes=15,
        pricing_type="range",
        base_price=12000000,
        max_price=25000000,
        deposit_type="fixed",
        deposit_value=2000000,
    )
    mod1 = ServiceModifier.objects.create(
        id="61000000-0000-0000-0000-000000000001",
        salon=salon,
        service=srv2,
        group_name="طول مو",
        option_name="بلند (تا کمر)",
        extra_duration_minutes=30,
        extra_price_min=5000000,
        extra_price_max=8000000,
    )

    StaffService.objects.create(salon=salon, staff=st_sty1, service=srv1)
    StaffService.objects.create(salon=salon, staff=st_sty1, service=srv2)
    StaffService.objects.create(salon=salon, staff=st_sty2, service=srv1)

    res1 = Resource.objects.create(salon=salon, name="صندلی VIP کوتاهی", resource_type="chair", capacity=1)
    ServiceResource.objects.create(salon=salon, service=srv1, resource=res1)

    for st in (st_sty1, st_sty2):
        for dow in range(6):
            StaffShift.objects.create(
                salon=salon,
                staff=st,
                day_of_week=dow,
                start_time=time(9, 0),
                end_time=time(18, 0),
                break_start_time=time(13, 0),
                break_end_time=time(14, 0),
                is_working=True,
            )

    return {
        "salon": salon,
        "salon2": salon2,
        "u_mgr": u_mgr,
        "u_sty1": u_sty1,
        "u_cust": u_cust,
        "u_mgr2": u_mgr2,
        "st_sty1": st_sty1,
        "st_sty2": st_sty2,
        "cust": cust,
        "srv1": srv1,
        "srv2": srv2,
        "mod1": mod1,
    }

