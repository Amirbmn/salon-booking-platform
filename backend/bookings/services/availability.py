"""موتور محاسبه ظرفیت، تقویم شمسی و بازه‌های آزاد با Django ORM (FR-019..FR-023, R-09, R-12)."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from django.db.models import Q

from bookings.models import AppointmentResourceAllocation, AppointmentService
from common.exceptions import ConflictError, DomainValidationError, NotFoundError
from common.jalali import (
    combine_local_to_utc,
    local_day_bounds_utc,
    parse_jalali_date,
    python_weekday_to_salon_dow,
    to_jalali_display,
)
from salons.models import (
    Salon,
    SalonWorkingHours,
    Service,
    ServiceModifier,
    ServiceResource,
    StaffService,
    StaffShift,
    StaffTimeOff,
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
    salon: Salon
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

    @staticmethod
    def _overlaps(s1: datetime, e1: datetime, s2: datetime, e2: datetime) -> bool:
        return s1 < e2 and e1 > s2

    @classmethod
    def get_available_slots(
        cls,
        salon: Salon,
        service_ids: list[str],
        jalali_date: str | None = None,
        gregorian_date: date | None = None,
        modifier_ids: list[str] | None = None,
        staff_id: str | None = None,
        step_minutes: int = SLOT_STEP_MINUTES,
    ) -> dict[str, Any]:
        if not service_ids:
            raise DomainValidationError("حداقل یک خدمت باید انتخاب شود.")

        tz_name = salon.timezone
        if jalali_date:
            target_date = parse_jalali_date(jalali_date)
        elif gregorian_date:
            target_date = gregorian_date
        else:
            raise DomainValidationError("تاریخ شمسی (jalali_date) یا میلادی (date) الزامی است.")

        dow = python_weekday_to_salon_dow(target_date.weekday())
        wh = SalonWorkingHours.objects.filter(salon=salon, day_of_week=dow).first()
        if not wh or wh.is_closed or not wh.open_time or not wh.close_time:
            return {
                "salon_id": str(salon.id),
                "salon_name": salon.name,
                "is_closed": True,
                "slots": [],
                "message": "سالن در این روز تعطیل است.",
            }

        day_open_utc = combine_local_to_utc(target_date, wh.open_time, tz_name)
        day_close_utc = combine_local_to_utc(target_date, wh.close_time, tz_name)
        day_start_utc, day_end_utc = local_day_bounds_utc(target_date, tz_name)

        ctx = cls._load_planning_context(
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
                requested_items = [
                    {"service_id": sid, "staff_id": staff_id, "modifier_ids": modifier_ids or []}
                    for sid in service_ids
                ]
                plan = cls._try_build_plan_in_context(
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

        total_min, total_max, est_notes = cls._estimate_totals(ctx, service_ids, modifier_ids or [])
        return {
            "salon_id": str(salon.id),
            "salon_name": salon.name,
            "is_closed": False,
            "estimated_price_min": total_min,
            "estimated_price_max": total_max,
            "estimation_notes": est_notes,
            "slots": slots,
        }

    @classmethod
    def validate_and_build_allocation_plan(
        cls,
        salon: Salon,
        start_at: datetime,
        requested_items: list[dict[str, Any]],
        exclude_appointment_id: str | None = None,
    ) -> AllocationPlan:
        tz_name = salon.timezone
        local_dt = start_at.astimezone(ZoneInfo(tz_name))
        target_date = local_dt.date()
        dow = python_weekday_to_salon_dow(target_date.weekday())

        wh = SalonWorkingHours.objects.filter(salon=salon, day_of_week=dow).first()
        if not wh or wh.is_closed or not wh.open_time or not wh.close_time:
            raise ConflictError("سالن در تاریخ انتخاب‌شده تعطیل است.", code="SALON_CLOSED")

        day_open_utc = combine_local_to_utc(target_date, wh.open_time, tz_name)
        day_close_utc = combine_local_to_utc(target_date, wh.close_time, tz_name)
        day_start_utc, day_end_utc = local_day_bounds_utc(target_date, tz_name)

        service_ids = [str(item["service_id"]) for item in requested_items]
        all_modifier_ids = [str(mid) for item in requested_items for mid in item.get("modifier_ids", [])]

        ctx = cls._load_planning_context(
            salon=salon,
            service_ids=service_ids,
            modifier_ids=all_modifier_ids,
            range_start=day_start_utc,
            range_end=day_end_utc,
            target_date=target_date,
            exclude_appointment_id=exclude_appointment_id,
        )

        plan = cls._try_build_plan_in_context(
            ctx=ctx,
            start_at=start_at.astimezone(timezone.utc),
            requested_items=requested_items,
            day_open_utc=day_open_utc,
            day_close_utc=day_close_utc,
            target_date=target_date,
        )
        if plan is None:
            alternatives = cls.get_available_slots(
                salon=salon,
                service_ids=service_ids,
                gregorian_date=target_date,
                modifier_ids=all_modifier_ids,
                staff_id=requested_items[0].get("staff_id") if len(requested_items) == 1 else None,
            ).get("slots", [])[:3]
            raise ConflictError(
                message="بازه زمانی انتخاب‌شده دارای ظرفیت کافی یا خارج از ساعت کاری است.",
                code="NO_CAPACITY",
                data={"alternatives": alternatives},
            )
        return plan

    @classmethod
    def _load_planning_context(
        cls,
        salon: Salon,
        service_ids: list[str],
        modifier_ids: list[str],
        range_start: datetime,
        range_end: datetime,
        target_date: date,
        exclude_appointment_id: str | None = None,
    ) -> dict[str, Any]:
        unique_sids = list(dict.fromkeys(service_ids))
        services_qs = Service.objects.filter(salon=salon, id__in=unique_sids, is_active=True)
        services_map = {str(s.id): s for s in services_qs}
        if len(services_map) != len(unique_sids):
            raise NotFoundError("یک یا چند خدمت انتخاب‌شده یافت نشد یا غیرفعال است.")

        mods_qs = ServiceModifier.objects.filter(salon=salon, id__in=list(dict.fromkeys(modifier_ids)), is_active=True)
        modifiers_map = {str(m.id): m for m in mods_qs}

        qualified = StaffService.objects.select_related("staff").filter(
            salon=salon,
            service_id__in=unique_sids,
            is_active=True,
            staff__is_active=True,
            staff__is_bookable=True,
        )
        staff_by_service: dict[str, list[StaffService]] = {}
        all_staff_ids: set[str] = set()
        for row in qualified:
            staff_by_service.setdefault(str(row.service_id), []).append(row)
            all_staff_ids.add(str(row.staff_id))

        dow = python_weekday_to_salon_dow(target_date.weekday())
        shifts_map = {
            str(sh.staff_id): sh
            for sh in StaffShift.objects.filter(salon=salon, staff_id__in=all_staff_ids, day_of_week=dow)
        }

        time_offs = list(
            StaffTimeOff.objects.filter(
                salon=salon,
                start_at__lt=range_end,
                end_at__gt=range_start,
            ).filter(Q(staff_id__isnull=True) | Q(staff_id__in=all_staff_ids))
        )

        staff_slots_qs = AppointmentService.objects.filter(
            salon=salon,
            staff_id__in=all_staff_ids,
            is_active_slot=True,
            block_start__lt=range_end,
            block_end__gt=range_start,
        )
        if exclude_appointment_id:
            staff_slots_qs = staff_slots_qs.exclude(appointment_id=exclude_appointment_id)

        srv_resources = ServiceResource.objects.select_related("resource").filter(
            salon=salon,
            service_id__in=unique_sids,
            resource__is_active=True,
        )
        resources_by_service: dict[str, list[ServiceResource]] = {}
        all_res_ids: set[str] = set()
        for sr in srv_resources:
            resources_by_service.setdefault(str(sr.service_id), []).append(sr)
            all_res_ids.add(str(sr.resource_id))

        res_allocs_qs = AppointmentResourceAllocation.objects.filter(
            salon=salon,
            resource_id__in=all_res_ids,
            is_active_slot=True,
            block_start__lt=range_end,
            block_end__gt=range_start,
        )
        if exclude_appointment_id:
            res_allocs_qs = res_allocs_qs.exclude(appointment_service__appointment_id=exclude_appointment_id)

        return {
            "salon": salon,
            "services": services_map,
            "modifiers": modifiers_map,
            "staff_by_service": staff_by_service,
            "shifts": shifts_map,
            "time_offs": time_offs,
            "active_staff_slots": list(staff_slots_qs),
            "resources_by_service": resources_by_service,
            "active_res_allocs": list(res_allocs_qs),
        }

    @staticmethod
    def _estimate_totals(
        ctx: dict[str, Any], service_ids: list[str], modifier_ids: list[str]
    ) -> tuple[int, int, list[str]]:
        total_min = 0
        total_max = 0
        notes: list[str] = []
        for sid in service_ids:
            srv: Service = ctx["services"][sid]
            total_min += srv.base_price
            total_max += srv.max_price if srv.max_price is not None else srv.base_price
            if srv.estimation_note:
                notes.append(f"{srv.title}: {srv.estimation_note}")
        for mid in modifier_ids:
            mod: ServiceModifier | None = ctx["modifiers"].get(mid)
            if mod and str(mod.service_id) in service_ids:
                total_min += mod.extra_price_min
                total_max += mod.extra_price_max if mod.extra_price_max is not None else mod.extra_price_min
        return total_min, total_max, notes

    @classmethod
    def _try_build_plan_in_context(
        cls,
        ctx: dict[str, Any],
        start_at: datetime,
        requested_items: list[dict[str, Any]],
        day_open_utc: datetime,
        day_close_utc: datetime,
        target_date: date,
    ) -> AllocationPlan | None:
        salon: Salon = ctx["salon"]
        tz_name = salon.timezone
        cursor = start_at
        steps: list[PlannedServiceStep] = []
        allocations: list[PlannedResourceAllocation] = []
        in_plan_staff_blocks: list[tuple[str, datetime, datetime]] = []
        in_plan_res_blocks: list[tuple[str, int, datetime, datetime]] = []
        total_booked = 0
        total_max = 0
        notes: list[str] = []

        for idx, req in enumerate(requested_items, start=1):
            sid = str(req["service_id"])
            srv: Service = ctx["services"][sid]
            req_staff_id = str(req["staff_id"]) if req.get("staff_id") else None
            mod_ids = [str(m) for m in req.get("modifier_ids", [])]

            candidates = ctx["staff_by_service"].get(sid, [])
            if req_staff_id:
                candidates = [c for c in candidates if str(c.staff_id) == req_staff_id]
            if not candidates:
                return None

            chosen_step: PlannedServiceStep | None = None
            chosen_allocs: list[PlannedResourceAllocation] = []

            for cand in candidates:
                st_id = str(cand.staff_id)
                shift: StaffShift | None = ctx["shifts"].get(st_id)
                if not shift or not shift.is_working or not shift.start_time or not shift.end_time:
                    continue

                base_dur = cand.custom_duration_minutes or srv.base_duration_minutes
                extra_dur = 0
                extra_price_min = 0
                extra_price_max = 0
                mod_snapshots = []
                for mid in mod_ids:
                    mod: ServiceModifier | None = ctx["modifiers"].get(mid)
                    if mod and str(mod.service_id) == sid:
                        extra_dur += mod.extra_duration_minutes
                        extra_price_min += mod.extra_price_min
                        extra_price_max += (
                            mod.extra_price_max if mod.extra_price_max is not None else mod.extra_price_min
                        )
                        mod_snapshots.append({
                            "id": str(mod.id),
                            "group_name": mod.group_name,
                            "option_name": mod.option_name,
                        })

                dur = base_dur + extra_dur
                svc_start = cursor
                svc_end = svc_start + timedelta(minutes=dur)
                block_start = svc_start - timedelta(minutes=srv.buffer_before_minutes)
                block_end = svc_end + timedelta(minutes=srv.buffer_after_minutes)

                if svc_start < day_open_utc or svc_end > day_close_utc:
                    continue

                shift_start_utc = combine_local_to_utc(target_date, shift.start_time, tz_name)
                shift_end_utc = combine_local_to_utc(target_date, shift.end_time, tz_name)
                if svc_start < shift_start_utc or svc_end > shift_end_utc:
                    continue

                if shift.break_start_time and shift.break_end_time:
                    brk_s = combine_local_to_utc(target_date, shift.break_start_time, tz_name)
                    brk_e = combine_local_to_utc(target_date, shift.break_end_time, tz_name)
                    if cls._overlaps(block_start, block_end, brk_s, brk_e):
                        continue

                if any(
                    (to.staff_id is None or str(to.staff_id) == st_id)
                    and cls._overlaps(block_start, block_end, to.start_at, to.end_at)
                    for to in ctx["time_offs"]
                ):
                    continue

                if any(
                    str(slot.staff_id) == st_id
                    and cls._overlaps(block_start, block_end, slot.block_start, slot.block_end)
                    for slot in ctx["active_staff_slots"]
                ):
                    continue

                if any(
                    ps_id == st_id and cls._overlaps(block_start, block_end, b_s, b_e)
                    for ps_id, b_s, b_e in in_plan_staff_blocks
                ):
                    continue

                aps_id = str(uuid.uuid4())
                req_resources = ctx["resources_by_service"].get(sid, [])
                step_allocs: list[PlannedResourceAllocation] = []
                resource_ok = True
                for sr in req_resources:
                    res_id = str(sr.resource_id)
                    cap = sr.resource.capacity
                    needed = sr.required_quantity
                    busy_units = {
                        ara.resource_unit_no
                        for ara in ctx["active_res_allocs"]
                        if str(ara.resource_id) == res_id
                        and cls._overlaps(block_start, block_end, ara.block_start, ara.block_end)
                    } | {
                        u_no
                        for r_id, u_no, b_s, b_e in in_plan_res_blocks
                        if r_id == res_id and cls._overlaps(block_start, block_end, b_s, b_e)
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

                unit_price = (cand.custom_price if cand.custom_price is not None else srv.base_price) + extra_price_min
                unit_max = (srv.max_price if srv.max_price is not None else unit_price) + extra_price_max

                chosen_step = PlannedServiceStep(
                    id=aps_id,
                    service_id=sid,
                    staff_id=st_id,
                    staff_name=cand.staff.display_name,
                    sequence_order=idx,
                    service_title_snapshot=srv.title,
                    selected_modifiers_snapshot=mod_snapshots,
                    planned_duration_minutes=dur,
                    buffer_before_minutes=srv.buffer_before_minutes,
                    buffer_after_minutes=srv.buffer_after_minutes,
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
                in_plan_res_blocks.append((a.resource_id, a.resource_unit_no, a.block_start, a.block_end))

            total_booked += chosen_step.booked_price
            total_max += chosen_step.max_price
            if srv.estimation_note:
                notes.append(f"{srv.title}: {srv.estimation_note}")
            cursor = chosen_step.block_end

        required_deposit = cls._calculate_deposit(salon, ctx["services"], steps, total_booked)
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
        salon: Salon,
        services_map: dict[str, Service],
        steps: list[PlannedServiceStep],
        total_booked: int,
    ) -> int:
        deposit = 0
        for step in steps:
            srv = services_map[step.service_id]
            rule_type = srv.deposit_type
            rule_val = srv.deposit_value or 0
            if rule_type == "inherit":
                rule_type = salon.default_deposit_type
                rule_val = salon.default_deposit_value
            if rule_type == "fixed":
                deposit += rule_val
            elif rule_type == "percentage":
                deposit += (step.booked_price * rule_val) // 100
        return min(deposit, total_booked)

