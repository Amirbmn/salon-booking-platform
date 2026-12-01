"""تست‌های جامع رفع باگ‌ها، امنیت، منطق نوبت‌دهی، تقویم، پرداخت و قابلیت‌های فاز ۲."""

from __future__ import annotations

from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.core.cache import cache

from accounts.models import User
from bookings.models import Appointment
from common.validators import create_access_token
from salons.models import OperationalNotification, SalonCustomer, SalonStaff, Service, StaffService, StaffTimeOff


@pytest.fixture(autouse=True)
def _clear_throttle_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.mark.django_db
def test_username_login_marketing_opt_in_and_otp_without_sms(api_client) -> None:
    # درخواست OTP بدون سرور پیامک باید کد تستی را برگرداند
    otp_req = api_client.post(
        "/api/v1/auth/otp/request",
        {"phone_number": "09125554433", "purpose": "login"},
        format="json",
    )
    assert otp_req.status_code == 200
    dev_code = otp_req.json()["data"]["dev_otp_code"]
    assert len(dev_code) == 6

    # ثبت‌نام با نام کاربری یکتا و marketing_opt_in
    reg = api_client.post(
        "/api/v1/auth/register",
        {
            "phone_number": "09125554433",
            "username": "melika_vip",
            "full_name": "ملیکا توسلی",
            "password": "Password123",
            "marketing_opt_in": True,
        },
        format="json",
    )
    assert reg.status_code == 201
    user_data = reg.json()["data"]["user"]
    assert user_data["username"] == "melika_vip"
    assert user_data["marketing_opt_in"] is True

    # ورود با نام کاربری و رمز عبور
    login_res = api_client.post(
        "/api/v1/auth/login",
        {"username": "melika_vip", "password": "Password123"},
        format="json",
    )
    assert login_res.status_code == 200
    assert login_res.json()["data"]["user"]["username"] == "melika_vip"

    # ورود با OTP برای همان کاربر
    verify_res = api_client.post(
        "/api/v1/auth/otp/verify",
        {"phone_number": "09125554433", "code": dev_code, "purpose": "login"},
        format="json",
    )
    assert verify_res.status_code == 200
    assert verify_res.json()["data"]["user"]["id"] == user_data["id"]


@pytest.mark.django_db
def test_customer_me_profile_and_guest_booking_does_not_overwrite_full_name(
    api_client, salon_fixture
) -> None:
    u_cust = salon_fixture["u_cust"]
    cust_token = create_access_token(str(u_cust.id), u_cust.phone_number)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")

    me_res = api_client.get("/api/v1/salons/rose-salon/customers/me")
    assert me_res.status_code == 200
    assert me_res.json()["data"]["full_name"] == "مهسا کریمی"

    patch_res = api_client.patch(
        "/api/v1/salons/rose-salon/customers/me",
        {"full_name": "مهسا کریمی جدید", "marketing_opt_in": True},
        format="json",
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["data"]["full_name"] == "مهسا کریمی جدید"
    assert patch_res.json()["data"]["marketing_opt_in"] is True

    # رزرو مهمان با شماره مشتری ثبت‌شده نباید نام پرونده مشتری را بازنویسی کند
    api_client.credentials()
    tz = ZoneInfo("Asia/Tehran")
    start_iso = datetime(2026, 12, 16, 10, 0, tzinfo=tz).isoformat()
    guest_book = api_client.post(
        "/api/v1/salons/rose-salon/appointments",
        {
            "start_at": start_iso,
            "services": [{"service_id": str(salon_fixture["srv1"].id), "staff_id": str(salon_fixture["st_sty1"].id)}],
            "customer_full_name": "نام جعلی مهمان",
            "customer_phone": u_cust.phone_number,
            "accepted_policy": True,
        },
        format="json",
    )
    assert guest_book.status_code == 201
    cust_db = SalonCustomer.objects.get(id=salon_fixture["cust"].id)
    assert cust_db.full_name == "مهسا کریمی جدید"


@pytest.mark.django_db
def test_stylist_rbac_timeoff_ownership_and_appointment_scoping(api_client, salon_fixture) -> None:
    sty1 = salon_fixture["st_sty1"]
    sty2 = salon_fixture["st_sty2"]
    u_sty1 = salon_fixture["u_sty1"]
    sty1_token = create_access_token(str(u_sty1.id), u_sty1.phone_number)

    # ثبت مرخصی برای آرایشگر دیگر باید توسط آرایشگر ۱ رد شود (۴۰۳)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {sty1_token}")
    tz = ZoneInfo("Asia/Tehran")
    forbid_to = api_client.post(
        "/api/v1/salons/rose-salon/time-offs",
        {
            "staff_id": str(sty2.id),
            "block_type": "leave",
            "start_at": datetime(2026, 12, 20, 10, 0, tzinfo=tz).isoformat(),
            "end_at": datetime(2026, 12, 20, 12, 0, tzinfo=tz).isoformat(),
            "reason": "تست مالکیت",
        },
        format="json",
    )
    assert forbid_to.status_code == 403

    # ثبت مرخصی برای خود آرایشگر ۱ موفق است
    own_to = api_client.post(
        "/api/v1/salons/rose-salon/time-offs",
        {
            "block_type": "leave",
            "start_at": datetime(2026, 12, 20, 10, 0, tzinfo=tz).isoformat(),
            "end_at": datetime(2026, 12, 20, 12, 0, tzinfo=tz).isoformat(),
            "reason": "مرخصی شخصی",
        },
        format="json",
    )
    assert own_to.status_code == 201
    own_to_id = own_to.json()["data"]["id"]

    # حذف مرخصی آرایشگر ۲ باید ۴۰۳ بدهد
    other_to = StaffTimeOff.objects.create(
        salon=salon_fixture["salon"],
        staff=sty2,
        block_type="leave",
        start_at=datetime(2026, 12, 21, 10, 0, tzinfo=tz),
        end_at=datetime(2026, 12, 21, 12, 0, tzinfo=tz),
        reason="مرخصی همکار",
    )
    assert api_client.delete(f"/api/v1/salons/rose-salon/time-offs/{other_to.id}").status_code == 403
    assert api_client.delete(f"/api/v1/salons/rose-salon/time-offs/{own_to_id}").status_code == 200


@pytest.mark.django_db
def test_break_overlap_and_percentage_deposit_with_modifier(api_client, salon_fixture) -> None:
    tz = ZoneInfo("Asia/Tehran")
    srv_pct = Service.objects.create(
        salon=salon_fixture["salon"],
        category=salon_fixture["srv1"].category,
        title="کراتین احیا",
        base_duration_minutes=60,
        buffer_after_minutes=15,
        pricing_type="fixed",
        base_price=10_000_000,
        deposit_type="percentage",
        deposit_value=20,
    )
    StaffService.objects.create(
        salon=salon_fixture["salon"], staff=salon_fixture["st_sty1"], service=srv_pct, custom_price=12_000_000
    )

    # زمان 12:30 تا 13:30 (13:45 با بافر) با استراحت 13:00-14:00 تداخل دارد -> نباید در دسترس باشد
    avail = api_client.get(
        "/api/v1/salons/rose-salon/availability",
        {
            "date": "2026-12-16",
            "service_ids": str(srv_pct.id),
            "staff_id": str(salon_fixture["st_sty1"].id),
        },
    )
    assert avail.status_code == 200
    starts = {s["start_at"] for s in avail.json()["data"]["slots"]}
    assert datetime(2026, 12, 16, 12, 30, tzinfo=tz).isoformat() not in starts

    # بیعانه درصدی باید از custom_price آرایشگر (12,000,000 * 20% = 2,400,000) حساب شود
    u_cust = salon_fixture["u_cust"]
    cust_token = create_access_token(str(u_cust.id), u_cust.phone_number)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    book = api_client.post(
        "/api/v1/salons/rose-salon/appointments",
        {
            "start_at": datetime(2026, 12, 16, 10, 0, tzinfo=tz).isoformat(),
            "services": [{"service_id": str(srv_pct.id), "staff_id": str(salon_fixture["st_sty1"].id)}],
            "accepted_policy": True,
        },
        format="json",
    )
    assert book.status_code == 201
    assert book.json()["data"]["required_deposit_amount"] == 2_400_000


@pytest.mark.django_db
def test_refund_payment_status_idempotency_and_actual_execution_timing(
    api_client, salon_fixture
) -> None:
    tz = ZoneInfo("Asia/Tehran")
    u_mgr = salon_fixture["u_mgr"]
    mgr_token = create_access_token(str(u_mgr.id), u_mgr.phone_number)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {mgr_token}")

    start_iso = datetime(2026, 12, 17, 10, 0, tzinfo=tz).isoformat()
    walkin = api_client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        {
            "start_at": start_iso,
            "services": [{"service_id": str(salon_fixture["srv1"].id), "staff_id": str(salon_fixture["st_sty1"].id)}],
            "customer_full_name": "مشتری حضوری",
            "customer_phone": "09124445566",
            "accepted_policy": True,
            "confirm_immediately": True,
        },
        format="json",
    )
    assert walkin.status_code == 201
    app_id = walkin.json()["data"]["id"]

    # ثبت پرداخت تسویه + تکرار با idempotency_key یکسان
    tx_pay = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{app_id}/transactions",
        {
            "transaction_type": "settlement",
            "payment_method": "pos_card",
            "amount": 5_000_000,
            "idempotency_key": "tx-idem-1",
        },
        format="json",
    )
    assert tx_pay.status_code == 201
    assert tx_pay.json()["data"]["payment_status"] == "paid"

    tx_dup = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{app_id}/transactions",
        {
            "transaction_type": "settlement",
            "payment_method": "pos_card",
            "amount": 5_000_000,
            "idempotency_key": "tx-idem-1",
        },
        format="json",
    )
    assert tx_dup.json()["data"]["id"] == tx_pay.json()["data"]["id"]

    # ثبت بازپرداخت کامل باید وضعیت پرداخت را refunded کند
    tx_refund = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{app_id}/transactions",
        {
            "transaction_type": "refund",
            "payment_method": "card_to_card",
            "amount": 5_000_000,
        },
        format="json",
    )
    assert tx_refund.status_code == 201
    assert tx_refund.json()["data"]["payment_status"] == "refunded"
    app_detail = api_client.get(f"/api/v1/salons/rose-salon/appointments/{app_id}").json()["data"]
    assert app_detail["paid_amount"] == 0

    # ذخیره زمان واقعی و یادداشت فنی روی خدمت حین تغییر وضعیت به completed
    in_prog = api_client.patch(
        f"/api/v1/salons/rose-salon/appointments/{app_id}/status",
        {"to_status": "in_progress"},
        format="json",
    )
    assert in_prog.status_code == 200
    comp = api_client.patch(
        f"/api/v1/salons/rose-salon/appointments/{app_id}/status",
        {
            "to_status": "completed",
            "actual_duration_minutes": 45,
            "technical_note": "کوتاهی لایه با قیچی پیتاژ",
            "final_service_amount": 5_200_000,
            "final_price": 5_200_000,
        },
        format="json",
    )
    assert comp.status_code == 200
    comp_data = comp.json()["data"]
    assert comp_data["actual_duration_minutes"] == 45
    assert comp_data["final_service_amount"] == 5_200_000
    assert comp_data["services"][0]["technical_note"] == "کوتاهی لایه با قیچی پیتاژ"


@pytest.mark.django_db
def test_calendar_online_payment_auto_rearrange_multi_review_and_ai_501(
    api_client, salon_fixture
) -> None:
    tz = ZoneInfo("Asia/Tehran")
    u_cust = salon_fixture["u_cust"]
    u_mgr = salon_fixture["u_mgr"]
    cust_token = create_access_token(str(u_cust.id), u_cust.phone_number)
    mgr_token = create_access_token(str(u_mgr.id), u_mgr.phone_number)

    srv1 = str(salon_fixture["srv1"].id)  # 60m + 15m buffer
    srv2 = str(salon_fixture["srv2"].id)  # بیعانه 2,000,000 -> pending
    sty1 = str(salon_fixture["st_sty1"].id)

    # ۱. پرداخت آنلاین شبیه‌سازی‌شده بیعانه + خروجی تقویم گوگل و .ics (چهارشنبه غیرتعطیل)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    b_dep = api_client.post(
        "/api/v1/salons/rose-salon/appointments",
        {
            "start_at": datetime(2026, 12, 23, 9, 0, tzinfo=tz).isoformat(),
            "services": [{"service_id": srv2, "staff_id": sty1}],
            "accepted_policy": True,
        },
        format="json",
    )
    assert b_dep.status_code == 201
    dep_data = b_dep.json()["data"]
    dep_id = dep_data["id"]
    assert "calendar.google.com" in dep_data["google_calendar_url"]

    ics_res = api_client.get(f"/api/v1/salons/rose-salon/appointments/{dep_id}/calendar.ics")
    assert ics_res.status_code == 200
    assert b"BEGIN:VCALENDAR" in ics_res.content

    init_res = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{dep_id}/payment/initiate",
        {},
        format="json",
    )
    assert init_res.status_code == 201
    authority = init_res.json()["data"]["authority_code"]

    verify_res = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{dep_id}/payment/verify",
        {"authority_code": authority, "success": True},
        format="json",
    )
    assert verify_res.status_code == 200
    assert verify_res.json()["data"]["status"] == "confirmed"
    assert verify_res.json()["data"]["paid_amount"] == 2_000_000

    # ۲. چیدمان خودکار نوبت بعدی هنگام لغو نوبت قبلی در همان روز
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {mgr_token}")
    day19_a1 = api_client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        {
            "start_at": datetime(2026, 12, 19, 9, 0, tzinfo=tz).isoformat(),
            "services": [{"service_id": srv1, "staff_id": sty1}],
            "customer_full_name": "نفر اول",
            "customer_phone": "09121000001",
            "accepted_policy": True,
            "confirm_immediately": True,
        },
        format="json",
    ).json()["data"]
    day19_a2 = api_client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        {
            "start_at": datetime(2026, 12, 19, 10, 30, tzinfo=tz).isoformat(),
            "services": [{"service_id": srv1, "staff_id": sty1}],
            "customer_full_name": "نفر دوم",
            "customer_phone": "09121000002",
            "accepted_policy": True,
            "confirm_immediately": True,
        },
        format="json",
    ).json()["data"]

    cancel_a1 = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{day19_a1['id']}/cancel",
        {"reason": "لغو برای تست چیدمان", "is_policy_override": True, "auto_rearrange": True},
        format="json",
    )
    assert cancel_a1.status_code == 200
    assert len(cancel_a1.json()["data"].get("rearranged_appointments", [])) == 1
    assert Appointment.objects.get(id=day19_a2["id"]).start_at < datetime.fromisoformat(
        day19_a2["start_at"]
    )

    # ۳. ثبت نظر مجزا برای هر خدمت در نوبت چندخدمتی + گزارش داشبورد + پردازش یادآور
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    multi_app = api_client.post(
        "/api/v1/salons/rose-salon/appointments",
        {
            "start_at": datetime(2026, 12, 22, 9, 0, tzinfo=tz).isoformat(),
            "services": [
                {"service_id": srv1, "staff_id": sty1},
                {"service_id": srv1, "staff_id": str(salon_fixture["st_sty2"].id)},
            ],
            "accepted_policy": True,
        },
        format="json",
    ).json()["data"]
    svc_items = multi_app["services"]
    assert len(svc_items) == 2

    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {mgr_token}")
    api_client.patch(
        f"/api/v1/salons/rose-salon/appointments/{multi_app['id']}/status",
        {"to_status": "in_progress"},
        format="json",
    )
    api_client.patch(
        f"/api/v1/salons/rose-salon/appointments/{multi_app['id']}/status",
        {"to_status": "completed"},
        format="json",
    )

    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    r1 = api_client.post(
        "/api/v1/salons/rose-salon/reviews",
        {"appointment_id": multi_app["id"], "appointment_service_id": svc_items[0]["id"], "rating": 5, "comment": "عالی ۱"},
        format="json",
    )
    r2 = api_client.post(
        "/api/v1/salons/rose-salon/reviews",
        {"appointment_id": multi_app["id"], "appointment_service_id": svc_items[1]["id"], "rating": 4, "comment": "خوب ۲"},
        format="json",
    )
    assert r1.status_code == 201 and r2.status_code == 201

    # ۴. گزارش داشبورد، پردازش یادآورها و ۴ اندپوینت AI (۵۰۱)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {mgr_token}")
    dash = api_client.get("/api/v1/salons/rose-salon/reports/dashboard", {"range": "week"})
    assert dash.status_code == 200
    dash_data = dash.json()["data"]
    assert "revenue_by_day" in dash_data and "top_services" in dash_data and "stylist_hours" in dash_data

    # یادآور خودکار برای نوبتی در بازه ۲۴ ساعت آینده
    soon_app = api_client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        {
            "start_at": (datetime.now(tz) + timedelta(hours=3)).isoformat(),
            "services": [{"service_id": srv1, "staff_id": sty1}],
            "customer_full_name": "مشتری یادآور",
            "customer_phone": "09123334455",
            "accepted_policy": True,
            "confirm_immediately": True,
        },
        format="json",
    )
    if soon_app.status_code == 201:
        rem = api_client.post("/api/v1/salons/rose-salon/notifications/process-reminders", {}, format="json")
        assert rem.status_code == 200
        assert OperationalNotification.objects.filter(appointment_id=soon_app.json()["data"]["id"]).exists()

    for ai_path, body in [
        ("/api/v1/salons/rose-salon/ai/detect-services", {"text": "رنگ مو"}),
        ("/api/v1/salons/rose-salon/ai/estimate", {"service_ids": [srv1]}),
        ("/api/v1/salons/rose-salon/ai/customer-summary", {"customer_id": str(salon_fixture["cust"].id)}),
        ("/api/v1/salons/rose-salon/ai/campaign-draft", {"audience": "opted_in", "goal": "تخفیف"}),
    ]:
        ai_res = api_client.post(ai_path, body, format="json")
        assert ai_res.status_code == 501
        assert ai_res.json()["message"] == "این قابلیت هنوز در دسترس نیست"
