"""ابزار تولید لینک Google Calendar و فایل استاندارد iCalendar (.ics) برای نوبت‌ها."""

from __future__ import annotations

from datetime import timezone
from urllib.parse import urlencode

from bookings.models import Appointment
from salons.models import Salon


def build_google_calendar_url(salon: Salon, app: Appointment) -> str:
    start_utc = app.start_at.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    end_utc = app.end_at.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    services = sorted(app.services.all(), key=lambda x: x.sequence_order)
    svc_titles = "، ".join(s.service_title_snapshot for s in services) or "خدمات زیبایی"
    stylist_names = "، ".join(dict.fromkeys(s.staff.display_name for s in services if s.staff_id))
    details_parts = [
        f"کد رهگیری: {app.tracking_code}",
        f"خدمات: {svc_titles}",
    ]
    if stylist_names:
        details_parts.append(f"آرایشگر: {stylist_names}")
    if app.customer_note:
        details_parts.append(f"توضیحات: {app.customer_note}")

    params = urlencode(
        {
            "action": "TEMPLATE",
            "text": f"نوبت {salon.name}: {svc_titles}",
            "dates": f"{start_utc}/{end_utc}",
            "details": "\n".join(details_parts),
            "location": salon.address or salon.name,
        }
    )
    return f"https://calendar.google.com/calendar/render?{params}"


def build_ics_content(salon: Salon, app: Appointment) -> str:
    start_utc = app.start_at.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    end_utc = app.end_at.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    stamp_utc = app.created_at.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    services = sorted(app.services.all(), key=lambda x: x.sequence_order)
    svc_titles = "، ".join(s.service_title_snapshot for s in services) or "خدمات زیبایی"
    location = (salon.address or salon.name).replace("\n", " ")
    description = f"کد رهگیری: {app.tracking_code} | سالن: {salon.name}"
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Salon Booking Platform//FA",
        "CALSCALE:GREGORIAN",
        "BEGIN:VEVENT",
        f"UID:{app.id}@salon-booking",
        f"DTSTAMP:{stamp_utc}",
        f"DTSTART:{start_utc}",
        f"DTEND:{end_utc}",
        f"SUMMARY:نوبت {salon.name} - {svc_titles}",
        f"DESCRIPTION:{description}",
        f"LOCATION:{location}",
        "END:VEVENT",
        "END:VCALENDAR",
    ]
    return "\r\n".join(lines) + "\r\n"

