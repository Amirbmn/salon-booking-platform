"""تست‌های احراز هویت، OTP، نشست، RBAC و جداسازی سالن‌ها (FR-001..FR-007, R-13, R-14)."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from common.validators import create_access_token


@pytest.mark.django_db
def test_otp_login_lockout_and_refresh_flow(api_client) -> None:
    req_res = api_client.post(
        "/api/v1/auth/otp/request",
        {"phone_number": "09129998877", "purpose": "login"},
        format="json",
    )
    assert req_res.status_code == 200
    otp_code = req_res.json()["data"]["dev_otp_code"]

    for _ in range(5):
        bad = api_client.post(
            "/api/v1/auth/otp/verify",
            {"phone_number": "09129998877", "code": "000000", "purpose": "login"},
            format="json",
        )
        assert bad.status_code == 401

    locked = api_client.post(
        "/api/v1/auth/otp/verify",
        {"phone_number": "09129998877", "code": otp_code, "purpose": "login"},
        format="json",
    )
    assert locked.status_code == 401

    req2 = api_client.post(
        "/api/v1/auth/otp/request",
        {"phone_number": "09129998877", "purpose": "login"},
        format="json",
    )
    code2 = req2.json()["data"]["dev_otp_code"]
    ver = api_client.post(
        "/api/v1/auth/otp/verify",
        {"phone_number": "09129998877", "code": code2, "purpose": "login", "full_name": "زهرا جدید"},
        format="json",
    )
    assert ver.status_code == 200
    tokens = ver.json()["data"]

    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access_token']}")
    me = api_client.get("/api/v1/auth/me")
    assert me.status_code == 200
    assert me.json()["data"]["full_name"] == "زهرا جدید"
    api_client.credentials()

    ref = api_client.post("/api/v1/auth/refresh", {"refresh_token": tokens["refresh_token"]}, format="json")
    assert ref.status_code == 200
    new_refresh = ref.json()["data"]["refresh_token"]

    out = api_client.post("/api/v1/auth/logout", {"refresh_token": new_refresh}, format="json")
    assert out.status_code == 200

    ref_after_logout = api_client.post("/api/v1/auth/refresh", {"refresh_token": new_refresh}, format="json")
    assert ref_after_logout.status_code == 401


@pytest.mark.django_db
def test_password_register_login_and_cross_salon_idor_blocked(api_client, salon_fixture) -> None:
    reg = api_client.post(
        "/api/v1/auth/register",
        {"phone_number": "09125554433", "full_name": "شیما تهرانی", "password": "StrongPassword123"},
        format="json",
    )
    assert reg.status_code == 201

    login = api_client.post(
        "/api/v1/auth/login",
        {"phone_number": "09125554433", "password": "StrongPassword123"},
        format="json",
    )
    assert login.status_code == 200

    u_mgr2 = salon_fixture["u_mgr2"]
    mgr2_token = create_access_token(str(u_mgr2.id), u_mgr2.phone_number)
    tz = ZoneInfo("Asia/Tehran")
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {mgr2_token}")
    res_cross = api_client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        {
            "start_at": datetime(2026, 12, 15, 9, 0, tzinfo=tz).isoformat(),
            "services": [{"service_id": str(salon_fixture["srv1"].id)}],
            "customer_full_name": "مشتری تست",
            "customer_phone": "09123334455",
        },
        format="json",
    )
    assert res_cross.status_code == 403

    u_cust = salon_fixture["u_cust"]
    cust_token = create_access_token(str(u_cust.id), u_cust.phone_number)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    res_cust = api_client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        {
            "start_at": datetime(2026, 12, 15, 9, 0, tzinfo=tz).isoformat(),
            "services": [{"service_id": str(salon_fixture["srv1"].id)}],
            "customer_full_name": "مشتری تست",
            "customer_phone": "09123334455",
        },
        format="json",
    )
    assert res_cust.status_code == 403

