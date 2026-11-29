"""تست‌های تقویم شمسی و موتور محاسبه ظرفیت (FR-019..FR-023, R-09, R-12)."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from app.main import create_app
from app.repositories.memory_repos import InMemoryStore
from app.utils.jalali import parse_jalali_date, python_weekday_to_salon_dow, to_jalali_display


def test_jalali_conversion_and_weekday_mapping() -> None:
    # 1405-09-10 -> 2026-12-01 (سه‌شنبه = day_of_week 3 در قرارداد سالن)
    g = parse_jalali_date("1405-09-10")
    assert g == date(2026, 12, 1)
    assert python_weekday_to_salon_dow(g.weekday()) == 3

    # نمایش محلی تهران
    dt_utc = datetime(2026, 12, 1, 6, 30, tzinfo=timezone.utc)  # 10:00 به وقت تهران (+03:30)
    disp = to_jalali_display(dt_utc, "Asia/Tehran")
    assert disp["jalali_date"] == "1405-09-10"
    assert disp["local_time"] == "10:00"
    assert "سه‌شنبه" in disp["jalali_label"]


def test_availability_respects_closed_friday_breaks_and_timeoffs() -> None:
    store = InMemoryStore(seed=True)
    app = create_app(store=store)
    client = TestClient(app)

    srv1 = "60000000-0000-0000-0000-000000000001"
    sty1 = "30000000-0000-0000-0000-000000000002"

    # جمعه 1405-09-13 (2026-12-04) سالن تعطیل است
    res_fri = client.get(
        "/api/v1/salons/rose-salon/availability",
        params={"jalali_date": "1405-09-13", "service_ids": [srv1]},
    )
    assert res_fri.status_code == 200
    assert res_fri.json()["data"]["is_closed"] is True
    assert res_fri.json()["data"]["slots"] == []

    # سه‌شنبه 1405-09-10: بازه استراحت 13:00 تا 14:00 نباید بازه قابل رزرو (مثلاً 12:30 برای خدمت 60 دقیقه‌ای) بدهد
    res_tue = client.get(
        "/api/v1/salons/rose-salon/availability",
        params={"jalali_date": "1405-09-10", "service_ids": [srv1], "staff_id": sty1},
    )
    assert res_tue.status_code == 200
    times = [s["jalali"]["local_time"] for s in res_tue.json()["data"]["slots"]]
    assert "09:00" in times
    assert "12:30" not in times  # تداخل با استراحت 13:00-14:00
    assert "13:00" not in times
    assert "14:00" in times

    # افزودن بلوک اضطراری کل سالن از 09:00 تا 11:00
    tz = ZoneInfo("Asia/Tehran")
    store.staff_time_offs.append({
        "id": "to-1",
        "salon_id": "10000000-0000-0000-0000-000000000001",
        "staff_id": None,
        "block_type": "emergency_block",
        "start_at": datetime(2026, 12, 1, 9, 0, tzinfo=tz).astimezone(timezone.utc),
        "end_at": datetime(2026, 12, 1, 11, 0, tzinfo=tz).astimezone(timezone.utc),
        "reason": "قطع برق",
    })
    res_blocked = client.get(
        "/api/v1/salons/rose-salon/availability",
        params={"jalali_date": "1405-09-10", "service_ids": [srv1], "staff_id": sty1},
    )
    times_after = [s["jalali"]["local_time"] for s in res_blocked.json()["data"]["slots"]]
    assert "09:00" not in times_after
    assert "10:00" not in times_after
    assert "11:00" in times_after


def test_sequential_multiservice_and_shared_resource_capacity() -> None:
    store = InMemoryStore(seed=True)
    app = create_app(store=store)
    client = TestClient(app)

    srv1 = "60000000-0000-0000-0000-000000000001"  # 60m + 15m buffer
    srv2 = "60000000-0000-0000-0000-000000000002"  # 90m + 15m buffer
    mod1 = "61000000-0000-0000-0000-000000000001"  # +30m روی رنگ و مش
    sty1 = "30000000-0000-0000-0000-000000000002"
    sty2 = "30000000-0000-0000-0000-000000000004"

    # رزرو دو خدمت متوالی در 14:00 (60+15 + 90+30 = 195 دقیقه -> پایان خدمت دوم 17:15)
    res_multi = client.get(
        "/api/v1/salons/rose-salon/availability",
        params={
            "jalali_date": "1405-09-10",
            "service_ids": [srv1, srv2],
            "modifier_ids": [mod1],
            "staff_id": sty1,
        },
    )
    assert res_multi.status_code == 200
    slots = res_multi.json()["data"]["slots"]
    slot_14 = next((s for s in slots if s["jalali"]["local_time"] == "14:00"), None)
    assert slot_14 is not None
    assert slot_14["total_duration_minutes"] == 195
    assert slot_14["end_local_time"] == "17:15"

    # اگر ساعت 09:00 توسط sty1 برای srv1 رزرو شود، صندلی VIP (ظرفیت ۱) اشغال می‌شود
    # بنابراین sty2 هم نمی‌تواند در 09:00 خدمت srv1 را رزرو کند
    tz = ZoneInfo("Asia/Tehran")
    start_09 = datetime(2026, 12, 1, 9, 0, tzinfo=tz).isoformat()
    book_res = client.post(
        "/api/v1/salons/rose-salon/appointments",
        json={
            "start_at": start_09,
            "services": [{"service_id": srv1, "staff_id": sty1}],
            "customer_full_name": "مریم تستی",
            "customer_phone": "09121112233",
            "accepted_policy": True,
        },
    )
    assert book_res.status_code == 201

    avail_sty2 = client.get(
        "/api/v1/salons/rose-salon/availability",
        params={"jalali_date": "1405-09-10", "service_ids": [srv1], "staff_id": sty2},
    )
    times_sty2 = [s["jalali"]["local_time"] for s in avail_sty2.json()["data"]["slots"]]
    assert "09:00" not in times_sty2
    assert "10:15" in times_sty2  # پس از پایان 10:00 + 15 دقیقه بافر آزاد می‌شود

