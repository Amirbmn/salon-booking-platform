"""پیاده‌سازی PostgreSQL برای مخزن ظرفیت، رزرو اتمیک و چرخه عمر نوبت."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from psycopg.errors import ExclusionViolation, UniqueViolation
from psycopg.types.json import Jsonb
from psycopg.types.range import Range

from app.core.database import PostgresSessionManager
from app.core.exceptions import ConflictError


class PostgresBookingRepository:
    def __init__(self, db: PostgresSessionManager) -> None:
        self.db = db

    def get_salon_by_slug(self, slug: str) -> dict[str, Any] | None:
        with self.db.transaction() as conn:
            return conn.execute(
                "SELECT * FROM salons WHERE slug = %s AND is_active = TRUE",
                (slug,),
            ).fetchone()

    def get_salon_by_id(self, salon_id: str) -> dict[str, Any] | None:
        with self.db.transaction() as conn:
            return conn.execute(
                "SELECT * FROM salons WHERE id = %s AND is_active = TRUE",
                (salon_id,),
            ).fetchone()

    def get_working_hours(self, salon_id: str, day_of_week: int) -> dict[str, Any] | None:
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                "SELECT * FROM salon_working_hours WHERE salon_id = %s AND day_of_week = %s",
                (salon_id, day_of_week),
            ).fetchone()

    def get_services_by_ids(self, salon_id: str, service_ids: list[str]) -> list[dict[str, Any]]:
        if not service_ids:
            return []
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT * FROM services
                WHERE salon_id = %s AND id = ANY(%s::uuid[]) AND is_active = TRUE
                """,
                (salon_id, service_ids),
            ).fetchall()

    def get_modifiers_by_ids(self, salon_id: str, modifier_ids: list[str]) -> list[dict[str, Any]]:
        if not modifier_ids:
            return []
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT * FROM service_modifiers
                WHERE salon_id = %s AND id = ANY(%s::uuid[]) AND is_active = TRUE
                """,
                (salon_id, modifier_ids),
            ).fetchall()

    def get_qualified_staff_for_services(self, salon_id: str, service_ids: list[str]) -> list[dict[str, Any]]:
        if not service_ids:
            return []
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT ss.*, st.display_name, st.role, st.is_bookable, st.is_active AS staff_active
                FROM staff_services ss
                JOIN salon_staff st ON st.salon_id = ss.salon_id AND st.id = ss.staff_id
                WHERE ss.salon_id = %s
                  AND ss.service_id = ANY(%s::uuid[])
                  AND ss.is_active = TRUE
                  AND st.is_active = TRUE
                  AND st.is_bookable = TRUE
                """,
                (salon_id, service_ids),
            ).fetchall()

    def get_staff_shifts_for_day(self, salon_id: str, staff_ids: list[str], day_of_week: int) -> list[dict[str, Any]]:
        if not staff_ids:
            return []
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT * FROM staff_shifts
                WHERE salon_id = %s AND staff_id = ANY(%s::uuid[]) AND day_of_week = %s
                """,
                (salon_id, staff_ids, day_of_week),
            ).fetchall()

    def get_time_offs_in_range(
        self,
        salon_id: str,
        staff_ids: list[str],
        range_start: datetime,
        range_end: datetime,
    ) -> list[dict[str, Any]]:
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT * FROM staff_time_offs
                WHERE salon_id = %s
                  AND (staff_id IS NULL OR staff_id = ANY(%s::uuid[]))
                  AND start_at < %s AND end_at > %s
                """,
                (salon_id, staff_ids, range_end, range_start),
            ).fetchall()

    def get_active_staff_slots_in_range(
        self,
        salon_id: str,
        staff_ids: list[str],
        range_start: datetime,
        range_end: datetime,
        exclude_appointment_id: str | None = None,
    ) -> list[dict[str, Any]]:
        if not staff_ids:
            return []
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT id, appointment_id, staff_id, start_at, end_at,
                       lower(blocked_range) AS block_start, upper(blocked_range) AS block_end
                FROM appointment_services
                WHERE salon_id = %s
                  AND staff_id = ANY(%s::uuid[])
                  AND is_active_slot = TRUE
                  AND blocked_range && tstzrange(%s, %s, '[)')
                  AND (%s::uuid IS NULL OR appointment_id <> %s::uuid)
                """,
                (salon_id, staff_ids, range_start, range_end, exclude_appointment_id, exclude_appointment_id),
            ).fetchall()

    def get_service_resources(self, salon_id: str, service_ids: list[str]) -> list[dict[str, Any]]:
        if not service_ids:
            return []
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT sr.service_id, sr.resource_id, sr.required_quantity,
                       r.name AS resource_name, r.capacity, r.is_active
                FROM service_resources sr
                JOIN resources r ON r.salon_id = sr.salon_id AND r.id = sr.resource_id
                WHERE sr.salon_id = %s AND sr.service_id = ANY(%s::uuid[]) AND r.is_active = TRUE
                """,
                (salon_id, service_ids),
            ).fetchall()

    def get_active_resource_allocations_in_range(
        self,
        salon_id: str,
        resource_ids: list[str],
        range_start: datetime,
        range_end: datetime,
        exclude_appointment_id: str | None = None,
    ) -> list[dict[str, Any]]:
        if not resource_ids:
            return []
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT ara.resource_id, ara.resource_unit_no,
                       lower(ara.blocked_range) AS block_start, upper(ara.blocked_range) AS block_end
                FROM appointment_resource_allocations ara
                JOIN appointment_services aps
                  ON aps.salon_id = ara.salon_id AND aps.id = ara.appointment_service_id
                WHERE ara.salon_id = %s
                  AND ara.resource_id = ANY(%s::uuid[])
                  AND ara.is_active_slot = TRUE
                  AND ara.blocked_range && tstzrange(%s, %s, '[)')
                  AND (%s::uuid IS NULL OR aps.appointment_id <> %s::uuid)
                """,
                (salon_id, resource_ids, range_start, range_end, exclude_appointment_id, exclude_appointment_id),
            ).fetchall()

    def get_discount_by_code(self, salon_id: str, code: str) -> dict[str, Any] | None:
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                "SELECT * FROM discounts WHERE salon_id = %s AND UPPER(code) = UPPER(%s) AND is_active = TRUE",
                (salon_id, code.strip()),
            ).fetchone()

    def upsert_salon_customer(
        self,
        salon_id: str,
        full_name: str,
        phone_number: str,
        user_id: str | None = None,
    ) -> dict[str, Any]:
        with self.db.transaction(salon_id=salon_id) as conn:
            row = conn.execute(
                """
                INSERT INTO salon_customers (salon_id, user_id, full_name, phone_number)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (salon_id, phone_number)
                DO UPDATE SET
                    user_id = COALESCE(salon_customers.user_id, EXCLUDED.user_id),
                    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), salon_customers.full_name),
                    updated_at = NOW()
                RETURNING *
                """,
                (salon_id, user_id, full_name, phone_number),
            ).fetchone()
            assert row is not None
            return row

    def get_appointment_by_idempotency(self, salon_id: str, idempotency_key: str) -> dict[str, Any] | None:
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                "SELECT * FROM appointments WHERE salon_id = %s AND idempotency_key = %s",
                (salon_id, idempotency_key),
            ).fetchone()

    def create_appointment_atomic(
        self,
        salon_id: str,
        appointment_data: dict[str, Any],
        service_items: list[dict[str, Any]],
        resource_allocations: list[dict[str, Any]],
        history_entry: dict[str, Any],
        notification_entry: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        try:
            with self.db.transaction(salon_id=salon_id) as conn:
                app_row = conn.execute(
                    """
                    INSERT INTO appointments (
                        id, salon_id, salon_customer_id, tracking_code, booking_channel,
                        status, payment_status, start_at, end_at, hold_expires_at,
                        booked_total_amount, discount_id, discount_amount,
                        required_deposit_amount, policy_snapshot, customer_note,
                        idempotency_key, created_by_user_id
                    )
                    VALUES (
                        %s, %s, %s, %s, %s,
                        %s, %s, %s, %s, %s,
                        %s, %s, %s,
                        %s, %s, %s,
                        %s, %s
                    )
                    RETURNING *
                    """,
                    (
                        appointment_data["id"],
                        salon_id,
                        appointment_data["salon_customer_id"],
                        appointment_data["tracking_code"],
                        appointment_data["booking_channel"],
                        appointment_data["status"],
                        appointment_data["payment_status"],
                        appointment_data["start_at"],
                        appointment_data["end_at"],
                        appointment_data.get("hold_expires_at"),
                        appointment_data["booked_total_amount"],
                        appointment_data.get("discount_id"),
                        appointment_data.get("discount_amount", 0),
                        appointment_data.get("required_deposit_amount", 0),
                        Jsonb(appointment_data["policy_snapshot"]),
                        appointment_data.get("customer_note"),
                        appointment_data.get("idempotency_key"),
                        appointment_data.get("created_by_user_id"),
                    ),
                ).fetchone()

                for item in service_items:
                    conn.execute(
                        """
                        INSERT INTO appointment_services (
                            id, salon_id, appointment_id, service_id, staff_id, sequence_order,
                            service_title_snapshot, selected_modifiers_snapshot,
                            planned_duration_minutes, buffer_before_minutes, buffer_after_minutes,
                            booked_price, start_at, end_at, blocked_range, is_active_slot
                        )
                        VALUES (
                            %s, %s, %s, %s, %s, %s,
                            %s, %s,
                            %s, %s, %s,
                            %s, %s, %s, %s, TRUE
                        )
                        """,
                        (
                            item["id"],
                            salon_id,
                            appointment_data["id"],
                            item["service_id"],
                            item["staff_id"],
                            item["sequence_order"],
                            item["service_title_snapshot"],
                            Jsonb(item.get("selected_modifiers_snapshot", [])),
                            item["planned_duration_minutes"],
                            item["buffer_before_minutes"],
                            item["buffer_after_minutes"],
                            item["booked_price"],
                            item["start_at"],
                            item["end_at"],
                            Range(item["block_start"], item["block_end"], "[)"),
                        ),
                    )

                for alloc in resource_allocations:
                    conn.execute(
                        """
                        INSERT INTO appointment_resource_allocations (
                            salon_id, appointment_service_id, resource_id,
                            resource_unit_no, blocked_range, is_active_slot
                        )
                        VALUES (%s, %s, %s, %s, %s, TRUE)
                        """,
                        (
                            salon_id,
                            alloc["appointment_service_id"],
                            alloc["resource_id"],
                            alloc["resource_unit_no"],
                            Range(alloc["block_start"], alloc["block_end"], "[)"),
                        ),
                    )

                conn.execute(
                    """
                    INSERT INTO appointment_status_history (
                        salon_id, appointment_id, event_type, from_status,
                        to_status, new_start_at, reason, is_policy_override, changed_by_user_id
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        salon_id,
                        appointment_data["id"],
                        history_entry["event_type"],
                        history_entry.get("from_status"),
                        history_entry["to_status"],
                        history_entry.get("new_start_at"),
                        history_entry.get("reason"),
                        history_entry.get("is_policy_override", False),
                        history_entry.get("changed_by_user_id"),
                    ),
                )

                if notification_entry:
                    conn.execute(
                        """
                        INSERT INTO notifications (
                            salon_id, appointment_id, salon_customer_id, recipient_phone,
                            category, event_type, channel, payload, status
                        )
                        VALUES (%s, %s, %s, %s, 'operational', %s, 'sms', %s, 'queued')
                        """,
                        (
                            salon_id,
                            appointment_data["id"],
                            appointment_data["salon_customer_id"],
                            notification_entry["recipient_phone"],
                            notification_entry["event_type"],
                            Jsonb(notification_entry.get("payload", {})),
                        ),
                    )

                if appointment_data.get("discount_id"):
                    conn.execute(
                        "UPDATE discounts SET used_count = used_count + 1 WHERE salon_id = %s AND id = %s",
                        (salon_id, appointment_data["discount_id"]),
                    )

                assert app_row is not None
                return app_row
        except ExclusionViolation as exc:
            raise ConflictError(
                message="بازه زمانی انتخاب‌شده هم‌اکنون توسط نوبت دیگری پر شده است.",
                code="SLOT_CONFLICT",
            ) from exc
        except UniqueViolation as exc:
            raise ConflictError(
                message="درخواست رزرو تکراری شناسایی شد.",
                code="DUPLICATE_BOOKING",
            ) from exc

    def get_appointment_detail(self, salon_id: str, appointment_id: str) -> dict[str, Any] | None:
        with self.db.transaction(salon_id=salon_id) as conn:
            app_row = conn.execute(
                "SELECT * FROM appointments WHERE salon_id = %s AND id = %s",
                (salon_id, appointment_id),
            ).fetchone()
            if not app_row:
                return None
            services = conn.execute(
                """
                SELECT * FROM appointment_services
                WHERE salon_id = %s AND appointment_id = %s
                ORDER BY sequence_order ASC
                """,
                (salon_id, appointment_id),
            ).fetchall()
            app_row["services"] = services
            return app_row

    def get_appointment_by_tracking_code(self, salon_id: str, tracking_code: str) -> dict[str, Any] | None:
        with self.db.transaction(salon_id=salon_id) as conn:
            app_row = conn.execute(
                "SELECT * FROM appointments WHERE salon_id = %s AND tracking_code = %s",
                (salon_id, tracking_code),
            ).fetchone()
            if not app_row:
                return None
            app_row["services"] = conn.execute(
                "SELECT * FROM appointment_services WHERE salon_id = %s AND appointment_id = %s ORDER BY sequence_order",
                (salon_id, app_row["id"]),
            ).fetchall()
            return app_row

    def list_customer_appointments(self, salon_id: str, salon_customer_id: str) -> list[dict[str, Any]]:
        with self.db.transaction(salon_id=salon_id) as conn:
            return conn.execute(
                """
                SELECT * FROM appointments
                WHERE salon_id = %s AND salon_customer_id = %s
                ORDER BY start_at DESC
                """,
                (salon_id, salon_customer_id),
            ).fetchall()

    def update_appointment_status(
        self,
        salon_id: str,
        appointment_id: str,
        new_status: str,
        history_entry: dict[str, Any],
        notification_entry: dict[str, Any] | None = None,
        audit_entry: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        with self.db.transaction(salon_id=salon_id) as conn:
            row = conn.execute(
                """
                UPDATE appointments
                   SET status = %s, updated_at = NOW()
                 WHERE salon_id = %s AND id = %s
                RETURNING *
                """,
                (new_status, salon_id, appointment_id),
            ).fetchone()
            conn.execute(
                """
                INSERT INTO appointment_status_history (
                    salon_id, appointment_id, event_type, from_status,
                    to_status, reason, is_policy_override, changed_by_user_id
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    salon_id,
                    appointment_id,
                    history_entry["event_type"],
                    history_entry.get("from_status"),
                    history_entry["to_status"],
                    history_entry.get("reason"),
                    history_entry.get("is_policy_override", False),
                    history_entry.get("changed_by_user_id"),
                ),
            )
            if notification_entry:
                conn.execute(
                    """
                    INSERT INTO notifications (
                        salon_id, appointment_id, salon_customer_id, recipient_phone,
                        category, event_type, channel, payload, status
                    )
                    VALUES (%s, %s, %s, %s, 'operational', %s, 'sms', %s, 'queued')
                    """,
                    (
                        salon_id,
                        appointment_id,
                        row["salon_customer_id"],
                        notification_entry["recipient_phone"],
                        notification_entry["event_type"],
                        Jsonb(notification_entry.get("payload", {})),
                    ),
                )
            if audit_entry:
                conn.execute(
                    """
                    INSERT INTO audit_logs (
                        salon_id, actor_user_id, request_id, action, entity_type, entity_id, old_values, new_values
                    )
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        salon_id,
                        audit_entry.get("actor_user_id"),
                        audit_entry.get("request_id"),
                        audit_entry["action"],
                        audit_entry["entity_type"],
                        appointment_id,
                        Jsonb(audit_entry.get("old_values")) if audit_entry.get("old_values") else None,
                        Jsonb(audit_entry.get("new_values")) if audit_entry.get("new_values") else None,
                    ),
                )
            assert row is not None
            return row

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
        try:
            with self.db.transaction(salon_id=salon_id) as conn:
                conn.execute(
                    "DELETE FROM appointment_services WHERE salon_id = %s AND appointment_id = %s",
                    (salon_id, appointment_id),
                )
                row = conn.execute(
                    """
                    UPDATE appointments
                       SET start_at = %s, end_at = %s, updated_at = NOW()
                     WHERE salon_id = %s AND id = %s
                    RETURNING *
                    """,
                    (new_start_at, new_end_at, salon_id, appointment_id),
                ).fetchone()

                for item in new_service_items:
                    conn.execute(
                        """
                        INSERT INTO appointment_services (
                            id, salon_id, appointment_id, service_id, staff_id, sequence_order,
                            service_title_snapshot, selected_modifiers_snapshot,
                            planned_duration_minutes, buffer_before_minutes, buffer_after_minutes,
                            booked_price, start_at, end_at, blocked_range, is_active_slot
                        )
                        VALUES (
                            %s, %s, %s, %s, %s, %s,
                            %s, %s,
                            %s, %s, %s,
                            %s, %s, %s, %s, TRUE
                        )
                        """,
                        (
                            item["id"],
                            salon_id,
                            appointment_id,
                            item["service_id"],
                            item["staff_id"],
                            item["sequence_order"],
                            item["service_title_snapshot"],
                            Jsonb(item.get("selected_modifiers_snapshot", [])),
                            item["planned_duration_minutes"],
                            item["buffer_before_minutes"],
                            item["buffer_after_minutes"],
                            item["booked_price"],
                            item["start_at"],
                            item["end_at"],
                            Range(item["block_start"], item["block_end"], "[)"),
                        ),
                    )

                for alloc in new_resource_allocations:
                    conn.execute(
                        """
                        INSERT INTO appointment_resource_allocations (
                            salon_id, appointment_service_id, resource_id,
                            resource_unit_no, blocked_range, is_active_slot
                        )
                        VALUES (%s, %s, %s, %s, %s, TRUE)
                        """,
                        (
                            salon_id,
                            alloc["appointment_service_id"],
                            alloc["resource_id"],
                            alloc["resource_unit_no"],
                            Range(alloc["block_start"], alloc["block_end"], "[)"),
                        ),
                    )

                conn.execute(
                    """
                    INSERT INTO appointment_status_history (
                        salon_id, appointment_id, event_type, from_status,
                        to_status, old_start_at, new_start_at, reason,
                        is_policy_override, changed_by_user_id
                    )
                    VALUES (%s, %s, 'reschedule', %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        salon_id,
                        appointment_id,
                        history_entry.get("from_status"),
                        history_entry["to_status"],
                        history_entry.get("old_start_at"),
                        new_start_at,
                        history_entry.get("reason"),
                        history_entry.get("is_policy_override", False),
                        history_entry.get("changed_by_user_id"),
                    ),
                )
                assert row is not None
                return row
        except ExclusionViolation as exc:
            raise ConflictError(
                message="بازه جدید برای جابه‌جایی آزاد نیست؛ نوبت قبلی شما حفظ شد.",
                code="RESCHEDULE_CONFLICT",
            ) from exc

    def expire_pending_holds(self, now: datetime) -> int:
        with self.db.transaction() as conn:
            rows = conn.execute(
                """
                UPDATE appointments
                   SET status = 'cancelled', updated_at = NOW()
                 WHERE status = 'pending'
                   AND hold_expires_at IS NOT NULL
                   AND hold_expires_at <= %s
                RETURNING id
                """,
                (now,),
            ).fetchall()
            return len(rows)
