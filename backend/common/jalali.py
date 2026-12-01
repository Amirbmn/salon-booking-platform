"""ابزارهای تبدیل تقویم شمسی (جلالی) و منطقه زمانی سالن (R-12, FR-023, FR-110)."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import jdatetime

from common.exceptions import DomainValidationError

PERSIAN_WEEKDAYS = [
    "شنبه",
    "یکشنبه",
    "دوشنبه",
    "سه‌شنبه",
    "چهارشنبه",
    "پنج‌شنبه",
    "جمعه",
]

PERSIAN_MONTHS = [
    "فروردین",
    "اردیبهشت",
    "خرداد",
    "تیر",
    "مرداد",
    "شهریور",
    "مهر",
    "آبان",
    "آذر",
    "دی",
    "بهمن",
    "اسفند",
]


def python_weekday_to_salon_dow(py_weekday: int) -> int:
    """تبدیل weekday پایتون (0=دوشنبه..6=یکشنبه) به قرارداد دیتابیس (0=شنبه..6=جمعه)."""
    return (py_weekday + 2) % 7


def parse_jalali_date(jalali_str: str) -> date:
    cleaned = jalali_str.strip().replace("/", "-")
    parts = cleaned.split("-")
    if len(parts) != 3:
        raise DomainValidationError("فرمت تاریخ شمسی نامعتبر است. فرمت صحیح: 1405-09-10")
    try:
        year, month, day = int(parts[0]), int(parts[1]), int(parts[2])
        return jdatetime.date(year, month, day).togregorian()
    except (ValueError, TypeError) as exc:
        raise DomainValidationError("تاریخ شمسی واردشده معتبر نیست.") from exc


def to_jalali_display(dt: datetime, tz_name: str = "Asia/Tehran") -> dict[str, str]:
    tz = ZoneInfo(tz_name)
    local_dt = dt.astimezone(tz) if dt.tzinfo else dt.replace(tzinfo=timezone.utc).astimezone(tz)
    j_date = jdatetime.date.fromgregorian(date=local_dt.date())
    dow = python_weekday_to_salon_dow(local_dt.weekday())
    return {
        "jalali_date": f"{j_date.year:04d}-{j_date.month:02d}-{j_date.day:02d}",
        "jalali_label": f"{PERSIAN_WEEKDAYS[dow]} {j_date.day} {PERSIAN_MONTHS[j_date.month - 1]} {j_date.year}",
        "local_time": local_dt.strftime("%H:%M"),
        "local_iso": local_dt.isoformat(),
        "utc_iso": local_dt.astimezone(timezone.utc).isoformat(),
    }


def local_day_bounds_utc(target_date: date, tz_name: str = "Asia/Tehran") -> tuple[datetime, datetime]:
    tz = ZoneInfo(tz_name)
    start_local = datetime.combine(target_date, time.min, tzinfo=tz)
    end_local = datetime.combine(target_date + timedelta(days=1), time.min, tzinfo=tz)
    return start_local.astimezone(timezone.utc), end_local.astimezone(timezone.utc)


def combine_local_to_utc(target_date: date, local_time: time, tz_name: str = "Asia/Tehran") -> datetime:
    tz = ZoneInfo(tz_name)
    return datetime.combine(target_date, local_time, tzinfo=tz).astimezone(timezone.utc)

