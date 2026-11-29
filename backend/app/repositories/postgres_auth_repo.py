"""پیاده‌سازی PostgreSQL برای مخزن احراز هویت، نشست و ممیزی."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from psycopg.types.json import Jsonb

from app.core.database import PostgresSessionManager


class PostgresAuthRepository:
    def __init__(self, db: PostgresSessionManager) -> None:
        self.db = db

    def get_user_by_phone(self, phone_number: str) -> dict[str, Any] | None:
        with self.db.transaction() as conn:
            return conn.execute(
                "SELECT * FROM users WHERE phone_number = %s",
                (phone_number,),
            ).fetchone()

    def get_user_by_id(self, user_id: str) -> dict[str, Any] | None:
        with self.db.transaction() as conn:
            return conn.execute(
                "SELECT * FROM users WHERE id = %s",
                (user_id,),
            ).fetchone()

    def create_user(
        self,
        phone_number: str,
        full_name: str,
        password_hash: str | None = None,
        email: str | None = None,
        is_phone_verified: bool = False,
    ) -> dict[str, Any]:
        with self.db.transaction() as conn:
            row = conn.execute(
                """
                INSERT INTO users (phone_number, full_name, password_hash, email, is_phone_verified)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING *
                """,
                (phone_number, full_name, password_hash, email, is_phone_verified),
            ).fetchone()
            assert row is not None
            return row

    def mark_phone_verified(self, user_id: str) -> None:
        with self.db.transaction() as conn:
            conn.execute(
                "UPDATE users SET is_phone_verified = TRUE, updated_at = NOW() WHERE id = %s",
                (user_id,),
            )

    def create_otp(
        self,
        phone_number: str,
        code_hash: str,
        purpose: str,
        expires_at: datetime,
    ) -> dict[str, Any]:
        with self.db.transaction() as conn:
            row = conn.execute(
                """
                INSERT INTO otp_codes (phone_number, code_hash, purpose, expires_at)
                VALUES (%s, %s, %s, %s)
                RETURNING *
                """,
                (phone_number, code_hash, purpose, expires_at),
            ).fetchone()
            assert row is not None
            return row

    def get_latest_active_otp(self, phone_number: str, purpose: str) -> dict[str, Any] | None:
        with self.db.transaction() as conn:
            return conn.execute(
                """
                SELECT * FROM otp_codes
                WHERE phone_number = %s AND purpose = %s AND consumed_at IS NULL
                ORDER BY created_at DESC
                LIMIT 1
                """,
                (phone_number, purpose),
            ).fetchone()

    def increment_otp_attempts(self, otp_id: str) -> int:
        with self.db.transaction() as conn:
            row = conn.execute(
                """
                UPDATE otp_codes
                   SET attempts_count = attempts_count + 1
                 WHERE id = %s AND attempts_count < max_attempts
                RETURNING attempts_count
                """,
                (otp_id,),
            ).fetchone()
            return row["attempts_count"] if row else 999

    def consume_otp(self, otp_id: str) -> None:
        with self.db.transaction() as conn:
            conn.execute(
                "UPDATE otp_codes SET consumed_at = NOW() WHERE id = %s",
                (otp_id,),
            )

    def create_session(
        self,
        user_id: str,
        refresh_token_hash: str,
        expires_at: datetime,
        user_agent: str | None = None,
        ip_address: str | None = None,
    ) -> dict[str, Any]:
        with self.db.transaction() as conn:
            row = conn.execute(
                """
                INSERT INTO user_sessions (user_id, refresh_token_hash, expires_at, user_agent, ip_address)
                VALUES (%s, %s, %s, %s, %s)
                RETURNING *
                """,
                (user_id, refresh_token_hash, expires_at, user_agent, ip_address),
            ).fetchone()
            assert row is not None
            return row

    def get_session_by_hash(self, refresh_token_hash: str) -> dict[str, Any] | None:
        with self.db.transaction() as conn:
            return conn.execute(
                "SELECT * FROM user_sessions WHERE refresh_token_hash = %s",
                (refresh_token_hash,),
            ).fetchone()

    def revoke_session(self, session_id: str) -> None:
        with self.db.transaction() as conn:
            conn.execute(
                "UPDATE user_sessions SET revoked_at = NOW() WHERE id = %s",
                (session_id,),
            )

    def get_user_staff_memberships(self, user_id: str) -> list[dict[str, Any]]:
        with self.db.transaction() as conn:
            return conn.execute(
                """
                SELECT ss.*, s.slug AS salon_slug, s.name AS salon_name
                FROM salon_staff ss
                JOIN salons s ON s.id = ss.salon_id
                WHERE ss.user_id = %s AND ss.is_active = TRUE AND s.is_active = TRUE
                """,
                (user_id,),
            ).fetchall()

    def get_staff_membership(self, salon_id: str, user_id: str) -> dict[str, Any] | None:
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT * FROM salon_staff
                WHERE salon_id = %s AND user_id = %s AND is_active = TRUE
                """,
                (salon_id, user_id),
            ).fetchone()

    def get_salon_customer_by_user(self, salon_id: str, user_id: str) -> dict[str, Any] | None:
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT * FROM salon_customers
                WHERE salon_id = %s AND user_id = %s
                """,
                (salon_id, user_id),
            ).fetchone()

    def get_guest_token(self, token_hash: str) -> dict[str, Any] | None:
        with self.db.transaction() as conn:
            return conn.execute(
                "SELECT * FROM guest_access_tokens WHERE token_hash = %s",
                (token_hash,),
            ).fetchone()

    def create_guest_token(
        self,
        salon_id: str,
        appointment_id: str,
        token_hash: str,
        expires_at: datetime,
    ) -> dict[str, Any]:
        with self.db.transaction(salon_id=salon_id) as conn:
            row = conn.execute(
                """
                INSERT INTO guest_access_tokens (salon_id, appointment_id, token_hash, expires_at)
                VALUES (%s, %s, %s, %s)
                RETURNING *
                """,
                (salon_id, appointment_id, token_hash, expires_at),
            ).fetchone()
            assert row is not None
            return row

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
        with self.db.transaction(salon_id=salon_id) as conn:
            conn.execute(
                """
                INSERT INTO audit_logs (
                    salon_id, actor_user_id, request_id, action,
                    entity_type, entity_id, old_values, new_values, ip_address
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    salon_id,
                    actor_user_id,
                    request_id,
                    action,
                    entity_type,
                    entity_id,
                    Jsonb(old_values) if old_values is not None else None,
                    Jsonb(new_values) if new_values is not None else None,
                    ip_address,
                ),
            )

