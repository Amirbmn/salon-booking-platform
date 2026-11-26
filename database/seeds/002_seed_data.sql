-- داده‌های آزمایشی نسخه 1.0 (با شناسه‌های ثابت برای تست آسان)
BEGIN;

-- 1. ساخت کاربران پایه (مدیر، آرایشگر، مشتری)
INSERT INTO users (id, phone_number, full_name, is_phone_verified) VALUES
('20000000-0000-0000-0000-000000000001', '+989120000001', 'سارا رضایی (مدیر)', TRUE),
('20000000-0000-0000-0000-000000000002', '+989120000002', 'نگین محمدی (آرایشگر)', TRUE),
('20000000-0000-0000-0000-000000000003', '+989120000003', 'مهسا کریمی (مشتری)', TRUE);

-- 2. ساخت سالن آزمایشی
INSERT INTO salons (id, name, slug, phone_number, timezone, cancellation_policy_text) VALUES
('10000000-0000-0000-0000-000000000001', 'سالن زیبایی رز', 'rose-salon', '+982188000001', 'Asia/Tehran', 'لغو تا ۱۲ ساعت قبل رایگان است.');

-- 3. ساعات کاری سالن (شنبه تا پنج‌شنبه 9 تا 20، جمعه تعطیل)
INSERT INTO salon_working_hours (salon_id, day_of_week, open_time, close_time, is_closed) VALUES
('10000000-0000-0000-0000-000000000001', 0, '09:00', '20:00', FALSE),
('10000000-0000-0000-0000-000000000001', 1, '09:00', '20:00', FALSE),
('10000000-0000-0000-0000-000000000001', 2, '09:00', '20:00', FALSE),
('10000000-0000-0000-0000-000000000001', 3, '09:00', '20:00', FALSE),
('10000000-0000-0000-0000-000000000001', 4, '09:00', '20:00', FALSE),
('10000000-0000-0000-0000-000000000001', 5, '09:00', '20:00', FALSE),
('10000000-0000-0000-0000-000000000001', 6, NULL, NULL, TRUE);

-- 4. تعریف کارکنان سالن
INSERT INTO salon_staff (id, salon_id, user_id, role, display_name, is_bookable) VALUES
('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000001', 'manager', 'سارا رضایی', FALSE),
('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000002', 'stylist', 'نگین محمدی', TRUE);

-- 5. پرونده مشتری در سالن
INSERT INTO salon_customers (id, salon_id, user_id, full_name, phone_number, marketing_opt_in) VALUES
('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000003', 'مهسا کریمی', '+989120000003', TRUE);

-- 6. دسته‌بندی، خدمت، منبع مشترک و اتصال به آرایشگر
INSERT INTO service_categories (id, salon_id, name, sort_order) VALUES
('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'خدمات مو', 1);

INSERT INTO services (id, salon_id, category_id, title, base_duration_minutes, buffer_after_minutes, pricing_type, base_price) VALUES
('60000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'کوتاهی ژورنالی', 60, 15, 'fixed', 5000000);

INSERT INTO staff_services (salon_id, staff_id, service_id) VALUES
('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', '60000000-0000-0000-0000-000000000001');

INSERT INTO resources (id, salon_id, name, resource_type, capacity) VALUES
('70000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'صندلی VIP کوتاهی', 'chair', 1);

INSERT INTO service_resources (salon_id, service_id, resource_id, required_quantity) VALUES
('10000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', '70000000-0000-0000-0000-000000000001', 1);

-- 7. شیفت آرایشگر برای روز شنبه (day_of_week = 0)
INSERT INTO staff_shifts (salon_id, staff_id, day_of_week, start_time, end_time, break_start_time, break_end_time) VALUES
('10000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000002', 0, '09:00', '18:00', '13:00', '14:00');

-- 8. ثبت یک نوبت نمونه تاییدشده (ساعت 10:00 تا 11:00 + 15 دقیقه بافر تا 11:15)
INSERT INTO appointments (
    id, salon_id, salon_customer_id, tracking_code, booking_channel, status,
    payment_status, start_at, end_at, booked_total_amount, policy_snapshot
) VALUES (
    '80000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '40000000-0000-0000-0000-000000000001',
    'RS-1001',
    'online',
    'confirmed',
    'unpaid',
    '2026-12-01 10:00:00+03:30',
    '2026-12-01 11:00:00+03:30',
    5000000,
    '{"policy_version": 1, "cancellation_hours": 12}'::jsonb
);

INSERT INTO appointment_services (
    id, salon_id, appointment_id, service_id, staff_id, sequence_order,
    service_title_snapshot, planned_duration_minutes, buffer_after_minutes,
    booked_price, start_at, end_at, blocked_range, is_active_slot
) VALUES (
    '90000000-0000-0000-0000-000000000001',
    '10000000-0000-0000-0000-000000000001',
    '80000000-0000-0000-0000-000000000001',
    '60000000-0000-0000-0000-000000000001',
    '30000000-0000-0000-0000-000000000002',
    1,
    'کوتاهی ژورنالی',
    60,
    15,
    5000000,
    '2026-12-01 10:00:00+03:30',
    '2026-12-01 11:00:00+03:30',
    tstzrange('2026-12-01 10:00:00+03:30', '2026-12-01 11:15:00+03:30', '[)'),
    TRUE
);

COMMIT;