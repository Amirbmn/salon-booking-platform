"""تست‌های تقویم شمسی و موتور محاسبه ظرفیت (FR-019..FR-023, R-09, R-12)."""

from __future__ import annotations

from datetime import date, datetime, timezone
from zoneinfo import ZoneInfo

import pytest

from common.jalali import parse_jalali_date, python_weekday_to_salon_dow, to_jalali_display
from salons.models import StaffTimeOff


def test_jalali_conversion_and_weekday_mapping() -> None:
    g = parse_jalali_date("1405-09-10")
    assert g == date(2026, 12, 1)
    assert python_weekday_to_salon_dow(g.weekday()) == 3

    dt_utc = datetime(2026, 12, 1, 6, 30, tzinfo=timezone.utc)
    disp = to_jalali_display(dt_utc, "Asia/Tehran")
    assert disp["jalali_date"] == "1405-09-10"
    assert disp["local_time"] == "10:00"
    assert "سه‌شنبه" in disp["jalali_label"]


@pytest.mark.django_db
def test_availability_respects_closed_friday_breaks_and_timeoffs(api_client, salon_fixture) -> None:
    srv1 = str(salon_fixture["srv1"].id)
    sty1 = str(salon_fixture["st_sty1"].id)

    # جمعه 1405-09-27 (2026-12-18) تعطیل است
    res_fri = api_client.get(
        "/api/v1/salons/rose-salon/availability",
        {"jalali_date": "1405-09-27", "service_ids": srv1},
    )
    assert res_fri.status_code == 200
    assert res_fri.json()["data"]["is_closed"] is True
    assert res_fri.json()["data"]["slots"] == []

    # سه‌شنبه 1405-09-24 (2026-12-15)
    res_tue = api_client.get(
        "/api/v1/salons/rose-salon/availability",
        {"jalali_date": "1405-09-24", "service_ids": srv1, "staff_id": sty1},
    )
    assert res_tue.status_code == 200
    times = [s["jalali"]["local_time"] for s in res_tue.json()["data"]["slots"]]
    assert "09:00" in times
    assert "12:30" not in times
    assert "13:00" not in times
    assert "14:00" in times

    tz = ZoneInfo("Asia/Tehran")
    StaffTimeOff.objects.create(
        salon=salon_fixture["salon"],
        staff=None,
        block_type="emergency_block",
        start_at=datetime(2026, 12, 15, 9, 0, tzinfo=tz).astimezone(timezone.utc),
        end_at=datetime(2026, 12, 15, 11, 0, tzinfo=tz).astimezone(timezone.utc),
        reason="قطع برق",
    )
    res_blocked = api_client.get(
        "/api/v1/salons/rose-salon/availability",
        {"jalali_date": "1405-09-24", "service_ids": srv1, "staff_id": sty1},
    )
    times_after = [s["jalali"]["local_time"] for s in res_blocked.json()["data"]["slots"]]
    assert "09:00" not in times_after
    assert "10:00" not in times_after
    assert "11:00" in times_after


@pytest.mark.django_db
def test_sequential_multiservice_and_shared_resource_capacity(api_client, salon_fixture) -> None:
    srv1 = str(salon_fixture["srv1"].id)
    srv2 = str(salon_fixture["srv2"].id)
    mod1 = str(salon_fixture["mod1"].id)
    sty1 = str(salon_fixture["st_sty1"].id)
    sty2 = str(salon_fixture["st_sty2"].id)

    res_multi = api_client.get(
        f"/api/v1/salons/rose-salon/availability?jalali_date=1405-09-24&service_ids={srv1}&service_ids={srv2}&modifier_ids={mod1}&staff_id={sty1}"
    )
    assert res_multi.status_code == 200
    slots = res_multi.json()["data"]["slots"]
    slot_14 = next((s for s in slots if s["jalali"]["local_time"] == "14:00"), None)
    assert slot_14 is not None
    assert slot_14["total_duration_minutes"] == 195
    assert slot_14["end_local_time"] == "17:15"

    tz = ZoneInfo("Asia/Tehran")
    start_09 = datetime(2026, 12, 15, 9, 0, tzinfo=tz).isoformat()
    book_res = api_client.post(
        "/api/v1/salons/rose-salon/appointments",
        {
            "start_at": start_09,
            "services": [{"service_id": srv1, "staff_id": sty1}],
            "customer_full_name": "مریم تستی",
            "customer_phone": "09121112233",
            "accepted_policy": True,
        },
        format="json",
    )
    assert book_res.status_code == 201

    avail_sty2 = api_client.get(
        "/api/v1/salons/rose-salon/availability",
        {"jalali_date": "1405-09-24", "service_ids": srv1, "staff_id": sty2},
    )
    times_sty2 = [s["jalali"]["local_time"] for s in avail_sty2.json()["data"]["slots"]]
    assert "09:00" not in times_sty2
    assert "10:15" in times_sty2

