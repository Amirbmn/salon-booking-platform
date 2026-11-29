"""مدیریت اتصال و تراکنش PostgreSQL با پشتیبانی از جداسازی سالن (RLS)."""

from __future__ import annotations

from contextlib import contextmanager
from typing import Iterator

import psycopg
from psycopg.rows import dict_row

from app.core.config import settings


class PostgresSessionManager:
    """مدیریت تراکنش‌های psycopg و ست‌کردن app.current_salon_id برای RLS."""

    def __init__(self, database_url: str | None = None) -> None:
        self.database_url = database_url or settings.database_url

    @contextmanager
    def transaction(self, salon_id: str | None = None) -> Iterator[psycopg.Connection]:
        if not self.database_url:
            raise RuntimeError("متغیر DATABASE_URL تنظیم نشده است.")
        with psycopg.connect(self.database_url, row_factory=dict_row) as conn:
            with conn.transaction():
                if salon_id:
                    conn.execute("SELECT set_config('app.current_salon_id', %s, TRUE)", (str(salon_id),))
                yield conn

