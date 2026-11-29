"""مخزن درون‌حافظه‌ای (Thread-Safe) مطابق با اسکیمای PostgreSQL برای اجرای محلی و تست‌های خودکار."""

from __future__ import annotations

import copy
import threading
import uuid
from datetime import datetime, time, timezone
from typing import Any

from app.core.exceptions import ConflictError


class InMemoryStore:
    """شبیه‌ساز کامل جداول، قیدهای ضدتداخل GIST و تریگرهای اسکیمای 001_initial_schema.sql."""

    def __init__(self, seed: bool = True) -> None:
        self.lock = threading.RLock()
        self.users: dict[str, dict[str, Any]] = {}
        self.otp_codes: list[dict[str, Any]] = []
        self.user_sessions: dict[str, dict[str, Any]] = {}
        self.salons: dict[str, dict[str, Any]] = {}
        self.working_hours: list[dict[str, Any]] = []
        self.salon_staff: dict[str, dict[str, Any]] = {}
        self.salon_customers: dict[str, dict[str, Any]] = {}
        self.services: dict[str, dict[str, Any]] = {}
        self.service_modifiers: dict[str, dict[str, Any]] = {}
        self.staff_services: list[dict[str, Any]] = []
        self.resources: dict[str, dict[str, Any]] = {}
        self.service_resources: list[dict[str, Any]] = []
        self.staff_shifts: list[dict[str, Any]] = []
        self.staff_time_offs: list[dict[str, Any]] = []
        self.discounts: dict[str, dict[str, Any]] = {}
        self.appointments: dict[str, dict[str, Any]] = {}
        self.appointment_services: dict[str, dict[str, Any]] = {}
        self.appointment_resource_allocations: list[dict[str, Any]] = []
        self.appointment_status_history: list[dict[str, Any]] = []
        self.guest_access_tokens: dict[str, dict[str, Any]] = {}
        self.notifications: list[dict[str, Any]] = []
        self.audit_logs: list[dict[str, Any]] = []
        if seed:
            self._seed_default_data()

    def _seed_default_data(self) -> None:
        now = datetime.now(timezone.utc)
        salon_id = "10000000-0000-0000-0000-000000000001"
        salon2_id = "10000000-0000-0000-0000-000000000002"

        self.salons[salon_id] = {
            "id": salon_id,
            "name": "سالن زیبایی رز",
            "slug": "rose-salon",
            "phone_number": "+982188000001",
            "timezone": "Asia/Tehran",
            "reminder_hours_before": 24,
            "default_cancellation_hours": 12,
            "default_reschedule_hours": 12,
            "default_deposit_type": "none",
            "default_deposit_value": 0,
            "hold_timeout_minutes": 15,
            "policy_version": 1,
            "cancellation_policy_text": "لغو تا ۱۲ ساعت قبل از نوبت رایگان است.",
            "is_active": True,
        }
        self.salons[salon2_id] = {
            "id": salon2_id,
            "name": "سالن زیبایی یاس",
            "slug": "yas-salon",
            "phone_number": "+982188000002",
            "timezone": "Asia/Tehran",
            "reminder_hours_before": 24,
            "default_cancellation_hours": 6,
            "default_reschedule_hours": 6,
            "default_deposit_type": "percentage",
            "default_deposit_value": 20,
            "hold_timeout_minutes": 15,
            "policy_version": 1,
            "cancellation_policy_text": "لغو تا ۶ ساعت قبل رایگان است.",
            "is_active": True,
        }

        for dow in range(6):
            self.working_hours.append({
                "salon_id": salon_id,
                "day_of_week": dow,
                "open_time": time(9, 0),
                "close_time": time(20, 0),
                "is_closed": False,
            })
        self.working_hours.append({
            "salon_id": salon_id,
            "day_of_week": 6,
            "open_time": None,
            "close_time": None,
            "is_closed": True,
        })

        # کاربران نمونه
        u_mgr = "20000000-0000-0000-0000-000000000001"
        u_sty1 = "20000000-0000-0000-0000-000000000002"
        u_cust = "20000000-0000-0000-0000-000000000003"
        u_rec = "20000000-0000-0000-0000-000000000004"
        u_sty2 = "20000000-0000-0000-0000-000000000005"
        u_mgr2 = "20000000-0000-0000-0000-000000000006"

        for uid, phone, name in [
            (u_mgr, "+989120000001", "سارا رضایی"),
            (u_sty1, "+989120000002", "نگین محمدی"),
            (u_cust, "+989120000003", "مهسا کریمی"),
            (u_rec, "+989120000004", "زهرا حسینی"),
            (u_sty2, "+989120000005", "الهام نوری"),
            (u_mgr2, "+989120000006", "مریم کاظمی"),
        ]:
            self.users[uid] = {
                "id": uid,
                "phone_number": phone,
                "full_name": name,
                "email": None,
                "password_hash": None,
                "is_phone_verified": True,
                "is_system_admin": False,
                "is_active": True,
                "created_at": now,
            }

        st_mgr = "30000000-0000-0000-0000-000000000001"
        st_sty1 = "30000000-0000-0000-0000-000000000002"
        st_rec = "30000000-0000-0000-0000-000000000003"
        st_sty2 = "30000000-0000-0000-0000-000000000004"
        st_mgr2 = "30000000-0000-0000-0000-000000000005"

        self.salon_staff[st_mgr] = {
            "id": st_mgr, "salon_id": salon_id, "user_id": u_mgr, "role": "manager",
            "display_name": "سارا رضایی", "permissions": {}, "is_bookable": False, "is_active": True,
        }
        self.salon_staff[st_sty1] = {
            "id": st_sty1, "salon_id": salon_id, "user_id": u_sty1, "role": "stylist",
            "display_name": "نگین محمدی", "permissions": {}, "is_bookable": True, "is_active": True,
        }
        self.salon_staff[st_rec] = {
            "id": st_rec, "salon_id": salon_id, "user_id": u_rec, "role": "receptionist",
            "display_name": "زهرا حسینی", "permissions": {"can_book": True, "can_cancel": True},
            "is_bookable": False, "is_active": True,
        }
        self.salon_staff[st_sty2] = {
            "id": st_sty2, "salon_id": salon_id, "user_id": u_sty2, "role": "stylist",
            "display_name": "الهام نوری", "permissions": {}, "is_bookable": True, "is_active": True,
        }
        self.salon_staff[st_mgr2] = {
            "id": st_mgr2, "salon_id": salon2_id, "user_id": u_mgr2, "role": "manager",
            "display_name": "مریم کاظمی", "permissions": {}, "is_bookable": False, "is_active": True,
        }

        cust_id = "40000000-0000-0000-0000-000000000001"
        self.salon_customers[cust_id] = {
            "id": cust_id,
            "salon_id": salon_id,
            "user_id": u_cust,
            "full_name": "مهسا کریمی",
            "phone_number": "+989120000003",
            "marketing_opt_in": True,
            "is_blocked": False,
        }

        srv1 = "60000000-0000-0000-0000-000000000001"
        srv2 = "60000000-0000-0000-0000-000000000002"
        self.services[srv1] = {
            "id": srv1, "salon_id": salon_id, "title": "کوتاهی ژورنالی",
            "base_duration_minutes": 60, "buffer_before_minutes": 0, "buffer_after_minutes": 15,
            "pricing_type": "fixed", "base_price": 5000000, "max_price": None,
            "estimation_note": "قیمت قطعی برای قد موی متوسط",
            "deposit_type": "inherit", "deposit_value": None, "cancellation_hours_override": None,
            "is_active": True,
        }
        self.services[srv2] = {
            "id": srv2, "salon_id": salon_id, "title": "رنگ و مش",
            "base_duration_minutes": 90, "buffer_before_minutes": 0, "buffer_after_minutes": 15,
            "pricing_type": "range", "base_price": 12000000, "max_price": 25000000,
            "estimation_note": "قیمت نهایی بر اساس حجم و قد مو در سالن تعیین می‌شود.",
            "deposit_type": "fixed", "deposit_value": 2000000, "cancellation_hours_override": 24,
            "is_active": True,
        }

        mod1 = "61000000-0000-0000-0000-000000000001"
        self.service_modifiers[mod1] = {
            "id": mod1, "salon_id": salon_id, "service_id": srv2,
            "group_name": "طول مو", "option_name": "بلند (تا کمر)",
            "extra_duration_minutes": 30, "extra_price_min": 5000000, "extra_price_max": 8000000,
            "is_active": True,
        }

        self.staff_services.extend([
            {"salon_id": salon_id, "staff_id": st_sty1, "service_id": srv1, "custom_duration_minutes": None, "custom_price": None, "is_active": True},
            {"salon_id": salon_id, "staff_id": st_sty1, "service_id": srv2, "custom_duration_minutes": None, "custom_price": None, "is_active": True},
            {"salon_id": salon_id, "staff_id": st_sty2, "service_id": srv1, "custom_duration_minutes": None, "custom_price": None, "is_active": True},
        ])

        res1 = "70000000-0000-0000-0000-000000000001"
        self.resources[res1] = {
            "id": res1, "salon_id": salon_id, "name": "صندلی VIP کوتاهی",
            "resource_type": "chair", "capacity": 1, "is_active": True,
        }
        self.service_resources.append({
            "salon_id": salon_id, "service_id": srv1, "resource_id": res1, "required_quantity": 1,
        })

        # شیفت شنبه تا پنج‌شنبه (0..5) برای هر دو آرایشگر
        for st_id in (st_sty1, st_sty2):
            for dow in range(6):
                self.staff_shifts.append({
                    "salon_id": salon_id,
                    "staff_id": st_id,
                    "day_of_week": dow,
                    "start_time": time(9, 0),
                    "end_time": time(18, 0),
                    "break_start_time": time(13, 0),
                    "break_end_time": time(14, 0),
                    "is_working": True,
                })


class InMemoryAuthRepository:
    def __init__(self, store: InMemoryStore) -> None:
        self.store = store

    def get_user_by_phone(self, phone_number: str) -> dict[str, Any] | None:
        with self.store.lock:
            for user in self.store.users.values():
                if user["phone_number"] == phone_number:
                    return copy.deepcopy(user)
            return None

    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        with self.store.lock:
            u = self.store.users.get(user_id)
            return copy.deepcopy(u) if u else None

    def create_user(
        self,
        phone_number: str,
        full_name: str,
        password_hash: str | None = None,
        email: str | None = None,
        is_phone_verified: bool = False,
    ) -> dict[str, Any]:
        with self.store.lock:
            for user in self.store.users.values():
                if user["phone_number"] == phone_number:
                    raise ConflictError("این شماره موبایل قبلاً ثبت شده است.", code="PHONE_EXISTS")
            uid = str(uuid.uuid4())
            user = {
                "id": uid,
                "phone_number": phone_number,
                "full_name": full_name,
                "email": email,
                "password_hash": password_hash,
                "is_phone_verified": is_phone_verified,
                "is_system_admin": False,
                "is_active": True,
                "created_at": datetime.now(timezone.utc),
            }
            self.store.users[uid] = user
            return copy.deepcopy(user)

    def mark_phone_verified(self, user_id: str) -> None:
        with self.store.lock:
            if user_id in self.store.users:
                self.store.users[user_id]["is_phone_verified"] = True

    def create_otp(self, phone_number: str, code_hash: str, purpose: str, expires_at: datetime) -> dict[str, Any]:
        with self.store.lock:
            row = {
                "id": str(uuid.uuid4()),
                "phone_number": phone_number,
                "code_hash": code_hash,
                "purpose": purpose,
                "attempts_count": 0,
                "max_attempts": 5,
                "expires_at": expires_at,
                "consumed_at": None,
                "created_at": datetime.now(timezone.utc),
            }
            self.store.otp_codes.append(row)
            return copy.deepcopy(row)

    def get_latest_active_otp(self, phone_number: str, purpose: str) -> dict[str, Any] | None:
        with self.store.lock:
            matches = [
                o for o in self.store.otp_codes
                if o["phone_number"] == phone_number and o["purpose"] == purpose and o["consumed_at"] is None
            ]
            if not matches:
                return None
            matches.sort(key=lambda x: x["created_at"], reverse=True)
            return copy.deepcopy(matches[0])

    def increment_otp_attempts(self, otp_id: str) -> int:
        with self.store.lock:
            for o in self.store.otp_codes:
                if o["id"] == otp_id:
                    if o["attempts_count"] < o["max_attempts"]:
                        o["attempts_count"] += 1
                    return o["attempts_count"]
            return 999

    def consume_otp(self, otp_id: str) -> None:
        with self.store.lock:
            for o in self.store.otp_codes:
                if o["id"] == otp_id:
                    o["consumed_at"] = datetime.now(timezone.utc)

    def create_session(
        self,
        user_id: str,
        refresh_token_hash: str,
        expires_at: datetime,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        with self.store.lock:
            sid = str(uuid.uuid4())
            row = {
                "id": sid,
                "user_id": user_id,
                "refresh_token_hash": refresh_token_hash,
                "user_agent": user_agent,
                "ip_address": ip_address,
                "expires_at": expires_at,
                "revoked_at": None,
                "created_at": datetime.now(timezone.utc),
            }
            self.store.user_sessions[sid] = row
            return copy.deepcopy(row)

    def get_session_by_hash(self, refresh_token_hash: str) -> dict[str, Any] | None:
        with self.store.lock:
            for s in self.store.user_sessions.values():
                if s["refresh_token_hash"] == refresh_token_hash:
                    return copy.deepcopy(s)
            return None

    def revoke_session(self, session_id: str) -> None:
        with self.store.lock:
            if session_id in self.store.user_sessions:
                self.store.user_sessions[session_id]["revoked_at"] = datetime.now(timezone.utc)

    def get_user_staff_memberships(self, user_id: str) -> list[dict[str, Any]]:
        with self.store.lock:
            res = []
            for st in self.store.salon_staff.values():
                salon = self.store.salons.get(st["salon_id"])
                if st["user_id"] == user_id and st["is_active"] and salon and salon["is_active"]:
                    item = copy.deepcopy(st)
                    item["salon_slug"] = salon["slug"]
                    item["salon_name"] = salon["name"]
                    res.append(item)
            return res

    def get_staff_membership(self, salon_id: str, user_id: str) -> dict[str, Any] | None:
        with self.store.lock:
            for st in self.store.salon_staff.values():
                if st["salon_id"] == salon_id and st["user_id"] == user_id and st["is_active"]:
                    return copy.deepcopy(st)
            return None

    def get_salon_customer_by_user(self, salon_id: str, user_id: str) -> dict[str, Any] | None:
        with self.store.lock:
            for c in self.store.salon_customers.values():
                if c["salon_id"] == salon_id and c.get("user_id") == user_id:
                    return copy.deepcopy(c)
            return None

    def get_guest_token(self, token_hash: str) -> dict[str, Any] | None:
        with self.store.lock:
            tok = self.store.guest_access_tokens.get(token_hash)
            return copy.deepcopy(tok) if tok else None

    def create_guest_token(
        self, salon_id: str, appointment_id: str, token_hash: str, expires_at: datetime
    ) -> dict[str, Any]:
        with self.store.lock:
            row = {
                "id": str(uuid.uuid4()),
                "salon_id": salon_id,
                "appointment_id": appointment_id,
                "token_hash": token_hash,
                "expires_at": expires_at,
                "revoked_at": None,
                "created_at": datetime.now(timezone.utc),
            }
            self.store.guest_access_tokens[token_hash] = row
            return copy.deepcopy(row)

    def insert_audit_log(
        self,
        salon_id: str | None,
        actor_user_id: str | None,
        request_id: str,
        action: str,
        entity_type: str,
        entity_id: str | None = None,
        old_values: dict[str, Any] | None = None,
        new_values: dict[str, Any] | None = None,
        ip_address: str | None = None,
    ) -> None:
        with self.store.lock:
            self.store.audit_logs.append({
                "id": str(uuid.uuid4()),
                "salon_id": salon_id,
                "actor_user_id": actor_user_id,
                "request_id": request_id,
                "action": action,
                "entity_type": entity_type,
                "entity_id": entity_id,
                "old_values": copy.deepcopy(old_values),
                "new_values": copy.deepcopy(new_values),
                "ip_address": ip_address,
                "created_at": datetime.now(timezone.utc),
            })


class InMemoryBookingRepository:
    def __init__(self, store: InMemoryStore) -> None:
        self.store = store

    @staticmethod
    def _overlaps(s1: datetime, e1: datetime, s2: datetime, e2: datetime) -> bool:
        return s1 < e2 and e1 > s2

    def get_salon_by_slug(self, slug: str) -> dict[str, Any] | None:
        with self.store.lock:
            for s in self.store.salons.values():
                if s["slug"] == slug and s["is_active"]:
                    return copy.deepcopy(s)
            return None

    def get_salon_by_id(self, salon_id: str) -> dict[str, Any] | None:
        with self.store.lock:
            s = self.store.salons.get(salon_id)
            return copy.deepcopy(s) if s and s["is_active"] else None

    def get_working_hours(self, salon_id: str, day_of_week: int) -> dict[str, Any] | None:
        with self.store.lock:
            for wh in self.store.working_hours:
                if wh["salon_id"] == salon_id and wh["day_of_week"] == day_of_week:
                    return copy.deepcopy(wh)
            return None

    def get_services_by_ids(self, salon_id: str, service_ids: list[str]) -> list[dict[str, Any]]:
        with self.store.lock:
            return [
                copy.deepcopy(s) for s in self.store.services.values()
                if s["salon_id"] == salon_id and s["id"] in service_ids and s["is_active"]
            ]

    def get_modifiers_by_ids(self, salon_id: str, modifier_ids: list[str]) -> list[dict[str, Any]]:
        with self.store.lock:
            return [
                copy.deepcopy(m) for m in self.store.service_modifiers.values()
                if m["salon_id"] == salon_id and m["id"] in modifier_ids and m["is_active"]
            ]

    def get_qualified_staff_for_services(self, salon_id: str, service_ids: list[str]) -> list[dict[str, Any]]:
        with self.store.lock:
            res = []
            for ss in self.store.staff_services:
                if ss["salon_id"] == salon_id and ss["service_id"] in service_ids and ss["is_active"]:
                    st = self.store.salon_staff.get(ss["staff_id"])
                    if st and st["is_active"] and st["is_bookable"]:
                        row = copy.deepcopy(ss)
                        row["display_name"] = st["display_name"]
                        row["role"] = st["role"]
                        res.append(row)
            return res

    def get_staff_shifts_for_day(self, salon_id: str, staff_ids: list[str], day_of_week: int) -> list[dict[str, Any]]:
        with self.store.lock:
            return [
                copy.deepcopy(sh) for sh in self.store.staff_shifts
                if sh["salon_id"] == salon_id and sh["staff_id"] in staff_ids and sh["day_of_week"] == day_of_week
            ]

    def get_time_offs_in_range(
        self, salon_id: str, staff_ids: list[str], range_start: datetime, range_end: datetime
    ) -> list[dict[str, Any]]:
        with self.store.lock:
            return [
                copy.deepcopy(to) for to in self.store.staff_time_offs
                if to["salon_id"] == salon_id
                and (to["staff_id"] is None or to["staff_id"] in staff_ids)
                and self._overlaps(to["start_at"], to["end_at"], range_start, range_end)
            ]

    def get_active_staff_slots_in_range(
        self,
        salon_id: str,
        staff_ids: list[str],
        range_start: datetime,
        range_end: datetime,
        exclude_appointment_id: str | None = None,
    ) -> list[dict[str, Any]]:
        with self.store.lock:
            return [
                copy.deepcopy(aps) for aps in self.store.appointment_services.values()
                if aps["salon_id"] == salon_id
                and aps["staff_id"] in staff_ids
                and aps["is_active_slot"]
                and (exclude_appointment_id is None or aps["appointment_id"] != exclude_appointment_id)
                and self._overlaps(aps["block_start"], aps["block_end"], range_start, range_end)
            ]

    def get_service_resources(self, salon_id: str, service_ids: list[str]) -> list[dict[str, Any]]:
        with self.store.lock:
            res = []
            for sr in self.store.service_resources:
                if sr["salon_id"] == salon_id and sr["service_id"] in service_ids:
                    r = self.store.resources.get(sr["resource_id"])
                    if r and r["is_active"]:
                        row = copy.deepcopy(sr)
                        row["resource_name"] = r["name"]
                        row["capacity"] = r["capacity"]
                        res.append(row)
            return res

    def get_active_resource_allocations_in_range(
        self,
        salon_id: str,
        resource_ids: list[str],
        range_start: datetime,
        range_end: datetime,
        exclude_appointment_id: str | None = None,
    ) -> list[dict[str, Any]]:
        with self.store.lock:
            res = []
            for ara in self.store.appointment_resource_allocations:
                if (
                    ara["salon_id"] == salon_id
                    and ara["resource_id"] in resource_ids
                    and ara["is_active_slot"]
                    and self._overlaps(ara["block_start"], ara["block_end"], range_start, range_end)
                ):
                    aps = self.store.appointment_services.get(ara["appointment_service_id"])
                    if exclude_appointment_id and aps and aps["appointment_id"] == exclude_appointment_id:
                        continue
                    res.append(copy.deepcopy(ara))
            return res

    def get_discount_by_code(self, salon_id: str, code: str) -> dict[str, Any] | None:
        with self.store.lock:
            target = code.strip().upper()
            for d in self.store.discounts.values():
                if d["salon_id"] == salon_id and d["code"].upper() == target and d["is_active"]:
                    return copy.deepcopy(d)
            return None

    def upsert_salon_customer(
        self, salon_id: str, full_name: str, phone_number: str, user_id: str | None = None
    ) -> dict[str, Any]:
        with self.store.lock:
            for c in self.store.salon_customers.values():
                if c["salon_id"] == salon_id and c["phone_number"] == phone_number:
                    if user_id and not c.get("user_id"):
                        c["user_id"] = user_id
                    if full_name:
                        c["full_name"] = full_name
                    return copy.deepcopy(c)
            cid = str(uuid.uuid4())
            cust = {
                "id": cid,
                "salon_id": salon_id,
                "user_id": user_id,
                "full_name": full_name,
                "phone_number": phone_number,
                "marketing_opt_in": False,
                "is_blocked": False,
            }
            self.store.salon_customers[cid] = cust
            return copy.deepcopy(cust)

    def get_appointment_by_idempotency(self, salon_id: str, idempotency_key: str) -> dict[str, Any] | None:
        with self.store.lock:
            for a in self.store.appointments.values():
                if a["salon_id"] == salon_id and a.get("idempotency_key") == idempotency_key:
                    return copy.deepcopy(a)
            return None

    def _assert_no_exclusion_conflict(
        self,
        salon_id: str,
        service_items: list[dict[str, Any]],
        resource_allocations: list[dict[str, Any]],
        exclude_appointment_id: str | None = None,
    ) -> None:
        for item in service_items:
            for existing in self.store.appointment_services.values():
                if (
                    existing["salon_id"] == salon_id
                    and existing["staff_id"] == item["staff_id"]
                    and existing["is_active_slot"]
                    and existing["appointment_id"] != exclude_appointment_id
                    and self._overlaps(
                        item["block_start"], item["block_end"],
                        existing["block_start"], existing["block_end"],
                    )
                ):
                    raise ConflictError("بازه زمانی انتخاب‌شده هم‌اکنون پر شده است.", code="SLOT_CONFLICT")

        for alloc in resource_allocations:
            for existing_a in self.store.appointment_resource_allocations:
                if (
                    existing_a["salon_id"] == salon_id
                    and existing_a["resource_id"] == alloc["resource_id"]
                    and existing_a["resource_unit_no"] == alloc["resource_unit_no"]
                    and existing_a["is_active_slot"]
                ):
                    aps = self.store.appointment_services.get(existing_a["appointment_service_id"])
                    if exclude_appointment_id and aps and aps["appointment_id"] == exclude_appointment_id:
                        continue
                    if self._overlaps(
                        alloc["block_start"], alloc["block_end"],
                        existing_a["block_start"], existing_a["block_end"],
                    ):
                        raise ConflictError("منبع مورد نیاز در این بازه زمانی پر است.", code="SLOT_CONFLICT")

    def create_appointment_atomic(
        self,
        salon_id: str,
        appointment_data: dict[str, Any],
        service_items: list[dict[str, Any]],
        resource_allocations: list[dict[str, Any]],
        history_entry: dict[str, Any],
        notification_entry: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        with self.store.lock:
            idem = appointment_data.get("idempotency_key")
            if idem:
                for a in self.store.appointments.values():
                    if a["salon_id"] == salon_id and a.get("idempotency_key") == idem:
                        raise ConflictError("درخواست رزرو تکراری شناسایی شد.", code="DUPLICATE_BOOKING")

            self._assert_no_exclusion_conflict(salon_id, service_items, resource_allocations)

            app_copy = copy.deepcopy(appointment_data)
            app_copy["salon_id"] = salon_id
            app_copy["created_at"] = datetime.now(timezone.utc)
            app_copy["updated_at"] = app_copy["created_at"]
            self.store.appointments[app_copy["id"]] = app_copy

            for item in service_items:
                item_copy = copy.deepcopy(item)
                item_copy["salon_id"] = salon_id
                item_copy["appointment_id"] = app_copy["id"]
                item_copy["is_active_slot"] = app_copy["status"] in ("pending", "confirmed", "in_progress")
                self.store.appointment_services[item_copy["id"]] = item_copy

            for alloc in resource_allocations:
                alloc_copy = copy.deepcopy(alloc)
                alloc_copy["salon_id"] = salon_id
                alloc_copy["is_active_slot"] = app_copy["status"] in ("pending", "confirmed", "in_progress")
                self.store.appointment_resource_allocations.append(alloc_copy)

            self.store.appointment_status_history.append({
                "id": str(uuid.uuid4()),
                "salon_id": salon_id,
                "appointment_id": app_copy["id"],
                **copy.deepcopy(history_entry),
                "created_at": datetime.now(timezone.utc),
            })

            if notification_entry:
                self.store.notifications.append({
                    "id": str(uuid.uuid4()),
                    "salon_id": salon_id,
                    "appointment_id": app_copy["id"],
                    "status": "queued",
                    **copy.deepcopy(notification_entry),
                })

            if app_copy.get("discount_id") and app_copy["discount_id"] in self.store.discounts:
                self.store.discounts[app_copy["discount_id"]]["used_count"] += 1

            return copy.deepcopy(app_copy)

    def get_appointment_detail(self, salon_id: str, appointment_id: str) -> dict[str, Any] | None:
        with self.store.lock:
            app = self.store.appointments.get(appointment_id)
            if not app or app["salon_id"] != salon_id:
                return None
            out = copy.deepcopy(app)
            services = [
                copy.deepcopy(s) for s in self.store.appointment_services.values()
                if s["appointment_id"] == appointment_id and s["salon_id"] == salon_id
            ]
            services.sort(key=lambda x: x["sequence_order"])
            out["services"] = services
            return out

    def get_appointment_by_tracking_code(self, salon_id: str, tracking_code: str) -> dict[str, Any] | None:
        with self.store.lock:
            for app in self.store.appointments.values():
                if app["salon_id"] == salon_id and app["tracking_code"] == tracking_code:
                    return self.get_appointment_detail(salon_id, app["id"])
            return None

    def list_customer_appointments(self, salon_id: str, salon_customer_id: str) -> list[dict[str, Any]]:
        with self.store.lock:
            res = [
                copy.deepcopy(a) for a in self.store.appointments.values()
                if a["salon_id"] == salon_id and a["salon_customer_id"] == salon_customer_id
            ]
            res.sort(key=lambda x: x["start_at"], reverse=True)
            return res

    def _sync_active_slots(self, appointment_id: str, new_status: str) -> None:
        active = new_status in ("pending", "confirmed", "in_progress")
        affected_service_ids = set()
        for aps in self.store.appointment_services.values():
            if aps["appointment_id"] == appointment_id:
                aps["is_active_slot"] = active
                affected_service_ids.add(aps["id"])
        for ara in self.store.appointment_resource_allocations:
            if ara["appointment_service_id"] in affected_service_ids:
                ara["is_active_slot"] = active

    def update_appointment_status(
        self,
        salon_id: str,
        appointment_id: str,
        new_status: str,
        history_entry: dict[str, Any],
        notification_entry: dict[str, Any] | None = None,
        audit_entry: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        with self.store.lock:
            app = self.store.appointments[appointment_id]
            app["status"] = new_status
            app["updated_at"] = datetime.now(timezone.utc)
            self._sync_active_slots(appointment_id, new_status)

            self.store.appointment_status_history.append({
                "id": str(uuid.uuid4()),
                "salon_id": salon_id,
                "appointment_id": appointment_id,
                **copy.deepcopy(history_entry),
                "created_at": datetime.now(timezone.utc),
            })
            if notification_entry:
                self.store.notifications.append({
                    "id": str(uuid.uuid4()),
                    "salon_id": salon_id,
                    "appointment_id": appointment_id,
                    "status": "queued",
                    **copy.deepcopy(notification_entry),
                })
            if audit_entry:
                self.store.audit_logs.append({
                    "id": str(uuid.uuid4()),
                    "salon_id": salon_id,
                    "entity_id": appointment_id,
                    **copy.deepcopy(audit_entry),
                    "created_at": datetime.now(timezone.utc),
                })
            return copy.deepcopy(app)

    def reschedule_appointment_atomic(
        self,
        salon_id: str,
        appointment_id: str,
        new_start_at: datetime,
        new_end_at: datetime,
        new_service_items: list[dict[str, Any]],
        new_resource_allocations: list[dict[str, Any]],
        history_entry: dict[str, Any],
        notification_entry: dict[str, Any] | None = None,
        audit_entry: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        with self.store.lock:
            self._assert_no_exclusion_conflict(
                salon_id, new_service_items, new_resource_allocations, exclude_appointment_id=appointment_id
            )
            old_aps_ids = [
                sid for sid, aps in self.store.appointment_services.items()
                if aps["appointment_id"] == appointment_id and aps["salon_id"] == salon_id
            ]
            for sid in old_aps_ids:
                del self.store.appointment_services[sid]
            self.store.appointment_resource_allocations = [
                ara for ara in self.store.appointment_resource_allocations
                if ara["appointment_service_id"] not in old_aps_ids
            ]

            app = self.store.appointments[appointment_id]
            app["start_at"] = new_start_at
            app["end_at"] = new_end_at
            app["updated_at"] = datetime.now(timezone.utc)

            for item in new_service_items:
                item_copy = copy.deepcopy(item)
                item_copy["salon_id"] = salon_id
                item_copy["appointment_id"] = appointment_id
                item_copy["is_active_slot"] = True
                self.store.appointment_services[item_copy["id"]] = item_copy

            for alloc in new_resource_allocations:
                alloc_copy = copy.deepcopy(alloc)
                alloc_copy["salon_id"] = salon_id
                alloc_copy["is_active_slot"] = True
                self.store.appointment_resource_allocations.append(alloc_copy)

            self.store.appointment_status_history.append({
                "id": str(uuid.uuid4()),
                "salon_id": salon_id,
                "appointment_id": appointment_id,
                **copy.deepcopy(history_entry),
                "created_at": datetime.now(timezone.utc),
            })
            return copy.deepcopy(app)

    def expire_pending_holds(self, now: datetime) -> int:
        with self.store.lock:
            count = 0
            for app in self.store.appointments.values():
                if (
                    app["status"] == "pending"
                    and app.get("hold_expires_at") is not None
                    and app["hold_expires_at"] <= now
                ):
                    app["status"] = "cancelled"
                    app["updated_at"] = now
                    self._sync_active_slots(app["id"], "cancelled")
                    count += 1
            return count

