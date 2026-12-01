"""تست‌های مدیریت سالن، کاتالوگ، گزارش داشبورد، تراکنش و سلامت سیستم."""

from __future__ import annotations

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest

from common.validators import create_access_token


@pytest.mark.django_db
def test_health_and_salon_management_endpoints(api_client, salon_fixture) -> None:
    health = api_client.get("/health")
    assert health.status_code == 200
    assert health.json()["data"]["status"] == "سالم"

    # دریافت اطلاعات عمومی سالن و خدمات
    assert api_client.get("/api/v1/salons/rose-salon").status_code == 200
    services = api_client.get("/api/v1/salons/rose-salon/services")
    assert services.status_code == 200
    assert len(services.json()["data"]) == 2

    # مشتری عادی نباید به گزارش داشبورد یا فهرست مشتریان دسترسی داشته باشد
    u_cust = salon_fixture["u_cust"]
    cust_token = create_access_token(str(u_cust.id), u_cust.phone_number)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {cust_token}")
    assert api_client.get("/api/v1/salons/rose-salon/reports/dashboard").status_code == 403
    assert api_client.get("/api/v1/salons/rose-salon/customers").status_code == 403

    # مدیر سالن دسترسی کامل دارد
    u_mgr = salon_fixture["u_mgr"]
    mgr_token = create_access_token(str(u_mgr.id), u_mgr.phone_number)
    api_client.credentials(HTTP_AUTHORIZATION=f"Bearer {mgr_token}")
    dash = api_client.get("/api/v1/salons/rose-salon/reports/dashboard?range=week")
    assert dash.status_code == 200
    assert dash.json()["data"]["total_appointments"] == 0

    # ثبت نوبت حضوری و ثبت تراکنش تسویه
    tz = ZoneInfo("Asia/Tehran")
    b = api_client.post(
        "/api/v1/salons/rose-salon/appointments/walk-in",
        {
            "start_at": datetime(2026, 12, 15, 10, 0, tzinfo=tz).isoformat(),
            "services": [{"service_id": str(salon_fixture["srv1"].id), "staff_id": str(salon_fixture["st_sty1"].id)}],
            "customer_full_name": "مشتری تست",
            "customer_phone": "09123334455",
        },
        format="json",
    )
    assert b.status_code == 201
    app_id = b.json()["data"]["id"]

    tx = api_client.post(
        f"/api/v1/salons/rose-salon/appointments/{app_id}/transactions",
        {"amount": 5000000, "transaction_type": "settlement", "payment_method": "pos_card"},
        format="json",
    )
    assert tx.status_code == 201
    assert tx.json()["data"]["payment_status"] == "paid"

