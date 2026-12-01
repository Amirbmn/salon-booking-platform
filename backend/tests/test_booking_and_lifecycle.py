"""تست‌های رزرو اتمیک، idempotency، انقضای hold، لغو، جابه‌جایی و ماشین وضعیت (NFR-03, R-08, R-11)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import pytest

from bookings.models import Appointment
from common.validators import create_access_token


@pytest.mark.django_db
def test_double_booking_rejected_and_idempotency_preserved(api_client, salon_fixture) -> None:
    tz = ZoneInfo("Asia/Tehran")
    start_iso = datetime(2026, 12, 15, 14, 0, tzinfo=tz).isoformat()
    srv2 = str(salon_fixture["srv2"].id)  # بیعانه ثابت 2,000,000 -> وضعیت pending
    sty1 = str(salon_fixture["st_sty1"].id)

    payload = {
        "start_at": start_iso,
        "services": [{"service_id": srv2, "staff_id": sty1}],
        "customer_full_name": "سارا مهمان",
        "customer_phone": "09127776655",
        "accepted_policy": True,
        "idempotency_key": "idem-key-001",
    }
    r1 = api_client.post("/api/v1/salons/rose-salon/appointments", payload, format="json")
    r2 = api_client.post("/api/v1/salons/rose-salon/appointments", payload, format="json")
    assert r1.status_code == 201
    assert r2.status_code == 201
    d1 = r1.json()["data"]
    d2 = r2.json()["data"]
    assert d1["id"] == d2["id"]
    assert d1["status"] == "pending"
    assert d1["required_deposit_amount"] == 2000000

    # رزرو دوم در همان بازه توسط مشتری دیگر باید ۴۰۹ بگیرد
    r_conflict = api_client.post(
        "/api/v1/salons/rose-salon/appointments",
        {
            "start_at": start_iso,
            "services": [{"service_id": srv2, "staff_id": sty1}],
            "customer_full_name": "مشتری دوم",
            "customer_phone": "09128889900",
            "accepted_policy": True,
        },
        format="json",
    )
    assert r_conflict.status_code == 409

    # پیگیری با کد رهگیری و توکن مهمان (FR-002)
    track = api_client.get(
        f"/api/v1/salons/rose-salon/appointments/track/{d1['tracking_code']}",
        {"guest_token": d1["guest_token"]},
    )
    assert track.status_code == 200
    assert track.json()["data"]["id"] == d1["id"]

    # منقضی‌کردن hold موقت و آزادشدن بازه (FR-036)
    Appointment.objects.filter(id=d1["id"]).update(hold_expires_at=datetime.now(timezone.utc) - timedelta(minutes=1))
    r3 = api_client.post(
        "/api/v1/salons/rose-salon/appointments",
        {
            "start_at": start_iso,
            "services": [{"service_id": srv2, "staff_id": sty1}],
            "customer_full_name": "مشتری دوم",
            "customer_phone": "09128889900",
            "accepted_policy": True,
        },
        format="json",
    )
    assert r3.status_code == 201
    assert Appointment.objects.get(id=d1["id"]).status == "cancelled"


@pytest.mark.django_db
def test_atomic_reschedule_cancellation_policy_and_status_transitions(api_client, salon_fixture) -> None:
    tz = ZoneInfo("Asia/Tehran")
    srv1 = str(salon_fixture["srv1"].id)
    sty1 = str(salon_fixture["st_sty1"].id)
    u_cust = salon_fixture["u_cust"]
    u_mgr = salon_fixture["u_mgr"]

    cust_token = create_access_token(str(u_cust.id), u_cust.phone_number)
    mgr_token = create_access_token(str(u_mgr.id), u_mgr.phone_number)

    t_09 = datetime(2026, 12, 15, 9, 0, tzinfo=tz).isoformat()
    t_15 = datetime(2026, 12, 15, 15, 0, tzinfo=tz).isoformat()
    t_1630 = datetime(2026, 12, 15, 16, 30, tzinfo=tz).isoformat()

    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    b1 = api_client.post(
        "/api/v1/salons/rose-salon/appointments",
        {"start_at": t_09, "services": [{"service_id": srv1, "staff_id": sty1}], "accepted_policy": True},
        format="json",
    )
    assert b1.status_code == 201
    app1_id = b1.json()["data"]["id"]

    # بررسی /appointments/my
    my_res = api_client.get("/api/v1/salons/rose-salon/appointments/my")
    assert my_res.status_code == 200
    assert len(my_res.json()["data"]) == 1

    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {mgr_token}")
    b2 = api_client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        {
            "start_at": t_15,
            "services": [{"service_id": srv1, "staff_id": sty1}],
            "customer_full_name": "مشتری حضوری",
            "customer_phone": "09124445566",
        },
        format="json",
    )
    assert b2.status_code == 201

    # تلاش جابه‌جایی نوبت ۱ به بازه اشغال‌شده 15:00 -> شکست و حفظ نوبت قبلی (FR-042, BR-08)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    fail_resched = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/reschedule",
        {"new_start_at": t_15},
        format="json",
    )
    assert fail_resched.status_code == 409
    assert Appointment.objects.get(id=app1_id).start_at == datetime(2026, 12, 15, 9, 0, tzinfo=tz).astimezone(timezone.utc)

    # جابه‌جایی موفق به 16:30
    ok_resched = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/reschedule",
        {"new_start_at": t_1630},
        format="json",
    )
    assert ok_resched.status_code == 200
    assert ok_resched.json()["data"]["jalali_start"]["local_time"] == "16:30"

    # تغییر وضعیت توسط مدیر: confirmed -> in_progress -> completed و رد لغو بعدی (R-11)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {mgr_token}")
    assert api_client.patch(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/status",
        {"to_status": "in_progress"},
        format="json",
    ).status_code == 200
    assert api_client.patch(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/status",
        {"to_status": "completed"},
        format="json",
    ).status_code == 200

    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    cancel_completed = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/cancel",
        {},
        format="json",
    )
    assert cancel_completed.status_code == 422

