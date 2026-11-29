"""تست‌های احراز هویت، OTP، نشست، RBAC و جداسازی سالن‌ها (FR-001..FR-007, R-13, R-14)."""

from __future__ import annotations

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.main import create_app
from app.repositories.memory_repos import InMemoryStore


def test_otp_login_lockout_and_refresh_flow() -> None:
    store = InMemoryStore(seed=True)
    client = TestClient(create_app(store=store))

    # درخواست OTP
    req_res = client.post(
        "/api/v1/auth/otp/request",
        json={"phone_number": "09129998877", "purpose": "login"},
    )
    assert req_res.status_code == 200
    otp_code = req_res.json()["data"]["dev_otp_code"]

    # ۵ تلاش اشتباه باید به قفل‌شدن OTP منجر شود
    for _ in range(5):
        bad = client.post(
            "/api/v1/auth/otp/verify",
            json={"phone_number": "09129998877", "code": "000000", "purpose": "login"},
        )
        assert bad.status_code == 401

    # حتی کد درست پس از ۵ تلاش نامعتبر رد می‌شود
    locked = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone_number": "09129998877", "code": otp_code, "purpose": "login"},
    )
    assert locked.status_code == 401

    # درخواست کد جدید و ورود موفق
    req2 = client.post(
        "/api/v1/auth/otp/request",
        json={"phone_number": "09129998877", "purpose": "login"},
    )
    code2 = req2.json()["data"]["dev_otp_code"]
    ver = client.post(
        "/api/v1/auth/otp/verify",
        json={"phone_number": "09129998877", "code": code2, "purpose": "login", "full_name": "زهرا جدید"},
    )
    assert ver.status_code == 200
    tokens = ver.json()["data"]
    assert tokens["access_token"]
    assert tokens["refresh_token"]

    # بررسی /me
    me = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {tokens['access_token']}"})
    assert me.status_code == 200
    assert me.json()["data"]["full_name"] == "زهرا جدید"

    # تمدید و خروج
    ref = client.post("/api/v1/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    assert ref.status_code == 200
    new_refresh = ref.json()["data"]["refresh_token"]

    out = client.post("/api/v1/auth/logout", json={"refresh_token": new_refresh})
    assert out.status_code == 200
    ref_after_logout = client.post("/api/v1/auth/refresh", json={"refresh_token": new_refresh})
    assert ref_after_logout.status_code == 401


def test_password_register_login_and_cross_salon_idor_blocked() -> None:
    store = InMemoryStore(seed=True)
    client = TestClient(create_app(store=store))

    # ثبت‌نام و ورود با رمز عبور
    reg = client.post(
        "/api/v1/auth/register",
        json={"phone_number": "09125554433", "full_name": "شیما تهرانی", "password": "StrongPassword123"},
    )
    assert reg.status_code == 201
    login = client.post(
        "/api/v1/auth/login",
        json={"phone_number": "09125554433", "password": "StrongPassword123"},
    )
    assert login.status_code == 200

    # مدیر سالن یاس (u_mgr2) نباید بتواند در سالن رز (rose-salon) نوبت حضوری ثبت کند (R-13)
    mgr2_token = create_access_token("20000000-0000-0000-0000-000000000006", "+989120000006")
    tz = ZoneInfo("Asia/Tehran")
    res_cross = client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        headers={"Authorization": f"Bearer {mgr2_token}"},
        json={
            "start_at": datetime(2026, 12, 1, 9, 0, tzinfo=tz).isoformat(),
            "services": [{"service_id": "60000000-0000-0000-0000-000000000001"}],
            "customer_full_name": "مشتری تست",
            "customer_phone": "09123334455",
        },
    )
    assert res_cross.status_code == 403

    # مشتری عادی هم نباید بتواند نوبت حضوری ثبت کند (R-14)
    cust_token = create_access_token("20000000-0000-0000-0000-000000000003", "+989120000003")
    res_cust = client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        headers={"Authorization": f"Bearer {cust_token}"},
        json={
            "start_at": datetime(2026, 12, 1, 9, 0, tzinfo=tz).isoformat(),
            "services": [{"service_id": "60000000-0000-0000-0000-000000000001"}],
            "customer_full_name": "مشتری تست",
            "customer_phone": "09123334455",
        },
    )
    assert res_cust.status_code == 403

