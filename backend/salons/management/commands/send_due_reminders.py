"""دستور مدیریتی ثبت اعلان‌های یادآور خودکار برای نوبت‌های نزدیک."""

from __future__ import annotations

from django.core.management.base import BaseCommand

from salons.models import Salon
from salons.views import process_due_reminders_for_salon


class Command(BaseCommand):
    help = "ثبت صف یادآورهای خودکار برای نوبت‌های نزدیک تمام سالن‌های فعال"

    def handle(self, *args, **options):
        total = 0
        for salon in Salon.objects.filter(is_active=True):
            total += process_due_reminders_for_salon(salon)
        self.stdout.write(self.style.SUCCESS(f"{total} اعلان یادآور در صف ثبت شد."))

