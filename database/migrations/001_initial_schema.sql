-- ============================================================================
-- Beauty Salon Booking & Management System - Database Schema v1.0
-- Target DBMS: PostgreSQL 15+
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";   -- برای gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS "btree_gist"; -- ضروری برای قید ضد تداخل رزرو (Exclusion Constraint)

-- ============================================================================
-- 1. ENUM TYPES
-- ============================================================================

CREATE TYPE staff_role AS ENUM ('manager', 'stylist', 'receptionist');
CREATE TYPE note_visibility AS ENUM ('manager_only', 'assigned_staff');
CREATE TYPE pricing_type AS ENUM ('fixed', 'range');
CREATE TYPE deposit_rule_type AS ENUM ('inherit', 'none', 'fixed', 'percentage');
CREATE TYPE time_off_type AS ENUM ('leave', 'holiday', 'emergency_block', 'break_override');

CREATE TYPE booking_channel AS ENUM ('online', 'phone', 'walk_in');
CREATE TYPE appointment_status AS ENUM (
    'pending',      -- در انتظار تایید یا پرداخت بیعانه
    'confirmed',    -- تایید شده
    'in_progress',  -- در حال انجام
    'completed',    -- انجام شده
    'cancelled',    -- لغو شده
    'no_show'       -- عدم حضور
);
CREATE TYPE payment_summary_status AS ENUM (
    'unpaid',
    'pending',
    'partially_paid',
    'paid',
    'failed',
    'refund_pending',
    'refunded'
);
CREATE TYPE appointment_event_type AS ENUM ('status_change', 'reschedule', 'manual_edit');

CREATE TYPE discount_type AS ENUM ('fixed', 'percentage');
CREATE TYPE transaction_type AS ENUM ('deposit', 'settlement', 'refund');
CREATE TYPE payment_method AS ENUM ('online_gateway', 'cash', 'pos_card', 'card_to_card');
CREATE TYPE transaction_status AS ENUM ('pending', 'succeeded', 'failed', 'needs_action');

CREATE TYPE notification_category AS ENUM ('operational', 'marketing');
CREATE TYPE notification_channel AS ENUM ('sms', 'in_app');
CREATE TYPE notification_status AS ENUM ('queued', 'sent', 'failed', 'cancelled');

CREATE TYPE review_status AS ENUM ('published', 'flagged', 'hidden');

-- ============================================================================
-- 2. IDENTITY & SECURITY (Global)
-- ============================================================================

CREATE TABLE users (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone_number        VARCHAR(20) NOT NULL UNIQUE, -- فرمت استاندارد مثل +989123456789
    full_name           VARCHAR(150) NOT NULL,
    email               VARCHAR(255) UNIQUE,
    password_hash       TEXT,                        -- هش امن همراه با salt (Argon2id/bcrypt - NFR-09)
    is_phone_verified   BOOLEAN NOT NULL DEFAULT FALSE,
    is_system_admin     BOOLEAN NOT NULL DEFAULT FALSE,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE otp_codes (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone_number        VARCHAR(20) NOT NULL,
    code_hash           TEXT NOT NULL,               -- هرگز کد خام ذخیره نشود
    purpose             VARCHAR(30) NOT NULL,        -- login, register, guest_verify
    attempts_count      SMALLINT NOT NULL DEFAULT 0,
    max_attempts        SMALLINT NOT NULL DEFAULT 5,
    expires_at          TIMESTAMPTZ NOT NULL,
    consumed_at         TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (attempts_count <= max_attempts)
);

CREATE TABLE user_sessions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash  TEXT NOT NULL UNIQUE,
    user_agent          TEXT,
    ip_address          INET,
    expires_at          TIMESTAMPTZ NOT NULL,
    revoked_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 3. SALONS, STAFF & TENANT-ISOLATED CUSTOMERS
-- ============================================================================

CREATE TABLE salons (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                        VARCHAR(150) NOT NULL,
    slug                        VARCHAR(100) NOT NULL UNIQUE, -- نشانی رزرو اختصاصی (FR-108)
    description                 TEXT,
    phone_number                VARCHAR(20) NOT NULL,
    address                     TEXT,
    logo_url                    TEXT,
    timezone                    VARCHAR(64) NOT NULL DEFAULT 'Asia/Tehran', -- BR-03 / NFR-15
    -- سیاست‌های قابل تنظیم سالن بدون تغییر کد (FR-015, FR-049, NFR-30)
    reminder_hours_before       INT NOT NULL DEFAULT 24 CHECK (reminder_hours_before >= 0),
    default_cancellation_hours  INT NOT NULL DEFAULT 12 CHECK (default_cancellation_hours >= 0),
    default_reschedule_hours    INT NOT NULL DEFAULT 12 CHECK (default_reschedule_hours >= 0),
    default_deposit_type        deposit_rule_type NOT NULL DEFAULT 'none'
                                CHECK (default_deposit_type <> 'inherit'),
    default_deposit_value       BIGINT NOT NULL DEFAULT 0 CHECK (default_deposit_value >= 0),
    hold_timeout_minutes        INT NOT NULL DEFAULT 15 CHECK (hold_timeout_minutes BETWEEN 1 AND 120),
    policy_version              INT NOT NULL DEFAULT 1,
    cancellation_policy_text    TEXT,
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE salon_working_hours (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    day_of_week         SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0=شنبه تا 6=جمعه
    open_time           TIME,
    close_time          TIME,
    is_closed           BOOLEAN NOT NULL DEFAULT FALSE,
    UNIQUE (salon_id, day_of_week),
    CHECK (is_closed = TRUE OR (open_time IS NOT NULL AND close_time IS NOT NULL AND close_time > open_time))
);

CREATE TABLE salon_staff (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    role                staff_role NOT NULL,
    display_name        VARCHAR(150) NOT NULL,
    bio                 TEXT,
    specialties         TEXT[],
    avatar_url          TEXT,
    permissions         JSONB NOT NULL DEFAULT '{}'::jsonb, -- مجوزهای جزئی به‌ویژه برای پذیرش (FR-004)
    is_bookable         BOOLEAN NOT NULL DEFAULT FALSE,     -- اگر مدیر خودش آرایشگر هم باشد TRUE می‌شود
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (salon_id, user_id),
    UNIQUE (salon_id, id) -- برای کلید خارجی ترکیبی ضد نشت داده بین سالن‌ها
);

CREATE TABLE salon_customers (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id                    UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    user_id                     UUID REFERENCES users(id) ON DELETE SET NULL, -- NULL برای مهمان/حضوری بدون حساب
    full_name                   VARCHAR(150) NOT NULL,
    phone_number                VARCHAR(20) NOT NULL,
    marketing_opt_in            BOOLEAN NOT NULL DEFAULT FALSE, -- تفکیک رضایت تبلیغاتی (FR-075, BR-14)
    marketing_opt_in_updated_at TIMESTAMPTZ,
    preferences                 JSONB NOT NULL DEFAULT '{}'::jsonb,
    data_deletion_requested_at  TIMESTAMPTZ,                    -- پیگیری درخواست حذف داده (FR-078)
    is_blocked                  BOOLEAN NOT NULL DEFAULT FALSE,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (salon_id, phone_number),
    UNIQUE (salon_id, id)
);

CREATE TABLE customer_notes (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL,
    salon_customer_id   UUID NOT NULL,
    author_staff_id     UUID NOT NULL,
    visibility          note_visibility NOT NULL DEFAULT 'assigned_staff', -- کنترل دسترسی یادداشت (R-15, FR-074)
    content             TEXT NOT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (salon_id, salon_customer_id) REFERENCES salon_customers(salon_id, id) ON DELETE CASCADE,
    FOREIGN KEY (salon_id, author_staff_id)   REFERENCES salon_staff(salon_id, id)     ON DELETE RESTRICT
);

-- ============================================================================
-- 4. SERVICES, MODIFIERS & SHARED RESOURCES
-- ============================================================================

CREATE TABLE service_categories (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    name                VARCHAR(120) NOT NULL,
    sort_order          INT NOT NULL DEFAULT 0,
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (salon_id, name),
    UNIQUE (salon_id, id)
);

CREATE TABLE services (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id                    UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    category_id                 UUID,
    title                       VARCHAR(200) NOT NULL,
    description                 TEXT,
    base_duration_minutes       INT NOT NULL CHECK (base_duration_minutes > 0),
    buffer_before_minutes       INT NOT NULL DEFAULT 0 CHECK (buffer_before_minutes >= 0), -- FR-020
    buffer_after_minutes        INT NOT NULL DEFAULT 0 CHECK (buffer_after_minutes >= 0),  -- FR-020
    pricing_type                pricing_type NOT NULL DEFAULT 'fixed',
    base_price                  BIGINT NOT NULL CHECK (base_price >= 0),
    max_price                   BIGINT,
    estimation_note             TEXT, -- توضیح حدود برآورد (FR-012)
    deposit_type                deposit_rule_type NOT NULL DEFAULT 'inherit',
    deposit_value               BIGINT CHECK (deposit_value IS NULL OR deposit_value >= 0),
    cancellation_hours_override INT CHECK (cancellation_hours_override IS NULL OR cancellation_hours_override >= 0),
    is_active                   BOOLEAN NOT NULL DEFAULT TRUE, -- غیرفعال‌سازی بدون حذف تاریخچه (FR-013)
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (salon_id, id),
    FOREIGN KEY (salon_id, category_id) REFERENCES service_categories(salon_id, id) ON DELETE SET NULL,
    CHECK (
        (pricing_type = 'fixed' AND max_price IS NULL) OR
        (pricing_type = 'range' AND max_price IS NOT NULL AND max_price >= base_price)
    )
);

-- عوامل موثر بر زمان و هزینه مانند طول مو، حجم مو یا تکنیک (FR-011)
CREATE TABLE service_modifiers (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id                UUID NOT NULL,
    service_id              UUID NOT NULL,
    group_name              VARCHAR(100) NOT NULL, -- مثلاً: طول مو
    option_name             VARCHAR(100) NOT NULL, -- مثلاً: بلند (تا کمر)
    extra_duration_minutes  INT NOT NULL DEFAULT 0,
    extra_price_min         BIGINT NOT NULL DEFAULT 0,
    extra_price_max         BIGINT,
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    FOREIGN KEY (salon_id, service_id) REFERENCES services(salon_id, id) ON DELETE CASCADE,
    UNIQUE (service_id, group_name, option_name)
);

-- نگاشت متخصصان مجاز برای هر خدمت (FR-010, FR-016)
CREATE TABLE staff_services (
    salon_id                UUID NOT NULL,
    staff_id                UUID NOT NULL,
    service_id              UUID NOT NULL,
    custom_duration_minutes INT CHECK (custom_duration_minutes IS NULL OR custom_duration_minutes > 0),
    custom_price            BIGINT CHECK (custom_price IS NULL OR custom_price >= 0),
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (staff_id, service_id),
    FOREIGN KEY (salon_id, staff_id)   REFERENCES salon_staff(salon_id, id) ON DELETE CASCADE,
    FOREIGN KEY (salon_id, service_id) REFERENCES services(salon_id, id)    ON DELETE CASCADE
);

-- منابع مشترک یا انحصاری مانند اتاق رنگ، صندلی VIP یا دستگاه لیزر (FR-018, BR-02)
CREATE TABLE resources (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    name                VARCHAR(120) NOT NULL,
    resource_type       VARCHAR(60) NOT NULL, -- room, device, chair
    capacity            INT NOT NULL DEFAULT 1 CHECK (capacity >= 1),
    is_active           BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (salon_id, name),
    UNIQUE (salon_id, id)
);

CREATE TABLE service_resources (
    salon_id            UUID NOT NULL,
    service_id          UUID NOT NULL,
    resource_id         UUID NOT NULL,
    required_quantity   INT NOT NULL DEFAULT 1 CHECK (required_quantity >= 1),
    PRIMARY KEY (service_id, resource_id),
    FOREIGN KEY (salon_id, service_id)  REFERENCES services(salon_id, id)  ON DELETE CASCADE,
    FOREIGN KEY (salon_id, resource_id) REFERENCES resources(salon_id, id) ON DELETE CASCADE
);

-- ============================================================================
-- 5. SHIFTS, BREAKS, LEAVES & EMERGENCY BLOCKS
-- ============================================================================

CREATE TABLE staff_shifts (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL,
    staff_id            UUID NOT NULL,
    day_of_week         SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time          TIME,
    end_time            TIME,
    break_start_time    TIME,
    break_end_time      TIME,
    is_working          BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (staff_id, day_of_week),
    FOREIGN KEY (salon_id, staff_id) REFERENCES salon_staff(salon_id, id) ON DELETE CASCADE,
    CHECK (is_working = FALSE OR (start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)),
    CHECK (
        (break_start_time IS NULL AND break_end_time IS NULL) OR
        (break_start_time IS NOT NULL AND break_end_time IS NOT NULL
         AND break_end_time > break_start_time
         AND break_start_time >= start_time AND break_end_time <= end_time)
    )
);

-- مرخصی آرایشگر، تعطیلی سالن و بلوکه اضطراری بازه (FR-017, FR-025)
CREATE TABLE staff_time_offs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    staff_id            UUID, -- اگر NULL باشد یعنی تعطیلی/بلوک کل سالن است
    block_type          time_off_type NOT NULL,
    start_at            TIMESTAMPTZ NOT NULL,
    end_at              TIMESTAMPTZ NOT NULL,
    reason              TEXT,
    created_by_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (salon_id, staff_id) REFERENCES salon_staff(salon_id, id) ON DELETE CASCADE,
    CHECK (end_at > start_at)
);

-- ============================================================================
-- 6. DISCOUNTS (V1.0 - FR-064)
-- ============================================================================

CREATE TABLE discounts (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id                UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    code                    VARCHAR(50) NOT NULL,
    title                   VARCHAR(150) NOT NULL,
    discount_type           discount_type NOT NULL,
    discount_value          BIGINT NOT NULL CHECK (discount_value > 0),
    max_discount_amount     BIGINT CHECK (max_discount_amount IS NULL OR max_discount_amount >= 0),
    min_order_amount        BIGINT NOT NULL DEFAULT 0 CHECK (min_order_amount >= 0),
    starts_at               TIMESTAMPTZ NOT NULL,
    ends_at                 TIMESTAMPTZ NOT NULL,
    usage_limit             INT CHECK (usage_limit IS NULL OR usage_limit > 0),
    used_count              INT NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    applicable_service_id   UUID, -- اختیاری: محدود به یک خدمت خاص
    applicable_customer_id  UUID, -- اختیاری: محدود به یک مشتری خاص
    is_active               BOOLEAN NOT NULL DEFAULT TRUE,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (salon_id, code),
    UNIQUE (salon_id, id),
    FOREIGN KEY (salon_id, applicable_service_id)  REFERENCES services(salon_id, id)        ON DELETE SET NULL,
    FOREIGN KEY (salon_id, applicable_customer_id) REFERENCES salon_customers(salon_id, id) ON DELETE SET NULL,
    CHECK (ends_at > starts_at),
    CHECK (discount_type <> 'percentage' OR discount_value <= 100)
);

-- ============================================================================
-- 7. CORE BOOKING ENGINE (ATOMIC NO-OVERLAP GUARANTEE)
-- ============================================================================

CREATE TABLE appointments (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id                    UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    salon_customer_id           UUID NOT NULL,
    tracking_code               VARCHAR(20) NOT NULL, -- FR-032
    booking_channel             booking_channel NOT NULL DEFAULT 'online',
    status                      appointment_status NOT NULL DEFAULT 'pending',
    payment_status              payment_summary_status NOT NULL DEFAULT 'unpaid',
    start_at                    TIMESTAMPTZ NOT NULL,
    end_at                      TIMESTAMPTZ NOT NULL,
    hold_expires_at             TIMESTAMPTZ,          -- زمان انقضای نگهداری موقت برای بیعانه (FR-036, BR-05)
    -- تفکیک مبالغ رزروشده و نهایی (BR-11, NFR-29)
    booked_total_amount         BIGINT NOT NULL CHECK (booked_total_amount >= 0),
    discount_id                 UUID,
    discount_amount             BIGINT NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    required_deposit_amount     BIGINT NOT NULL DEFAULT 0 CHECK (required_deposit_amount >= 0),
    final_service_amount        BIGINT CHECK (final_service_amount IS NULL OR final_service_amount >= 0),
    -- اسنپ‌شات قوانین لغو و تایید مشتری در لحظه رزرو (FR-033, BR-07, R-20)
    policy_snapshot             JSONB NOT NULL,
    customer_note               TEXT,
    idempotency_key             VARCHAR(100),         -- جلوگیری از رزرو تکراری (FR-037, NFR-20)
    created_by_user_id          UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (salon_id, tracking_code),
    UNIQUE (salon_id, id),
    FOREIGN KEY (salon_id, salon_customer_id) REFERENCES salon_customers(salon_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (salon_id, discount_id)       REFERENCES discounts(salon_id, id)       ON DELETE SET NULL,
    CHECK (end_at > start_at)
);

CREATE UNIQUE INDEX uq_appointments_idempotency
    ON appointments (salon_id, idempotency_key)
    WHERE idempotency_key IS NOT NULL;

-- ریز خدمات متوالی داخل هر نوبت (FR-028, FR-029, FR-014, FR-067, FR-068)
CREATE TABLE appointment_services (
    id                          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id                    UUID NOT NULL,
    appointment_id              UUID NOT NULL,
    service_id                  UUID NOT NULL,
    staff_id                    UUID NOT NULL,
    sequence_order              SMALLINT NOT NULL CHECK (sequence_order >= 1),
    -- اسنپ‌شات غیرقابل بازنویسی در زمان رزرو (FR-014)
    service_title_snapshot      VARCHAR(200) NOT NULL,
    selected_modifiers_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
    planned_duration_minutes    INT NOT NULL CHECK (planned_duration_minutes > 0),
    buffer_before_minutes       INT NOT NULL DEFAULT 0 CHECK (buffer_before_minutes >= 0),
    buffer_after_minutes        INT NOT NULL DEFAULT 0 CHECK (buffer_after_minutes >= 0),
    booked_price                BIGINT NOT NULL CHECK (booked_price >= 0),
    final_price                 BIGINT CHECK (final_price IS NULL OR final_price >= 0),
    -- بازه برنامه‌ریزی‌شده و بازه قفل‌شده (شامل بافر قبل و بعد)
    start_at                    TIMESTAMPTZ NOT NULL,
    end_at                      TIMESTAMPTZ NOT NULL,
    blocked_range               TSTZRANGE NOT NULL,
    is_active_slot              BOOLEAN NOT NULL DEFAULT TRUE, -- همگام با وضعیت نوبت از طریق تریگر
    -- ثبت زمان و عملکرد واقعی توسط آرایشگر (FR-067, FR-068, FR-087)
    actual_start_at             TIMESTAMPTZ,
    actual_end_at               TIMESTAMPTZ,
    technical_note              TEXT,
    UNIQUE (salon_id, id),
    UNIQUE (appointment_id, sequence_order),
    FOREIGN KEY (salon_id, appointment_id) REFERENCES appointments(salon_id, id) ON DELETE CASCADE,
    FOREIGN KEY (salon_id, service_id)     REFERENCES services(salon_id, id)     ON DELETE RESTRICT,
    FOREIGN KEY (salon_id, staff_id)       REFERENCES salon_staff(salon_id, id)  ON DELETE RESTRICT,
    CHECK (end_at > start_at),
    CHECK (NOT isempty(blocked_range) AND lower(blocked_range) <= start_at AND upper(blocked_range) >= end_at),
    CHECK (actual_end_at IS NULL OR actual_start_at IS NOT NULL AND actual_end_at >= actual_start_at),
    -- قید اتمیک ضد تداخل رزرو آرایشگر در سطح موتور دیتابیس (BR-02, NFR-03, R-08)
    CONSTRAINT ex_no_overlapping_staff_bookings
        EXCLUDE USING gist (
            salon_id WITH =,
            staff_id WITH =,
            blocked_range WITH &&
        ) WHERE (is_active_slot = TRUE)
);

-- تخصیص اتمیک منابع مشترک (اتاق/دستگاه) با پشتیبانی از ظرفیت >= 1 (FR-018, BR-02)
CREATE TABLE appointment_resource_allocations (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id                UUID NOT NULL,
    appointment_service_id  UUID NOT NULL,
    resource_id             UUID NOT NULL,
    resource_unit_no        INT NOT NULL DEFAULT 1 CHECK (resource_unit_no >= 1), -- شماره واحد از 1 تا capacity
    blocked_range           TSTZRANGE NOT NULL,
    is_active_slot          BOOLEAN NOT NULL DEFAULT TRUE,
    FOREIGN KEY (salon_id, appointment_service_id) REFERENCES appointment_services(salon_id, id) ON DELETE CASCADE,
    FOREIGN KEY (salon_id, resource_id)            REFERENCES resources(salon_id, id)            ON DELETE RESTRICT,
    CHECK (NOT isempty(blocked_range)),
    -- جلوگیری قطعی از تخصیص هم‌زمان یک واحد منبع
    CONSTRAINT ex_no_overlapping_resource_allocations
        EXCLUDE USING gist (
            salon_id WITH =,
            resource_id WITH =,
            resource_unit_no WITH =,
            blocked_range WITH &&
        ) WHERE (is_active_slot = TRUE)
);

-- تاریخچه گذار وضعیت‌ها و جابه‌جایی نوبت (FR-039, FR-043, FR-045, BR-07, BR-09)
CREATE TABLE appointment_status_history (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL,
    appointment_id      UUID NOT NULL,
    event_type          appointment_event_type NOT NULL,
    from_status         appointment_status,
    to_status           appointment_status NOT NULL,
    old_start_at        TIMESTAMPTZ,
    new_start_at        TIMESTAMPTZ,
    reason              TEXT,
    is_policy_override  BOOLEAN NOT NULL DEFAULT FALSE,
    changed_by_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (salon_id, appointment_id) REFERENCES appointments(salon_id, id) ON DELETE CASCADE
);

-- لینک/کد امن محدودمدت برای مشتری مهمان (FR-002)
CREATE TABLE guest_access_tokens (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL,
    appointment_id      UUID NOT NULL,
    token_hash          TEXT NOT NULL UNIQUE,
    expires_at          TIMESTAMPTZ NOT NULL,
    revoked_at          TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (salon_id, appointment_id) REFERENCES appointments(salon_id, id) ON DELETE CASCADE
);

-- ============================================================================
-- 8. TRANSACTIONS & NOTIFICATIONS
-- ============================================================================

-- دفتر کل تراکنش‌های مالی (بیعانه، تسویه حضوری/آنلاین، بازپرداخت - FR-059, FR-063, BR-06, BR-11)
CREATE TABLE transactions (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL,
    appointment_id      UUID NOT NULL,
    transaction_type    transaction_type NOT NULL,
    payment_method      payment_method NOT NULL,
    amount              BIGINT NOT NULL CHECK (amount > 0),
    status              transaction_status NOT NULL DEFAULT 'pending',
    gateway_name        VARCHAR(50),
    gateway_ref_id      VARCHAR(150),
    authority_code      VARCHAR(150),
    idempotency_key     VARCHAR(100) NOT NULL, -- جلوگیری از ثبت پرداخت تکراری (NFR-20, R-19)
    recorded_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    note                TEXT,
    paid_at             TIMESTAMPTZ,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (salon_id, appointment_id) REFERENCES appointments(salon_id, id) ON DELETE RESTRICT,
    UNIQUE (salon_id, idempotency_key)
);

CREATE UNIQUE INDEX uq_transactions_gateway_ref
    ON transactions (gateway_name, gateway_ref_id)
    WHERE gateway_ref_id IS NOT NULL AND status = 'succeeded';

-- صف و تاریخچه اعلان‌ها با تفکیک عملیاتی و تبلیغاتی (FR-047, FR-048, BR-14, NFR-24)
CREATE TABLE notifications (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID NOT NULL REFERENCES salons(id) ON DELETE CASCADE,
    appointment_id      UUID,
    salon_customer_id   UUID,
    recipient_phone     VARCHAR(20) NOT NULL,
    category            notification_category NOT NULL DEFAULT 'operational',
    event_type          VARCHAR(60) NOT NULL, -- booking_confirmed, reminder, cancelled, rescheduled
    channel             notification_channel NOT NULL DEFAULT 'sms',
    payload             JSONB NOT NULL DEFAULT '{}'::jsonb,
    status              notification_status NOT NULL DEFAULT 'queued',
    retry_count         SMALLINT NOT NULL DEFAULT 0,
    scheduled_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sent_at             TIMESTAMPTZ,
    error_message       TEXT,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (salon_id, appointment_id)    REFERENCES appointments(salon_id, id)    ON DELETE SET NULL,
    FOREIGN KEY (salon_id, salon_customer_id) REFERENCES salon_customers(salon_id, id) ON DELETE SET NULL
);

-- ============================================================================
-- 9. REVIEWS & SYSTEM AUDIT LOGS
-- ============================================================================

-- نظرات و امتیازدهی معتبر فقط پس از انجام خدمت (FR-079 تا FR-082, BR-12, R-31)
CREATE TABLE reviews (
    id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id                UUID NOT NULL,
    appointment_id          UUID NOT NULL,
    appointment_service_id  UUID NOT NULL,
    salon_customer_id       UUID NOT NULL,
    staff_id                UUID NOT NULL,
    service_id              UUID NOT NULL,
    rating                  SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment                 TEXT,
    status                  review_status NOT NULL DEFAULT 'published',
    flagged_reason          TEXT,
    manager_reply           TEXT,
    replied_by_user_id      UUID REFERENCES users(id) ON DELETE SET NULL,
    replied_at              TIMESTAMPTZ,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    FOREIGN KEY (salon_id, appointment_id)         REFERENCES appointments(salon_id, id)         ON DELETE RESTRICT,
    FOREIGN KEY (salon_id, appointment_service_id) REFERENCES appointment_services(salon_id, id) ON DELETE RESTRICT,
    FOREIGN KEY (salon_id, salon_customer_id)      REFERENCES salon_customers(salon_id, id)      ON DELETE RESTRICT,
    FOREIGN KEY (salon_id, staff_id)               REFERENCES salon_staff(salon_id, id)          ON DELETE RESTRICT,
    FOREIGN KEY (salon_id, service_id)             REFERENCES services(salon_id, id)             ON DELETE RESTRICT,
    -- تضمین حداکثر یک نظر برای هر خدمت انجام‌شده توسط همان مشتری (FR-080, BR-12)
    UNIQUE (appointment_service_id, salon_customer_id)
);

-- ثبت ممیزی عملیات حساس (FR-006, FR-071, NFR-19, NFR-27)
CREATE TABLE audit_logs (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    salon_id            UUID REFERENCES salons(id) ON DELETE SET NULL,
    actor_user_id       UUID REFERENCES users(id)  ON DELETE SET NULL,
    request_id          VARCHAR(100),
    action              VARCHAR(100) NOT NULL, -- permission_changed, login_failed, refund_issued, policy_override
    entity_type         VARCHAR(60) NOT NULL,
    entity_id           UUID,
    old_values          JSONB,
    new_values          JSONB,
    ip_address          INET,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 10. TRIGGER: AUTOMATIC SLOT RELEASE / RE-LOCK ON STATUS CHANGE
-- ============================================================================

CREATE OR REPLACE FUNCTION fn_sync_appointment_active_slots()
RETURNS TRIGGER AS $$
DECLARE
    v_should_be_active BOOLEAN;
BEGIN
    v_should_be_active := NEW.status IN ('pending', 'confirmed', 'in_progress');

    IF OLD.status IS DISTINCT FROM NEW.status THEN
        UPDATE appointment_services
           SET is_active_slot = v_should_be_active
         WHERE salon_id = NEW.salon_id
           AND appointment_id = NEW.id;

        UPDATE appointment_resource_allocations ara
           SET is_active_slot = v_should_be_active
          FROM appointment_services aps
         WHERE ara.salon_id = aps.salon_id
           AND ara.appointment_service_id = aps.id
           AND aps.salon_id = NEW.salon_id
           AND aps.appointment_id = NEW.id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_sync_appointment_active_slots
AFTER UPDATE OF status ON appointments
FOR EACH ROW
EXECUTE FUNCTION fn_sync_appointment_active_slots();

-- ============================================================================
-- 11. PERFORMANCE INDEXES (NFR-01, NFR-02, R-32)
-- ============================================================================

-- تقویم روزانه/هفتگی سالن و گزارش‌های مدیریتی
CREATE INDEX idx_appointments_salon_time
    ON appointments (salon_id, start_at, status);

CREATE INDEX idx_appointments_customer
    ON appointments (salon_id, salon_customer_id, start_at DESC);

-- پاک‌سازی سریع نگهداری‌های موقت منقضی‌شده (FR-036)
CREATE INDEX idx_appointments_pending_holds
    ON appointments (hold_expires_at)
    WHERE status = 'pending' AND hold_expires_at IS NOT NULL;

-- تقویم اختصاصی آرایشگر و محاسبه بازه‌های آزاد
CREATE INDEX idx_app_services_staff_time
    ON appointment_services (salon_id, staff_id, start_at, end_at)
    WHERE is_active_slot = TRUE;

CREATE INDEX idx_time_offs_salon_range
    ON staff_time_offs (salon_id, staff_id, start_at, end_at);

-- گزارش مالی و تطبیق تراکنش‌ها
CREATE INDEX idx_transactions_salon_paid
    ON transactions (salon_id, status, paid_at);

CREATE INDEX idx_transactions_appointment
    ON transactions (salon_id, appointment_id);

-- پردازش صف اعلان‌ها توسط Worker
CREATE INDEX idx_notifications_queue
    ON notifications (status, scheduled_at)
    WHERE status = 'queued';

-- نمایش نظرات تاییدشده یک آرایشگر یا خدمت
CREATE INDEX idx_reviews_staff_published
    ON reviews (salon_id, staff_id, created_at DESC)
    WHERE status = 'published';

-- ممیزی و جستجوی OTP
CREATE INDEX idx_audit_logs_salon_time
    ON audit_logs (salon_id, created_at DESC);

CREATE INDEX idx_otp_phone_active
    ON otp_codes (phone_number, expires_at DESC)
    WHERE consumed_at IS NULL;

-- ============================================================================
-- 12. DEFENSE-IN-DEPTH: ROW-LEVEL SECURITY (RLS) TEMPLATE (R-13, NFR-08)
-- ============================================================================
-- بک‌اند در ابتدای هر تراکنش متغیر نشست زیر را ست می‌کند:
--   SET LOCAL app.current_salon_id = '<salon-uuid>';
-- به این ترتیب حتی اگر کوئری WHERE salon_id = ... را فراموش کند، داده‌ای نشت نمی‌کند.

ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_appointments ON appointments
    USING (salon_id = NULLIF(current_setting('app.current_salon_id', TRUE), '')::uuid);

ALTER TABLE salon_customers ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_customers ON salon_customers
    USING (salon_id = NULLIF(current_setting('app.current_salon_id', TRUE), '')::uuid);

ALTER TABLE customer_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_customer_notes ON customer_notes
    USING (salon_id = NULLIF(current_setting('app.current_salon_id', TRUE), '')::uuid);

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_transactions ON transactions
    USING (salon_id = NULLIF(current_setting('app.current_salon_id', TRUE), '')::uuid);