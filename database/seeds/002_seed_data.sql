-- ============================================================================
-- داده‌های پایه آزمایشی (همگام با دستور seed_salon در بک‌اند Django - بدون رزرو قبلی)
-- ============================================================================
BEGIN;

-- 1. ساخت کاربران دمو (مدیر، دو آرایشگر، مشتری تستی)
-- رمزهای پیش‌فرض: admin / admin | stylist / stylist1234 | stylist2 / stylist1234 | testuser / TestUser1234
INSERT INTO users (
    id, username, phone_number, full_name, email, password, last_login,
    is_superuser, is_staff, is_system_admin, is_phone_verified, is_active,
    marketing_opt_in, created_at, updated_at
) VALUES
(
    '20000000-0000-0000-0000-000000000001',
    'admin',
    '+989120000001',
    'سارا رضایی',
    NULL,
    'pbkdf2_sha256$1000000$G0nCO9oDYHu0JoZTETc2IZ$DUbm7wysd6kFITKSoDzAAxUX+Tq9sN7ACWVgNKVrbwA=',
    NULL, FALSE, FALSE, FALSE, TRUE, TRUE, FALSE, NOW(), NOW()
),
(
    '20000000-0000-0000-0000-000000000002',
    'stylist',
    '+989120000002',
    'نگین محمدی',
    NULL,
    'pbkdf2_sha256$1000000$UQksb2qWroeB1ECMUm6xVk$uzgZ5vdcF73zCd8lxvDYrNTZvujHWvVeeUSLrQi5Lwk=',
    NULL, FALSE, FALSE, FALSE, TRUE, TRUE, FALSE, NOW(), NOW()
),
(
    '20000000-0000-0000-0000-000000000005',
    'stylist2',
    '+989120000005',
    'الهام نوری',
    NULL,
    'pbkdf2_sha256$1000000$5Wh4W7dE8rg8avXvE5lFah$288jHDMtm6pWC9TgGTVx8uM9NrfvMZLTZAH6j5HFQzs=',
    NULL, FALSE, FALSE, FALSE, TRUE, TRUE, FALSE, NOW(), NOW()
),
(
    '20000000-0000-0000-0000-000000000003',
    'testuser',
    '+989123456789',
    'کیارش تستی',
    NULL,
    'pbkdf2_sha256$1000000$Feg84WlfPZBRHT59KQyRvI$Ru2PpyYwhgwy3nxRli287UfrcCZTbGEx4IoqVxB9CaY=',
    NULL, FALSE, FALSE, FALSE, TRUE, TRUE, FALSE, NOW(), NOW()
)
ON CONFLICT DO NOTHING;

-- 2. ساخت سالن آزمایشی
INSERT INTO salons (
    id, name, slug, description, phone_number, address, logo_url, timezone,
    reminder_hours_before, default_cancellation_hours, default_reschedule_hours,
    default_deposit_type, default_deposit_value, hold_timeout_minutes,
    policy_version, cancellation_policy_text, is_active, created_at, updated_at
) VALUES (
    '10000000-0000-0000-0000-000000000001',
    'سالن زیبایی رز',
    'rose-salon',
    NULL,
    '+982188000001',
    NULL,
    NULL,
    'Asia/Tehran',
    24,
    12,
    12,
    'none',
    0,
    15,
    1,
    'لغو تا ۱۲ ساعت قبل رایگان است.',
    TRUE,
    NOW(),
    NOW()
)
ON CONFLICT DO NOTHING;

-- 3. ساعات کاری سالن (شنبه تا پنج‌شنبه 9 تا 20، جمعه تعطیل)
INSERT INTO salon_working_hours (id, salon_id, day_of_week, open_time, close_time, is_closed) VALUES
('11000000-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', 0, '09:00', '20:00', FALSE),
('11000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 1, '09:00', '20:00', FALSE),
('11000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', 2, '09:00', '20:00', FALSE),
('11000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', 3, '09:00', '20:00', FALSE),
('11000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', 4, '09:00', '20:00', FALSE),
('11000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', 5, '09:00', '20:00', FALSE),
('11000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001', 6, NULL, NULL, TRUE)
ON CONFLICT DO NOTHING;

-- 4. تعریف کارکنان سالن
INSERT INTO salon_staff (
    id, salon_id, user_id, role, display_name, bio, specialties, avatar_url,
    permissions, is_bookable, is_active, created_at, updated_at
) VALUES
(
    '30000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000001',
    'manager',
    'سارا رضایی',
    NULL, '[]'::jsonb, NULL, '{}'::jsonb, FALSE, TRUE, NOW(), NOW()
),
(
    '30000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000002',
    'stylist',
    'نگین محمدی',
    NULL, '[]'::jsonb, NULL, '{}'::jsonb, TRUE, TRUE, NOW(), NOW()
),
(
    '30000000-0000-0000-0000-000000000003',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000005',
    'stylist',
    'الهام نوری',
    NULL, '[]'::jsonb, NULL, '{}'::jsonb, TRUE, TRUE, NOW(), NOW()
)
ON CONFLICT DO NOTHING;

-- 5. پرونده مشتری آزمایشی در سالن
INSERT INTO salon_customers (
    id, salon_id, user_id, full_name, phone_number, marketing_opt_in,
    marketing_opt_in_updated_at, preferences, data_deletion_requested_at,
    is_blocked, created_at, updated_at
) VALUES (
    '40000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '20000000-0000-0000-0000-000000000003',
    'کیارش تستی',
    '+989123456789',
    FALSE,
    NULL,
    '{}'::jsonb,
    NULL,
    FALSE,
    NOW(),
    NOW()
)
ON CONFLICT DO NOTHING;

-- 6. دسته‌بندی، خدمات، عوامل تغییر، منبع مشترک و نگاشت به آرایشگران
INSERT INTO service_categories (id, salon_id, name, sort_order, is_active) VALUES
('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'خدمات مو', 1, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO services (
    id, salon_id, category_id, title, description, base_duration_minutes,
    buffer_before_minutes, buffer_after_minutes, pricing_type, base_price, max_price,
    estimation_note, deposit_type, deposit_value, cancellation_hours_override,
    is_active, created_at, updated_at
) VALUES
(
    '60000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000001',
    'کوتاهی ژورنالی',
    NULL, 60, 0, 15, 'fixed', 5000000, NULL, NULL, 'inherit', NULL, NULL,
    TRUE, NOW(), NOW()
),
(
    '60000000-0000-0000-0000-000000000002',
    '10000000-0000-0000-0000-000000000001',
    '50000000-0000-0000-0000-000000000001',
    'رنگ و مش',
    NULL, 90, 0, 15, 'range', 12000000, 25000000, NULL, 'fixed', 2000000, NULL,
    TRUE, NOW(), NOW()
)
ON CONFLICT DO NOTHING;

INSERT INTO service_modifiers (
    id, salon_id, service_id, group_name, option_name,
    extra_duration_minutes, extra_price_min, extra_price_max, is_active
) VALUES (
    '61000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '60000000-0000-0000-0000-000000000002',
    'طول مو',
    'بلند (تا کمر)',
    30,
    5000000,
    8000000,
    TRUE
)
ON CONFLICT DO NOTHING;

INSERT INTO staff_services (id, salon_id, staff_id, service_id, custom_duration_minutes, custom_price, is_active) VALUES
('62000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001', NULL, NULL, TRUE),
('62000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000002', NULL, NULL, TRUE),
('62000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', '60000000-0000-0000-0000-000000000001', NULL, NULL, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO resources (id, salon_id, name, resource_type, capacity, is_active) VALUES
('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'صندلی VIP کوتاهی', 'chair', 1, TRUE)
ON CONFLICT DO NOTHING;

INSERT INTO service_resources (id, salon_id, service_id, resource_id, required_quantity) VALUES
('71000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', 1)
ON CONFLICT DO NOTHING;

-- 7. شیفت آرایشگران برای روزهای شنبه تا پنج‌شنبه (day_of_week = 0..5)
INSERT INTO staff_shifts (id, salon_id, staff_id, day_of_week, start_time, end_time, break_start_time, break_end_time, is_working) VALUES
('72000000-0000-0000-0000-000000000000', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 0, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 1, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 2, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 3, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 4, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 5, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 0, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 1, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000012', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 2, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000013', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 3, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000014', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 4, '09:00', '18:00', '13:00', '14:00', TRUE),
('72000000-0000-0000-0000-000000000015', '10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000003', 5, '09:00', '18:00', '13:00', '14:00', TRUE)
ON CONFLICT DO NOTHING;

COMMIT;
