"""موتور محاسبه ظرفیت، تقویم شمسی و بازه‌های آزاد (FR-019..FR-023, FR-026..FR-029, BR-01, BR-04, R-09)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any

from app.core.exceptions import ConflictError, NotFoundError, ValidationError
from app.repositories.interfaces import SalonBookingRepositoryProtocol
from app.utils.jalali import (
    combine_local_to_utc,
    local_day_bounds_utc,
    parse_jalali_date,
    python_weekday_to_salon_dow,
    to_jalali_display,
)


@dataclass
class PlannedServiceStep:
    id: str
    service_id: str
    staff_id: str
    staff_name: str
    sequence_order: int
    service_title_snapshot: str
    selected_modifiers_snapshot: list[dict[str, Any]]
    planned_duration_minutes: int
    buffer_before_minutes: int
    buffer_after_minutes: int
    booked_price: int
    max_price: int
    start_at: datetime
    end_at: datetime
    block_start: datetime
    block_end: datetime


@dataclass
class PlannedResourceAllocation:
    appointment_service_id: str
    resource_id: str
    resource_unit_no: int
    block_start: datetime
    block_end: datetime


@dataclass
class AllocationPlan:
    salon: dict[str, Any]
    start_at: datetime
    end_at: datetime
    service_steps: list[PlannedServiceStep]
    resource_allocations: list[PlannedResourceAllocation]
    total_booked_amount: int
    total_max_amount: int
    required_deposit_amount: int
    estimation_notes: list[str]


class AvailabilityService:
    SLOT_STEP_MINUTES = 15

    def __init__(self, repo: SalonBookingRepositoryProtocol) -> None:
        self.repo = repo

    @staticmethod
    def _overlaps(s1: datetime, e1: datetime, s2: datetime, e2: datetime) -> bool:
        return s1 < e2 and e1 > s2

    def get_available_slots(
        self,
        salon_slug: str,
        service_ids: list[str],
        jalali_date: str | None = None,
        gregorian_date: date | None = None,
        modifier_ids: list[str] | None = None,
        staff_id: str | None = None,
        step_minutes: int = SLOT_STEP_MINUTES,
    ) -> dict[str, Any]:
        salon = self.repo.get_salon_by_slug(salon_slug)
        if not salon:
            raise NotFoundError("سالن مورد نظر یافت نشد.")
        if not service_ids:
            raise ValidationError("حداقل یک خدمت باید انتخاب شود.")

        tz_name = salon["timezone"]
        if jalali_date:
            target_date = parse_jalali_date(jalali_date)
        elif gregorian_date:
            target_date = gregorian_date
        else:
            raise ValidationError("تاریخ شمسی (jalali_date) یا میلادی (date) الزامی است.")

        dow = python_weekday_to_salon_dow(target_date.weekday())
        wh = self.repo.get_working_hours(salon["id"], dow)
        if not wh or wh["is_closed"]:
            return {
                "salon_id": salon["id"],
                "salon_name": salon["name"],
                "is_closed": True,
                "slots": [],
                "message": "سالن در این روز تعطیل است.",
            }

        day_open_utc = combine_local_to_utc(target_date, wh["open_time"], tz_name)
        day_close_utc = combine_local_to_utc(target_date, wh["close_time"], tz_name)
        day_start_utc, day_end_utc = local_day_bounds_utc(target_date, tz_name)

        ctx = self._load_planning_context(
            salon=salon,
            service_ids=service_ids,
            modifier_ids=modifier_ids or [],
            range_start=day_start_utc,
            range_end=day_end_utc,
            target_date=target_date,
        )

        slots: list[dict[str, Any]] = []
        cursor = day_open_utc
        step_delta = timedelta(minutes=step_minutes)
        now_utc = datetime.now(timezone.utc)

        while cursor < day_close_utc:
            if cursor > now_utc:
                requested_items = [{"service_id": sid, "staff_id": staff_id, "modifier_ids": modifier_ids or []} for sid in service_ids]
                plan = self._try_build_plan_in_context(
                    ctx=ctx,
                    start_at=cursor,
                    requested_items=requested_items,
                    day_open_utc=day_open_utc,
                    day_close_utc=day_close_utc,
                    target_date=target_date,
                )
                if plan is not None:
                    slots.append({
                        "start_at": plan.start_at.isoformat(),
                        "end_at": plan.end_at.isoformat(),
                        "jalali": to_jalali_display(plan.start_at, tz_name),
                        "end_local_time": to_jalali_display(plan.end_at, tz_name)["local_time"],
                        "total_duration_minutes": int((plan.end_at - plan.start_at).total_seconds() // 60),
                        "assigned_stylists": [
                            {"service_id": s.service_id, "staff_id": s.staff_id, "staff_name": s.staff_name}
                            for s in plan.service_steps
                        ],
                    })
            cursor += step_delta

        # خلاصه حدود قیمت و برآورد (FR-012)
        total_min, total_max, est_notes = self._estimate_totals(ctx, service_ids, modifier_ids or [])

        return {
            "salon_id": salon["id"],
            "salon_name": salon["name"],
            "is_closed": False,
            "estimated_price_min": total_min,
            "estimated_price_max": total_max,
            "estimation_notes": est_notes,
            "slots": slots,
        }

    def validate_and_build_allocation_plan(
        self,
        salon: dict[str, Any],
        start_at: datetime,
        requested_items: list[dict[str, Any]],
        exclude_appointment_id: str | None = None,
    ) -> AllocationPlan:
        """اعتبارسنجی قطعی ظرفیت و ساخت برنامه تخصیص آرایشگر و منابع مشترک."""
        tz_name = salon["timezone"]
        local_dt = start_at.astimezone(__import__("zoneinfo").ZoneInfo(tz_name))
        target_date = local_dt.date()
        dow = python_weekday_to_salon_dow(target_date.weekday())

        wh = self.repo.get_working_hours(salon["id"], dow)
        if not wh or wh["is_closed"]:
            raise ConflictError("سالن در تاریخ انتخاب‌شده تعطیل است.", code="SALON_CLOSED")

        day_open_utc = combine_local_to_utc(target_date, wh["open_time"], tz_name)
        day_close_utc = combine_local_to_utc(target_date, wh["close_time"], tz_name)
        day_start_utc, day_end_utc = local_day_bounds_utc(target_date, tz_name)

        service_ids = [item["service_id"] for item in requested_items]
        all_modifier_ids = [mid for item in requested_items for mid in item.get("modifier_ids", [])]

        ctx = self._load_planning_context(
            salon=salon,
            service_ids=service_ids,
            modifier_ids=all_modifier_ids,
            range_start=day_start_utc,
            range_end=day_end_utc,
            target_date=target_date,
            exclude_appointment_id=exclude_appointment_id,
        )

        plan = self._try_build_plan_in_context(
            ctx=ctx,
            start_at=start_at.astimezone(timezone.utc),
            requested_items=requested_items,
            day_open_utc=day_open_utc,
            day_close_utc=day_close_utc,
            target_date=target_date,
        )
        if plan is None:
            alternatives = self._suggest_alternatives(
                salon=salon,
                target_date=target_date,
                requested_items=requested_items,
                exclude_appointment_id=exclude_appointment_id,
            )
            raise ConflictError(
                message="بازه زمانی انتخاب‌شده دارای ظرفیت کافی یا خارج از ساعت کاری است.",
                code="NO_CAPACITY",
                data={"alternatives": alternatives},
            )
        return plan

    def _suggest_alternatives(
        self,
        salon: dict[str, Any],
        target_date: date,
        requested_items: list[dict[str, Any]],
        exclude_appointment_id: str | None = None,
        limit: int = 3,
    ) -> list[dict[str, Any]]:
        """پیشنهاد حداکثر ۳ بازه جایگزین در همان روز (FR-035)."""
        service_ids = [i["service_id"] for i in requested_items]
        modifier_ids = [m for i in requested_items for m in i.get("modifier_ids", [])]
        avail = self.get_available_slots(
            salon_slug=salon["slug"],
            service_ids=service_ids,
            gregorian_date=target_date,
            modifier_ids=modifier_ids,
            staff_id=requested_items[0].get("staff_id") if len(requested_items) == 1 else None,
        )
        return avail.get("slots", [])[:limit]

    def _load_planning_context(
        self,
        salon: dict[str, Any],
        service_ids: list[str],
        modifier_ids: list[str],
        range_start: datetime,
        range_end: datetime,
        target_date: date,
        exclude_appointment_id: str | None = None,
    ) -> dict[str, Any]:
        unique_service_ids = list(dict.fromkeys(service_ids))
        services_list = self.repo.get_services_by_ids(salon["id"], unique_service_ids)
        services_map = {s["id"]: s for s in services_list}
        if len(services_map) != len(unique_service_ids):
            raise NotFoundError("یک یا چند خدمت انتخاب‌شده یافت نشد یا غیرفعال است.")

        modifiers_list = self.repo.get_modifiers_by_ids(salon["id"], list(dict.fromkeys(modifier_ids)))
        modifiers_map = {m["id"]: m for m in modifiers_list}

        qualified = self.repo.get_qualified_staff_for_services(salon["id"], unique_service_ids)
        staff_by_service: dict[str, list[dict[str, Any]]] = {}
        all_staff_ids: set[str] = set()
        for row in qualified:
            staff_by_service.setdefault(row["service_id"], []).append(row)
            all_staff_ids.add(row["staff_id"])

        dow = python_weekday_to_salon_dow(target_date.weekday())
        shifts = self.repo.get_staff_shifts_for_day(salon["id"], list(all_staff_ids), dow)
        shifts_map = {sh["staff_id"]: sh for sh in shifts}

        time_offs = self.repo.get_time_offs_in_range(salon["id"], list(all_staff_ids), range_start, range_end)
        active_staff_slots = self.repo.get_active_staff_slots_in_range(
            salon["id"], list(all_staff_ids), range_start, range_end, exclude_appointment_id=exclude_appointment_id
        )

        srv_resources = self.repo.get_service_resources(salon["id"], unique_service_ids)
        resources_by_service: dict[str, list[dict[str, Any]]] = {}
        all_resource_ids: set[str] = set()
        for sr in srv_resources:
            resources_by_service.setdefault(sr["service_id"], []).append(sr)
            all_resource_ids.add(sr["resource_id"])

        active_res_allocs = self.repo.get_active_resource_allocations_in_range(
            salon["id"], list(all_resource_ids), range_start, range_end, exclude_appointment_id=exclude_appointment_id
        )

        return {
            "salon": salon,
            "services": services_map,
            "modifiers": modifiers_map,
            "staff_by_service": staff_by_service,
            "shifts": shifts_map,
            "time_offs": time_offs,
            "active_staff_slots": active_staff_slots,
            "resources_by_service": resources_by_service,
            "active_res_allocs": active_res_allocs,
        }

    def _estimate_totals(
        self, ctx: dict[str, Any], service_ids: list[str], modifier_ids: list[str]
    ) -> tuple[int, int, list[str]]:
        total_min = 0
        total_max = 0
        notes: list[str] = []
        for sid in service_ids:
            srv = ctx["services"][sid]
            total_min += srv["base_price"]
            total_max += srv["max_price"] if srv["max_price"] is not None else srv["base_price"]
            if srv.get("estimation_note"):
                notes.append(f"{srv['title']}: {srv['estimation_note']}")
        for mid in modifier_ids:
            mod = ctx["modifiers"].get(mid)
            if mod and mod["service_id"] in service_ids:
                total_min += mod["extra_price_min"]
                total_max += mod["extra_price_max"] if mod["extra_price_max"] is not None else mod["extra_price_min"]
        return total_min, total_max, notes

    def _try_build_plan_in_context(
        self,
        ctx: dict[str, Any],
        start_at: datetime,
        requested_items: list[dict[str, Any]],
        day_open_utc: datetime,
        day_close_utc: datetime,
        target_date: date,
    ) -> AllocationPlan | None:
        salon = ctx["salon"]
        tz_name = salon["timezone"]
        cursor = start_at
        steps: list[PlannedServiceStep] = []
        allocations: list[PlannedResourceAllocation] = []

        # رزروهای موقت داخل همین درخواست چندخدمتی تا خدمات متوالی با هم یا منابع خودشان تداخل نگیرند
        in_plan_staff_blocks: list[tuple[str, datetime, datetime]] = []
        in_plan_resource_blocks: list[tuple[str, int, datetime, datetime]] = []
        total_booked = 0
        total_max = 0
        notes: list[str] = []

        for idx, req in enumerate(requested_items, start=1):
            sid = req["service_id"]
            srv = ctx["services"][sid]
            req_staff_id = req.get("staff_id")
            mod_ids = req.get("modifier_ids", [])

            candidates = ctx["staff_by_service"].get(sid, [])
            if req_staff_id:
                candidates = [c for c in candidates if c["staff_id"] == req_staff_id]
            if not candidates:
                return None

            chosen_step: PlannedServiceStep | None = None
            chosen_allocs: list[PlannedResourceAllocation] = []

            for cand in candidates:
                st_id = cand["staff_id"]
                shift = ctx["shifts"].get(st_id)
                if not shift or not shift["is_working"]:
                    continue

                base_dur = cand["custom_duration_minutes"] or srv["base_duration_minutes"]
                extra_dur = 0
                extra_price_min = 0
                extra_price_max = 0
                mod_snapshots = []
                for mid in mod_ids:
                    mod = ctx["modifiers"].get(mid)
                    if mod and mod["service_id"] == sid:
                        extra_dur += mod["extra_duration_minutes"]
                        extra_price_min += mod["extra_price_min"]
                        extra_price_max += (
                            mod["extra_price_max"] if mod["extra_price_max"] is not None else mod["extra_price_min"]
                        )
                        mod_snapshots.append({
                            "id": mod["id"],
                            "group_name": mod["group_name"],
                            "option_name": mod["option_name"],
                        })

                dur = base_dur + extra_dur
                buf_before = srv["buffer_before_minutes"]
                buf_after = srv["buffer_after_minutes"]
                svc_start = cursor
                svc_end = svc_start + timedelta(minutes=dur)
                block_start = svc_start - timedelta(minutes=buf_before)
                block_end = svc_end + timedelta(minutes=buf_after)

                # بررسی ساعت کاری سالن (FR-021)
                if svc_start < day_open_utc or svc_end > day_close_utc:
                    continue

                # بررسی شیفت و زمان استراحت آرایشگر (FR-017)
                shift_start_utc = combine_local_to_utc(target_date, shift["start_time"], tz_name)
                shift_end_utc = combine_local_to_utc(target_date, shift["end_time"], tz_name)
                if svc_start < shift_start_utc or svc_end > shift_end_utc:
                    continue

                if shift["break_start_time"] and shift["break_end_time"]:
                    brk_s = combine_local_to_utc(target_date, shift["break_start_time"], tz_name)
                    brk_e = combine_local_to_utc(target_date, shift["break_end_time"], tz_name)
                    if self._overlaps(svc_start, svc_end, brk_s, brk_e):
                        continue

                # بررسی مرخصی و بلوک اضطراری (FR-017, FR-025)
                if any(
                    (to["staff_id"] is None or to["staff_id"] == st_id)
                    and self._overlaps(block_start, block_end, to["start_at"], to["end_at"])
                    for to in ctx["time_offs"]
                ):
                    continue

                # بررسی تداخل با نوبت‌های موجود آرایشگر
                if any(
                    slot["staff_id"] == st_id
                    and self._overlaps(block_start, block_end, slot["block_start"], slot["block_end"])
                    for slot in ctx["active_staff_slots"]
                ):
                    continue

                if any(
                    ps_id == st_id and self._overlaps(block_start, block_end, b_s, b_e)
                    for ps_id, b_s, b_e in in_plan_staff_blocks
                ):
                    continue

                # بررسی منابع مشترک مورد نیاز خدمت (FR-018, BR-01)
                aps_id = str(uuid.uuid4())
                req_resources = ctx["resources_by_service"].get(sid, [])
                step_allocs: list[PlannedResourceAllocation] = []
                resource_ok = True
                for sr in req_resources:
                    res_id = sr["resource_id"]
                    cap = sr["capacity"]
                    needed = sr["required_quantity"]
                    busy_units = {
                        ara["resource_unit_no"]
                        for ara in ctx["active_res_allocs"]
                        if ara["resource_id"] == res_id
                        and self._overlaps(block_start, block_end, ara["block_start"], ara["block_end"])
                    } | {
                        u_no
                        for r_id, u_no, b_s, b_e in in_plan_resource_blocks
                        if r_id == res_id and self._overlaps(block_start, block_end, b_s, b_e)
                    }
                    free_units = [u for u in range(1, cap + 1) if u not in busy_units]
                    if len(free_units) < needed:
                        resource_ok = False
                        break
                    for u_no in free_units[:needed]:
                        step_allocs.append(
                            PlannedResourceAllocation(
                                appointment_service_id=aps_id,
                                resource_id=res_id,
                                resource_unit_no=u_no,
                                block_start=block_start,
                                block_end=block_end,
                            )
                        )
                if not resource_ok:
                    continue

                unit_price = (cand["custom_price"] if cand["custom_price"] is not None else srv["base_price"]) + extra_price_min
                unit_max = (
                    (srv["max_price"] if srv["max_price"] is not None else unit_price) + extra_price_max
                )

                chosen_step = PlannedServiceStep(
                    id=aps_id,
                    service_id=sid,
                    staff_id=st_id,
                    staff_name=cand["display_name"],
                    sequence_order=idx,
                    service_title_snapshot=srv["title"],
                    selected_modifiers_snapshot=mod_snapshots,
                    planned_duration_minutes=dur,
                    buffer_before_minutes=buf_before,
                    buffer_after_minutes=buf_after,
                    booked_price=unit_price,
                    max_price=unit_max,
                    start_at=svc_start,
                    end_at=svc_end,
                    block_start=block_start,
                    block_end=block_end,
                )
                chosen_allocs = step_allocs
                break

            if chosen_step is None:
                return None

            steps.append(chosen_step)
            allocations.extend(chosen_allocs)
            in_plan_staff_blocks.append((chosen_step.staff_id, chosen_step.block_start, chosen_step.block_end))
            for a in chosen_allocs:
                in_plan_resource_blocks.append((a.resource_id, a.resource_unit_no, a.block_start, a.block_end))

            total_booked += chosen_step.booked_price
            total_max += chosen_step.max_price
            if srv.get("estimation_note"):
                notes.append(f"{srv['title']}: {srv['estimation_note']}")

            # خدمت بعدی پس از پایان خدمت قبلی + بافر بعد آن شروع می‌شود (BR-04)
            cursor = chosen_step.block_end

        required_deposit = self._calculate_deposit(salon, ctx["services"], requested_items, total_booked)
        return AllocationPlan(
            salon=salon,
            start_at=steps[0].start_at,
            end_at=steps[-1].end_at,
            service_steps=steps,
            resource_allocations=allocations,
            total_booked_amount=total_booked,
            total_max_amount=total_max,
            required_deposit_amount=required_deposit,
            estimation_notes=notes,
        )

    @staticmethod
    def _calculate_deposit(
        salon: dict[str, Any],
        services_map: dict[str, dict[str, Any]],
        requested_items: list[dict[str, Any]],
        total_booked: int,
    ) -> int:
        deposit = 0
        for item in requested_items:
            srv = services_map[item["service_id"]]
            rule_type = srv["deposit_type"]
            rule_val = srv.get("deposit_value") or 0
            if rule_type == "inherit":
                rule_type = salon["default_deposit_type"]
                rule_val = salon["default_deposit_value"]
            if rule_type == "fixed":
                deposit += rule_val
            elif rule_type == "percentage":
                deposit += (srv["base_price"] * rule_val) // 100
        return min(deposit, total_booked)

