"""تست‌های هم‌زمانی ۱۰۰ درخواستی، idempotency، انقضای hold، لغو و جابه‌جایی اتمیک (NFR-03, R-08, R-11)."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.main import create_app
from app.repositories.memory_repos import InMemoryStore


def test_100_concurrent_bookings_only_one_succeeds() -> None:
    store = InMemoryStore(seed=True)
    client = TestClient(create_app(store=store))

    tz = ZoneInfo("Asia/Tehran")
    start_iso = datetime(2026, 12, 1, 10, 0, tzinfo=tz).isoformat()
    srv1 = "60000000-0000-0000-0000-000000000001"
    sty1 = "30000000-0000-0000-0000-000000000002"

    def attempt(idx: int) -> int:
        r = client.post(
            "/api/v1/salons/rose-salon/appointments",
            json={
                "start_at": start_iso,
                "services": [{"service_id": srv1, "staff_id": sty1}],
                "customer_full_name": f"مشتری {idx}",
                "customer_phone": f"0912000{idx:04d}",
                "accepted_policy": True,
            },
        )
        return r.status_code

    with ThreadPoolExecutor(max_workers=20) as pool:
        statuses = list(pool.map(attempt, range(100)))

    assert statuses.count(201) == 1
    assert statuses.count(409) == 99


def test_idempotency_guest_tracking_and_hold_expiration() -> None:
    store = InMemoryStore(seed=True)
    app = create_app(store=store)
    client = TestClient(app)

    tz = ZoneInfo("Asia/Tehran")
    start_iso = datetime(2026, 12, 1, 14, 0, tzinfo=tz).isoformat()
    srv2 = "60000000-0000-0000-0000-000000000002"  # بیعانه ثابت 2,000,000 -> وضعیت pending و hold_expires_at
    sty1 = "30000000-0000-0000-0000-000000000002"

    payload = {
        "start_at": start_iso,
        "services": [{"service_id": srv2, "staff_id": sty1}],
        "customer_full_name": "سارا مهمان",
        "customer_phone": "09127776655",
        "accepted_policy": True,
        "idempotency_key": "idem-key-001",
    }
    r1 = client.post("/api/v1/salons/rose-salon/appointments", json=payload)
    r2 = client.post("/api/v1/salons/rose-salon/appointments", json=payload)
    assert r1.status_code == 201
    assert r2.status_code == 201
    d1 = r1.json()["data"]
    d2 = r2.json()["data"]
    assert d1["id"] == d2["id"]
    assert d1["status"] == "pending"
    assert d1["required_deposit_amount"] == 2000000

    # پیگیری با کد رهگیری و توکن مهمان (FR-002)
    track = client.get(
        f"/api/v1/salons/rose-salon/appointments/track/{d1['tracking_code']}",
        params={"guest_token": d1["guest_token"]},
    )
    assert track.status_code == 200
    assert track.json()["data"]["id"] == d1["id"]

    # منقضی‌کردن hold موقت و آزادشدن بازه (FR-036)
    store.appointments[d1["id"]]["hold_expires_at"] = datetime.now(timezone.utc) - timedelta(minutes=1)
    r3 = client.post(
        "/api/v1/salons/rose-salon/appointments",
        json={
            "start_at": start_iso,
            "services": [{"service_id": srv2, "staff_id": sty1}],
            "customer_full_name": "مشتری دوم",
            "customer_phone": "09128889900",
            "accepted_policy": True,
        },
    )
    assert r3.status_code == 201
    assert store.appointments[d1["id"]]["status"] == "cancelled"


def test_atomic_reschedule_cancellation_policy_and_status_transitions() -> None:
    store = InMemoryStore(seed=True)
    client = TestClient(create_app(store=store))

    tz = ZoneInfo("Asia/Tehran")
    srv1 = "60000000-0000-0000-0000-000000000001"
    sty1 = "30000000-0000-0000-0000-000000000002"
    cust_token = create_access_token("20000000-0000-0000-0000-000000000003", "+989120000003")
    mgr_token = create_access_token("20000000-0000-0000-0000-000000000001", "+989120000001")

    # ثبت نوبت ۱ در 09:00 و نوبت ۲ در 15:00
    t_09 = datetime(2026, 12, 1, 9, 0, tzinfo=tz).isoformat()
    t_15 = datetime(2026, 12, 1, 15, 0, tzinfo=tz).isoformat()
    t_1630 = datetime(2026, 12, 1, 16, 30, tzinfo=tz).isoformat()

    b1 = client.post(
        "/api/v1/salons/rose-salon/appointments",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={"start_at": t_09, "services": [{"service_id": srv1, "staff_id": sty1}], "accepted_policy": True},
    )
    b2 = client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={
            "start_at": t_15,
            "services": [{"service_id": srv1, "staff_id": sty1}],
            "customer_full_name": "مشتری حضوری",
            "customer_phone": "09124445566",
        },
    )
    assert b1.status_code == 201
    assert b2.status_code == 201
    app1_id = b1.json()["data"]["id"]

    # تلاش جابه‌جایی نوبت ۱ به بازه اشغال‌شده 15:00 -> شکست و حفظ نوبت قبلی (FR-042, BR-08)
    fail_resched = client.post(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/reschedule",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={"new_start_at": t_15},
    )
    assert fail_resched.status_code == 409
    assert store.appointments[app1_id]["start_at"] == datetime(2026, 12, 1, 9, 0, tzinfo=tz).astimezone(timezone.utc)

    # جابه‌جایی موفق به 16:30
    ok_resched = client.post(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/reschedule",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={"new_start_at": t_1630},
    )
    assert ok_resched.status_code == 200
    assert ok_resched.json()["data"]["jalali_start"]["local_time"] == "16:30"

    # تغییر وضعیت توسط مدیر: confirmed -> in_progress -> completed و رد لغو بعدی (R-11)
    s1 = client.patch(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/status",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={"to_status": "in_progress"},
    )
    assert s1.status_code == 200
    s2 = client.patch(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/status",
        headers={"Authorization": f"Bearer {mgr_token}"},
        json={"to_status": "completed"},
    )
    assert s2.status_code == 200

    cancel_completed = client.post(
        f"/api/v1/salons/rose-salon/appointments/{app1_id}/cancel",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={},
    )
    assert cancel_completed.status_code == 422

