# مستندات مدل داده و ساختار پایگاه داده

**پروژه:** سامانه رزرو و مدیریت آرایشگاه زنانه  
**سیستم مدیریت پایگاه داده (DBMS):** PostgreSQL 15+ (آزمایش‌شده روی PostgreSQL 18.7) و پشتیبانی توسعه از SQLite  
**لایه نگاشت شیء‌گرا (ORM):** Django 5.2 ORM (`accounts`، `salons`، `bookings`)  

---

## ۱. نمای کلی و منابع مرتبط

پایگاه داده این سامانه با رویکرد **چندسالنی (Multi-Tenant)**، **ردیابی ممیزی (Audit Trail)**، **ثبت تراکنش‌های اتمیک** و **نگهداری اسنپ‌شات تاریخی نوبت‌ها** طراحی شده است. ساختار عملیاتی پایگاه داده توسط مایگریشن‌های Django مدیریت می‌شود و اسکریپت‌های SQL و نمودارهای ERD زیر دقیقاً با پایگاه داده واقعی همگام‌سازی شده‌اند:

| منبع | مسیر فایل | کاربرد |
| :--- | :--- | :--- |
| **اسکریپت ساختار جداول** | [`database/migrations/001_initial_schema.sql`](../../database/migrations/001_initial_schema.sql) | تعریف کامل ۳۵ جدول، کلیدها و ایندکس‌های PostgreSQL |
| **اسکریپت داده‌های پایه** | [`database/seeds/002_seed_data.sql`](../../database/seeds/002_seed_data.sql) | داده‌های نمونه همگام با دستور مدیریتی `seed_salon` |
| **نمودار ERD کامل (با ستون‌ها)** | [`docs/database/erd.mmd`](./erd.mmd) / [`erd.png`](./erd.png) | نمایش کامل ۳۵ جدول، ستون‌ها و ۶۹ رابطه کلید خارجی |
| **نمودار ERD خلاصه (نمای کلی)** | [`docs/database/erd2.mmd`](./erd2.mmd) / [`erd2.png`](./erd2.png) | نمایش نام جداول و روابط کلید خارجی برای دید معماری |
| **تنظیمات اتصال پایگاه داده** | [`backend/config/settings.py`](../../backend/config/settings.py) | انتخاب خودکار PostgreSQL با `DATABASE_URL` یا SQLite |

### دسته‌بندی جداول (۳۵ جدول)

1. **هویت، نشست و ممیزی (`accounts` — ۴ جدول):** `users`، `otp_codes`، `user_sessions`، `audit_logs`
2. **سالن، کارکنان، مشتریان، کاتالوگ خدمات، منابع و اعلان‌ها (`salons` — ۱۶ جدول):** `salons`، `salon_working_hours`، `salon_staff`، `salon_customers`، `customer_notes`، `service_categories`، `services`، `service_modifiers`، `staff_services`، `resources`، `service_resources`، `staff_shifts`، `staff_time_offs`، `discounts`، `reviews`، `notifications`
3. **موتور رزرو و دفتر کل مالی (`bookings` — ۶ جدول):** `appointments`، `appointment_services`، `appointment_resource_allocations`، `appointment_status_history`، `guest_access_tokens`، `transactions`
4. **جداول پایه فریم‌ورک Django (۹ جدول):** `django_content_type`، `auth_permission`، `auth_group`، `auth_group_permissions`، `users_groups`، `users_user_permissions`، `django_admin_log`، `django_migrations`، `django_session`

---

## ۲. اصول معماری و قواعد طراحی داده

### ۲.۱ شناسه‌ها، زمان و واحدهای پولی
- **کلید اصلی `UUID`:** تمام ۲۶ جدول دامنه از کلید اصلی `UUID` (نسخه ۴ در Django و `gen_random_uuid()` در PostgreSQL) استفاده می‌کنند تا شناسه‌ها قابل حدس نباشند و نشت ترتیبی اطلاعات رخ ندهد.
- **زمان و منطقه زمانی (`TIMESTAMPTZ`):** تمام تاریخ‌ها و زمان‌های رخداد به شکل `TIMESTAMPTZ` و بر پایه UTC (`USE_TZ = True`) ذخیره می‌شوند. منطقه زمانی هر سالن در `salons.timezone` (پیش‌فرض `Asia/Tehran`) نگهداری می‌شود و تبدیل‌های تقویم شمسی در لایه سرویس انجام می‌گردد.
- **مبالغ مالی (`BIGINT`):** تمام قیمت‌ها، تخفیف‌ها و بیعانه‌ها به شکل عدد صحیح `BIGINT` (`int8`) ذخیره می‌شوند تا خطای گردکردن ممیز شناور رخ ندهد. مبالغ زمان رزرو (`booked_total_amount`، `booked_price`) از مبالغ نهایی پس از انجام خدمت (`final_service_amount`، `final_price`) تفکیک شده‌اند.

### ۲.۲ ایزوله‌سازی چندسالنی (Multi-Tenancy)
- تمام جداول عملیاتی هر سالن ستون الزامی `salon_id` دارند و کوئری‌های لایه سرویس همراه با بررسی نقش و عضویت در [`accounts/permissions.py`](../../backend/accounts/permissions.py) به سالن جاری محدود می‌شوند.
- پروفایل مشتریان (`salon_customers`) در سطح هر سالن با ترکیب یکتای `(salon_id, phone_number)` ایزوله است و در عین حال می‌تواند به یک کاربر سراسری در `users` متصل شود (یا برای مشتریان حضوری/مهمان بدون حساب کاربری `user_id = NULL` داشته باشد).

### ۲.۳ تضمین رزرو اتمیک، ضدتداخل و تکرارناپذیری (Idempotency)
- **قفل اتمیک در تراکنش:** هنگام ثبت نوبت، جابه‌جایی یا لغو، عملیات داخل `transaction.atomic()` و با قفل سطر سالن (`Salon.objects.select_for_update()`) انجام می‌شود تا درخواست‌های هم‌زمان نتوانند یک بازه آزاد را به‌طور مشترک تصاحب کنند.
- **بازه مسدودشده (`block_start` / `block_end`) و آزادسازی خودکار:** در `appointment_services` و `appointment_resource_allocations` بازه واقعی اشغال شامل بافر قبل و بعد ذخیره می‌شود و ستون `is_active_slot` نشان می‌دهد اسلات هنوز فعال است یا بر اثر لغو (`cancelled`)، عدم حضور (`no_show`) یا انقضای نگهداری موقت (`hold_expires_at`) آزاد شده است.
- **اسنپ‌شات تغییرناپذیر:** قوانین لغو و جابه‌جایی در `appointments.policy_snapshot` (`JSONB`) و مشخصات خدمت و افزودنی‌های انتخابی در `appointment_services` ذخیره می‌شوند تا ویرایش خدمات یا قوانین سالن در آینده سوابق قبلی را تغییر ندهد.
- **جلوگیری از ثبت تکراری:** شاخص یکتای شرطی `uq_appointments_idempotency` روی `(salon_id, idempotency_key)` (زمانی که `idempotency_key IS NOT NULL`) و قید یکتای `(salon_id, idempotency_key)` در `transactions` از ثبت دوباره رزرو یا پرداخت جلوگیری می‌کنند.

### ۲.۴ امنیت داده‌های احراز هویت
- رمز عبور کاربران در `users.password` با الگوریتم PBKDF2 جنگو هش می‌شود.
- کدهای یک‌بارمصرف (`otp_codes.code_hash`)، توکن‌های تمدید نشست (`user_sessions.refresh_token_hash`) و توکن‌های دسترسی مهمان (`guest_access_tokens.token_hash`) هرگز به‌صورت متن خام ذخیره نمی‌شوند و با هش SHA-256 نگهداری می‌شوند.

---

## ۳. فرهنگ داده (Data Dictionary)

### ۳.۱ جداول هویت، نشست و ممیزی (`accounts`)

#### `users` (۱۵ ستون)
حساب‌های کاربری سراسری سامانه (مشتریان ثبت‌نام‌شده، آرایشگران، پذیرش، مدیران سالن و مدیر سیستم).
- **کلید اصلی:** `id` (`UUID`)
- **قیدهای یکتا:** `phone_number`، `username`، `email`

| ستون | نوع داده | Nullable | پیش‌فرض / توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه یکتای کاربر (`PK`) |
| `password` | `VARCHAR(128)` | NO | هش رمز عبور جنگو |
| `last_login` | `TIMESTAMPTZ` | YES | زمان آخرین ورود |
| `is_superuser` | `BOOLEAN` | NO | `FALSE` — دسترسی کامل پنل Django Admin |
| `username` | `VARCHAR(150)` | YES | نام کاربری اختیاری و یکتا (`UK`) |
| `phone_number` | `VARCHAR(20)` | NO | شماره موبایل استاندارد مثلاً `+989123456789` (`UK`) |
| `full_name` | `VARCHAR(150)` | NO | نام و نام خانوادگی |
| `email` | `VARCHAR(255)` | YES | ایمیل یکتا (`UK`) |
| `marketing_opt_in` | `BOOLEAN` | NO | `FALSE` — رضایت دریافت پیامک/تبلیغات |
| `is_phone_verified` | `BOOLEAN` | NO | `FALSE` — وضعیت تایید شماره موبایل |
| `is_system_admin` | `BOOLEAN` | NO | `FALSE` — مدیر کل پلتفرم |
| `is_active` | `BOOLEAN` | NO | `TRUE` — وضعیت فعال بودن حساب |
| `is_staff` | `BOOLEAN` | NO | `FALSE` — مجوز ورود به پنل ادمین جنگو |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ایجاد |
| `updated_at` | `TIMESTAMPTZ` | NO | زمان آخرین به‌روزرسانی |

#### `otp_codes` (۹ ستون)
نگهداری هش کدهای یک‌بارمصرف تایید موبایل و کنترل تعداد تلاش‌های نامعتبر.
- **کلید اصلی:** `id` (`UUID`)

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه رکورد (`PK`) |
| `phone_number` | `VARCHAR(20)` | NO | شماره موبایل گیرنده |
| `code_hash` | `TEXT` | NO | هش کد OTP |
| `purpose` | `VARCHAR(30)` | NO | هدف: `login`، `register`، `guest_verify` |
| `attempts_count` | `SMALLINT` | NO | تعداد تلاش‌های اشتباه (`0`) |
| `max_attempts` | `SMALLINT` | NO | سقف مجاز تلاش (`5`) |
| `expires_at` | `TIMESTAMPTZ` | NO | زمان انقضا |
| `consumed_at` | `TIMESTAMPTZ` | YES | زمان مصرف موفق کد |
| `created_at` | `TIMESTAMPTZ` | NO | زمان صدور |

#### `user_sessions` (۸ ستون)
نشست‌های فعال Refresh Token کاربران برای تمدید یا ابطال نشست.
- **کلید اصلی:** `id` (`UUID`) | **کلید خارجی:** `user_id` -> `users(id)` | **یکتا:** `refresh_token_hash`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه نشست (`PK`) |
| `user_id` | `UUID` | NO | کاربر مالک نشست (`FK`) |
| `refresh_token_hash` | `TEXT` | NO | هش SHA-256 توکن بازنشانی (`UK`) |
| `user_agent` | `TEXT` | YES | مشخصات مرورگر/کلاینت |
| `ip_address` | `INET` | YES | نشانی IP کلاینت |
| `expires_at` | `TIMESTAMPTZ` | NO | زمان انقضای نشست |
| `revoked_at` | `TIMESTAMPTZ` | YES | زمان لغو نشست (در خروج) |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ایجاد |

#### `audit_logs` (۱۱ ستون)
ثبت ممیزی عملیات حساس و تغییرات وضعیت با مقادیر قبل و بعد.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id` -> `salons(id)`، `actor_user_id` -> `users(id)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه لاگ (`PK`) |
| `salon_id` | `UUID` | YES | سالن مرتبط (`FK`) |
| `actor_user_id` | `UUID` | YES | کاربر انجام‌دهنده عملیات (`FK`) |
| `request_id` | `VARCHAR(100)` | NO | شناسه ردیابی درخواست HTTP |
| `action` | `VARCHAR(100)` | NO | نوع رخداد (مثلاً `login_failed_otp`، `policy_override`) |
| `entity_type` | `VARCHAR(60)` | NO | نام موجودیت هدف |
| `entity_id` | `UUID` | YES | شناسه رکورد هدف |
| `old_values` | `JSONB` | YES | وضعیت قبل از تغییر |
| `new_values` | `JSONB` | YES | وضعیت بعد از تغییر |
| `ip_address` | `INET` | YES | نشانی IP درخواست‌کننده |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ثبت رویداد |

---

### ۳.۲ جداول سالن، پرسنل، مشتریان، خدمات، منابع، تخفیف‌ها و اعلان‌ها (`salons`)

#### `salons` (۱۹ ستون)
اطلاعات پایه هر سالن، تنظیمات سیاست لغو، جابه‌جایی، بیعانه و مهلت نگهداری موقت نوبت.
- **کلید اصلی:** `id` (`UUID`) | **یکتا:** `slug`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه سالن (`PK`) |
| `name` | `VARCHAR(150)` | NO | نام سالن |
| `slug` | `VARCHAR(100)` | NO | نامک یکتای نشانی رزرو (`UK`) |
| `description` | `TEXT` | YES | توضیحات سالن |
| `phone_number` | `VARCHAR(20)` | NO | شماره تماس سالن |
| `address` | `TEXT` | YES | نشانی فیزیکی |
| `logo_url` | `TEXT` | YES | نشانی تصویر لوگو |
| `timezone` | `VARCHAR(64)` | NO | منطقه زمانی سالن (`Asia/Tehran`) |
| `reminder_hours_before` | `INTEGER` | NO | ساعات ارسال یادآور پیش از نوبت (`24`) |
| `default_cancellation_hours` | `INTEGER` | NO | حداقل مهلت لغو رایگان به ساعت (`12`) |
| `default_reschedule_hours` | `INTEGER` | NO | حداقل مهلت جابه‌جایی به ساعت (`12`) |
| `default_deposit_type` | `VARCHAR(20)` | NO | نوع بیعانه پیش‌فرض: `none`، `fixed`، `percentage` |
| `default_deposit_value` | `BIGINT` | NO | مبلغ ثابت یا درصد بیعانه پیش‌فرض (`0`) |
| `hold_timeout_minutes` | `INTEGER` | NO | مهلت پرداخت بیعانه در حالت `pending` (`15` دقیقه) |
| `policy_version` | `INTEGER` | NO | نسخه قوانین سالن (`1`) |
| `cancellation_policy_text` | `TEXT` | YES | متن قوانین لغو نمایش‌داده‌شده به مشتری |
| `is_active` | `BOOLEAN` | NO | وضعیت فعال بودن سالن (`TRUE`) |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ایجاد |
| `updated_at` | `TIMESTAMPTZ` | NO | زمان آخرین تغییر |

#### `salon_working_hours` (۶ ستون)
ساعات کاری هفتگی سالن (`0` = شنبه تا `6` = جمعه).
- **کلید اصلی:** `id` (`UUID`) | **کلید خارجی:** `salon_id` -> `salons(id)` | **یکتا:** `(salon_id, day_of_week)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه ردیف (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `day_of_week` | `SMALLINT` | NO | روز هفته (`0` تا `6`) |
| `open_time` | `TIME` | YES | ساعت باز شدن |
| `close_time` | `TIME` | YES | ساعت بسته شدن |
| `is_closed` | `BOOLEAN` | NO | `TRUE` در صورت تعطیلی آن روز |

#### `salon_staff` (۱۳ ستون)
عضویت و نقش کارکنان در یک سالن (`manager`، `stylist`، `receptionist`).
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id` -> `salons(id)`، `user_id` -> `users(id)` | **یکتا:** `(salon_id, user_id)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه کارمند سالن (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `user_id` | `UUID` | NO | کاربر متناظر (`FK`) |
| `role` | `VARCHAR(20)` | NO | نقش: `manager`، `stylist`، `receptionist` |
| `display_name` | `VARCHAR(150)` | NO | نام نمایشی در تقویم و صفحه رزرو |
| `bio` | `TEXT` | YES | معرفی آرایشگر |
| `specialties` | `JSONB` | NO | آرایه JSON تخصص‌ها (`[]`) |
| `avatar_url` | `TEXT` | YES | نشانی تصویر پروفایل |
| `permissions` | `JSONB` | NO | مجوزهای جزئی به‌ویژه برای پذیرش (`{}`) |
| `is_bookable` | `BOOLEAN` | NO | آیا برای رزرو آنلاین قابل انتخاب است؟ |
| `is_active` | `BOOLEAN` | NO | وضعیت فعالیت در سالن |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ایجاد |
| `updated_at` | `TIMESTAMPTZ` | NO | زمان به‌روزرسانی |

#### `salon_customers` (۱۲ ستون)
پرونده ایزوله‌شده هر مشتری در یک سالن خاص (ثبت‌نام‌شده یا مهمان/حضوری).
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id` -> `salons(id)`، `user_id` -> `users(id)` | **یکتا:** `(salon_id, phone_number)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه پرونده مشتری (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `user_id` | `UUID` | YES | حساب کاربری متصل در صورت وجود (`FK`) |
| `full_name` | `VARCHAR(150)` | NO | نام مشتری در سالن |
| `phone_number` | `VARCHAR(20)` | NO | شماره موبایل یکتا در سطح سالن |
| `marketing_opt_in` | `BOOLEAN` | NO | رضایت دریافت پیامک تبلیغاتی |
| `marketing_opt_in_updated_at` | `TIMESTAMPTZ` | YES | زمان آخرین تغییر رضایت تبلیغاتی |
| `preferences` | `JSONB` | NO | ترجیحات مشتری (`{}`) |
| `data_deletion_requested_at` | `TIMESTAMPTZ` | YES | زمان ثبت درخواست حذف داده |
| `is_blocked` | `BOOLEAN` | NO | مسدود بودن مشتری در این سالن |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ایجاد |
| `updated_at` | `TIMESTAMPTZ` | NO | زمان به‌روزرسانی |

#### `customer_notes` (۸ ستون)
یادداشت‌های تخصصی یا مدیریتی درباره مشتری با کنترل سطح دید.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id` -> `salons(id)`، `salon_customer_id` -> `salon_customers(id)`، `author_staff_id` -> `salon_staff(id)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه یادداشت (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `salon_customer_id` | `UUID` | NO | مشتری هدف (`FK`) |
| `author_staff_id` | `UUID` | NO | کارمند نویسنده یادداشت (`FK`) |
| `visibility` | `VARCHAR(20)` | NO | سطح دسترسی: `manager_only`، `assigned_staff` |
| `content` | `TEXT` | NO | متن یادداشت |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ثبت |
| `updated_at` | `TIMESTAMPTZ` | NO | زمان ویرایش |

#### `service_categories` (۵ ستون)
دسته‌بندی‌های کاتالوگ خدمات هر سالن.
- **کلید اصلی:** `id` (`UUID`) | **کلید خارجی:** `salon_id` -> `salons(id)` | **یکتا:** `(salon_id, name)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه دسته‌بندی (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `name` | `VARCHAR(120)` | NO | نام دسته |
| `sort_order` | `INTEGER` | NO | ترتیب نمایش (`0`) |
| `is_active` | `BOOLEAN` | NO | وضعیت فعال بودن |

#### `services` (۱۸ ستون)
تعریف خدمات سالن شامل مدت زمان، بافر قبل/بعد، قیمت ثابت یا بازه‌ای و سیاست بیعانه/لغو.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id` -> `salons(id)`، `category_id` -> `service_categories(id)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه خدمت (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `category_id` | `UUID` | YES | دسته‌بندی خدمت (`FK`) |
| `title` | `VARCHAR(200)` | NO | عنوان خدمت |
| `description` | `TEXT` | YES | توضیحات خدمت |
| `base_duration_minutes` | `INTEGER` | NO | مدت زمان پایه به دقیقه |
| `buffer_before_minutes` | `INTEGER` | NO | بافر آماده‌سازی قبل از خدمت (`0`) |
| `buffer_after_minutes` | `INTEGER` | NO | بافر تمیزکاری/استراحت بعد از خدمت (`0`) |
| `pricing_type` | `VARCHAR(20)` | NO | نوع قیمت‌گذاری: `fixed` یا `range` |
| `base_price` | `BIGINT` | NO | قیمت پایه (یا حداقل بازه قیمت) |
| `max_price` | `BIGINT` | YES | سقف قیمت در حالت `range` |
| `estimation_note` | `TEXT` | YES | توضیح حدود برآورد |
| `deposit_type` | `VARCHAR(20)` | NO | نوع بیعانه: `inherit`، `none`، `fixed`، `percentage` |
| `deposit_value` | `BIGINT` | YES | مقدار بیعانه در صورت عدم وراثت |
| `cancellation_hours_override` | `INTEGER` | YES | بازنویسی مهلت لغو برای این خدمت |
| `is_active` | `BOOLEAN` | NO | غیرفعال‌سازی منطقی بدون حذف تاریخچه |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ایجاد |
| `updated_at` | `TIMESTAMPTZ` | NO | زمان به‌روزرسانی |

#### `service_modifiers` (۹ ستون)
عوامل موثر بر زمان و قیمت خدمت (مانند طول مو، حجم مو یا تکنیک خاص).
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id` -> `salons(id)`، `service_id` -> `services(id)` | **یکتا:** `(service_id, group_name, option_name)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه افزودنی (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `service_id` | `UUID` | NO | خدمت مرتبط (`FK`) |
| `group_name` | `VARCHAR(100)` | NO | نام گروه گزینه (مثلاً `طول مو`) |
| `option_name` | `VARCHAR(100)` | NO | نام گزینه (مثلاً `بلند (تا کمر)`) |
| `extra_duration_minutes` | `INTEGER` | NO | زمان اضافی به دقیقه (`0`) |
| `extra_price_min` | `BIGINT` | NO | حداقل هزینه اضافی (`0`) |
| `extra_price_max` | `BIGINT` | YES | حداکثر هزینه اضافی |
| `is_active` | `BOOLEAN` | NO | وضعیت فعال بودن |

#### `staff_services` (۷ ستون)
نگاشت مهارت و مجوز هر آرایشگر برای انجام خدمات همراه با امکان سفارشی‌سازی زمان و قیمت.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `staff_id`، `service_id` | **یکتا:** `(staff_id, service_id)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه ردیف (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `staff_id` | `UUID` | NO | آرایشگر (`FK`) |
| `service_id` | `UUID` | NO | خدمت (`FK`) |
| `custom_duration_minutes` | `INTEGER` | YES | مدت زمان اختصاصی این آرایشگر |
| `custom_price` | `BIGINT` | YES | قیمت اختصاصی این آرایشگر |
| `is_active` | `BOOLEAN` | NO | فعال بودن ارائه خدمت توسط این آرایشگر |

#### `resources` (۶ ستون)
منابع مشترک یا انحصاری سالن با ظرفیت مشخص (اتاق رنگ، صندلی VIP، دستگاه لیزر).
- **کلید اصلی:** `id` (`UUID`) | **کلید خارجی:** `salon_id` -> `salons(id)` | **یکتا:** `(salon_id, name)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه منبع (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `name` | `VARCHAR(120)` | NO | نام منبع |
| `resource_type` | `VARCHAR(60)` | NO | نوع منبع (مثلاً `chair`، `room`، `device`) |
| `capacity` | `INTEGER` | NO | ظرفیت هم‌زمان (`1`) |
| `is_active` | `BOOLEAN` | NO | وضعیت فعال بودن |

#### `service_resources` (۵ ستون)
وابستگی هر خدمت به منابع مشترک و تعداد واحد موردنیاز آن.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `service_id`، `resource_id` | **یکتا:** `(service_id, resource_id)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه ردیف (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `service_id` | `UUID` | NO | خدمت (`FK`) |
| `resource_id` | `UUID` | NO | منبع (`FK`) |
| `required_quantity` | `INTEGER` | NO | تعداد واحد موردنیاز از منبع (`1`) |

#### `staff_shifts` (۹ ستون)
برنامه هفتگی شیفت کاری و ساعت استراحت هر آرایشگر (`0` تا `6`).
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `staff_id` | **یکتا:** `(staff_id, day_of_week)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه شیفت (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `staff_id` | `UUID` | NO | آرایشگر (`FK`) |
| `day_of_week` | `SMALLINT` | NO | روز هفته (`0` تا `6`) |
| `start_time` | `TIME` | YES | ساعت شروع کار |
| `end_time` | `TIME` | YES | ساعت پایان کار |
| `break_start_time` | `TIME` | YES | شروع استراحت میان‌روز |
| `break_end_time` | `TIME` | YES | پایان استراحت میان‌روز |
| `is_working` | `BOOLEAN` | NO | آیا آرایشگر در این روز فعال است؟ |

#### `staff_time_offs` (۹ ستون)
مرخصی آرایشگر، تعطیلی کل سالن (`staff_id = NULL`) یا مسدودسازی اضطراری بازه‌های زمانی.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `staff_id`، `created_by_user_id`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه مرخصی/بلوک (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `staff_id` | `UUID` | YES | آرایشگر هدف؛ مقدار `NULL` یعنی کل سالن (`FK`) |
| `block_type` | `VARCHAR(20)` | NO | نوع: `leave`، `holiday`، `emergency_block`، `break_override` |
| `start_at` | `TIMESTAMPTZ` | NO | زمان شروع مسدودسازی |
| `end_at` | `TIMESTAMPTZ` | NO | زمان پایان مسدودسازی |
| `reason` | `TEXT` | YES | دلیل ثبت‌شده |
| `created_by_user_id` | `UUID` | YES | کاربر ثبت‌کننده (`FK`) |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ثبت |

#### `discounts` (۱۶ ستون)
کدهای تخفیف درصدی یا ثابت سالن با امکان محدودیت تاریخ، سقف استفاده، خدمت یا مشتری خاص.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `applicable_service_id`، `applicable_customer_id` | **یکتا:** `(salon_id, code)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه کد تخفیف (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `code` | `VARCHAR(50)` | NO | کد تخفیف (`UK` در سالن) |
| `title` | `VARCHAR(150)` | NO | عنوان کمپین یا تخفیف |
| `discount_type` | `VARCHAR(20)` | NO | نوع: `fixed` یا `percentage` |
| `discount_value` | `BIGINT` | NO | مبلغ یا درصد تخفیف |
| `max_discount_amount` | `BIGINT` | YES | سقف مبلغ تخفیف در حالت درصدی |
| `min_order_amount` | `BIGINT` | NO | حداقل مبلغ سفارش مجاز (`0`) |
| `starts_at` | `TIMESTAMPTZ` | NO | تاریخ شروع اعتبار |
| `ends_at` | `TIMESTAMPTZ` | NO | تاریخ پایان اعتبار |
| `usage_limit` | `INTEGER` | YES | سقف کل دفعات استفاده |
| `used_count` | `INTEGER` | NO | تعداد دفعات استفاده‌شده (`0`) |
| `applicable_service_id` | `UUID` | YES | محدود به یک خدمت خاص (`FK`) |
| `applicable_customer_id` | `UUID` | YES | محدود به یک مشتری خاص (`FK`) |
| `is_active` | `BOOLEAN` | NO | وضعیت فعال بودن |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ایجاد |

#### `reviews` (۱۶ ستون)
امتیازدهی و نظرات مشتریان پس از تکمیل خدمت (حداکثر یک نظر برای هر ردیف خدمت نوبت).
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `appointment_id`، `appointment_service_id`، `salon_customer_id`، `staff_id`، `service_id`، `replied_by_user_id` | **یکتا:** `(appointment_service_id, salon_customer_id)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه نظر (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `appointment_id` | `UUID` | NO | نوبت (`FK`) |
| `appointment_service_id` | `UUID` | NO | ردیف خدمت داخل نوبت (`FK`) |
| `salon_customer_id` | `UUID` | NO | مشتری ثبت‌کننده نظر (`FK`) |
| `staff_id` | `UUID` | NO | آرایشگر انجام‌دهنده خدمت (`FK`) |
| `service_id` | `UUID` | NO | خدمت انجام‌شده (`FK`) |
| `rating` | `SMALLINT` | NO | امتیاز (`1` تا `5`) |
| `comment` | `TEXT` | YES | متن نظر مشتری |
| `status` | `VARCHAR(20)` | NO | وضعیت انتشار: `published`، `flagged`، `hidden` |
| `flagged_reason` | `TEXT` | YES | علت گزارش یا مخفی‌سازی |
| `manager_reply` | `TEXT` | YES | پاسخ مدیر سالن |
| `replied_by_user_id` | `UUID` | YES | کاربر پاسخ‌دهنده (`FK`) |
| `replied_at` | `TIMESTAMPTZ` | YES | زمان ثبت پاسخ |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ثبت نظر |
| `updated_at` | `TIMESTAMPTZ` | NO | زمان به‌روزرسانی |

#### `notifications` (۱۵ ستون)
صف و تاریخچه اعلان‌های عملیاتی و تبلیغاتی با تفکیک کانال ارسال و شمارشگر تلاش مجدد.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `appointment_id`، `salon_customer_id`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه اعلان (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `appointment_id` | `UUID` | YES | نوبت مرتبط (`FK`) |
| `salon_customer_id` | `UUID` | YES | مشتری گیرنده (`FK`) |
| `recipient_phone` | `VARCHAR(20)` | NO | شماره موبایل گیرنده |
| `category` | `VARCHAR(20)` | NO | دسته: `operational` یا `marketing` |
| `event_type` | `VARCHAR(60)` | NO | نوع رویداد (مثلاً `booking_confirmed`، `reminder`) |
| `channel` | `VARCHAR(20)` | NO | کانال: `sms` یا `in_app` |
| `payload` | `JSONB` | NO | داده‌ها و متن پیام (`{}`) |
| `status` | `VARCHAR(20)` | NO | وضعیت صف: `queued`، `sent`، `failed`، `cancelled` |
| `retry_count` | `SMALLINT` | NO | تعداد دفعات تلاش مجدد (`0`) |
| `scheduled_at` | `TIMESTAMPTZ` | NO | زمان زمان‌بندی ارسال |
| `sent_at` | `TIMESTAMPTZ` | YES | زمان ارسال موفق |
| `error_message` | `TEXT` | YES | پیام خطای درگاه در صورت شکست |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ایجاد رکورد |

---

### ۳.۳ جداول موتور رزرو و دفتر کل مالی (`bookings`)

#### `appointments` (۲۱ ستون)
سند اصلی هر نوبت رزروشده، وضعیت نوبت و پرداخت، مبالغ، تخفیف و اسنپ‌شات قوانین.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `salon_customer_id`، `discount_id`، `created_by_user_id` | **یکتا:** `(salon_id, tracking_code)` و شاخص یکتای شرطی `(salon_id, idempotency_key)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه نوبت (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `salon_customer_id` | `UUID` | NO | مشتری رزروکننده (`FK`) |
| `tracking_code` | `VARCHAR(20)` | NO | کد رهگیری یکتا در سالن |
| `booking_channel` | `VARCHAR(20)` | NO | کانال ثبت: `online`، `phone`، `walk_in` |
| `status` | `VARCHAR(20)` | NO | وضعیت نوبت (`pending` تا `completed`/`cancelled`/`no_show`) |
| `payment_status` | `VARCHAR(20)` | NO | وضعیت پرداخت (`unpaid` تا `paid`/`refunded`) |
| `start_at` | `TIMESTAMPTZ` | NO | زمان شروع نوبت |
| `end_at` | `TIMESTAMPTZ` | NO | زمان پایان نوبت |
| `hold_expires_at` | `TIMESTAMPTZ` | YES | زمان انقضای نگهداری موقت برای بیعانه |
| `booked_total_amount` | `BIGINT` | NO | جمع مبلغ برآوردشده زمان رزرو |
| `discount_id` | `UUID` | YES | کد تخفیف اعمال‌شده (`FK`) |
| `discount_amount` | `BIGINT` | NO | مبلغ تخفیف کسرشده (`0`) |
| `required_deposit_amount` | `BIGINT` | NO | مبلغ بیعانه الزامی (`0`) |
| `final_service_amount` | `BIGINT` | YES | مبلغ نهایی قطعی در زمان تسویه |
| `policy_snapshot` | `JSONB` | NO | اسنپ‌شات نسخه قوانین، مهلت لغو و جابه‌جایی |
| `customer_note` | `TEXT` | YES | توضیحات مشتری هنگام رزرو |
| `idempotency_key` | `VARCHAR(100)` | YES | کلید جلوگیری از ثبت تکراری رزرو |
| `created_by_user_id` | `UUID` | YES | کاربر ثبت‌کننده (کارمند یا مشتری) (`FK`) |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ثبت |
| `updated_at` | `TIMESTAMPTZ` | NO | زمان به‌روزرسانی |

#### `appointment_services` (۲۱ ستون)
ریز خدمات متوالی داخل یک نوبت؛ هر سطر اسنپ‌شات خدمت، آرایشگر مسئول و بازه مسدودشده را نگه می‌دارد.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `appointment_id`، `service_id`، `staff_id` | **یکتا:** `(appointment_id, sequence_order)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه ردیف خدمت (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `appointment_id` | `UUID` | NO | نوبت والد (`FK`) |
| `service_id` | `UUID` | NO | خدمت مرجع (`FK`) |
| `staff_id` | `UUID` | NO | آرایشگر تخصیص‌یافته (`FK`) |
| `sequence_order` | `SMALLINT` | NO | ترتیب اجرا در نوبت چندخدمتی |
| `service_title_snapshot` | `VARCHAR(200)` | NO | عنوان خدمت در لحظه رزرو |
| `selected_modifiers_snapshot` | `JSONB` | NO | اسنپ‌شات افزودنی‌های انتخاب‌شده (`[]`) |
| `planned_duration_minutes` | `INTEGER` | NO | مدت زمان برنامه‌ریزی‌شده |
| `buffer_before_minutes` | `INTEGER` | NO | بافر قبل از خدمت (`0`) |
| `buffer_after_minutes` | `INTEGER` | NO | بافر بعد از خدمت (`0`) |
| `booked_price` | `BIGINT` | NO | قیمت ثبت‌شده در زمان رزرو |
| `final_price` | `BIGINT` | YES | قیمت نهایی بعد از انجام کار |
| `start_at` | `TIMESTAMPTZ` | NO | زمان شروع خدمت |
| `end_at` | `TIMESTAMPTZ` | NO | زمان پایان خدمت |
| `block_start` | `TIMESTAMPTZ` | NO | شروع بازه قفل‌شده (شامل بافر قبل) |
| `block_end` | `TIMESTAMPTZ` | NO | پایان بازه قفل‌شده (شامل بافر بعد) |
| `is_active_slot` | `BOOLEAN` | NO | آیا این بازه هنوز قفل است؟ (`TRUE`) |
| `actual_start_at` | `TIMESTAMPTZ` | YES | زمان شروع واقعی ثبت‌شده توسط آرایشگر |
| `actual_end_at` | `TIMESTAMPTZ` | YES | زمان پایان واقعی ثبت‌شده توسط آرایشگر |
| `technical_note` | `TEXT` | YES | یادداشت فنی فرمول/مواد مصرفی آرایشگر |

#### `appointment_resource_allocations` (۸ ستون)
تخصیص واحدهای منابع مشترک (مثل صندلی یا اتاق با ظرفیت ≥ ۱) به هر ردیف خدمت نوبت.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `appointment_service_id`، `resource_id`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه تخصیص (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `appointment_service_id` | `UUID` | NO | ردیف خدمت نوبت (`FK`) |
| `resource_id` | `UUID` | NO | منبع تخصیص‌داده‌شده (`FK`) |
| `resource_unit_no` | `INTEGER` | NO | شماره واحد منبع از `1` تا `capacity` |
| `block_start` | `TIMESTAMPTZ` | NO | شروع بازه اشغال منبع |
| `block_end` | `TIMESTAMPTZ` | NO | پایان بازه اشغال منبع |
| `is_active_slot` | `BOOLEAN` | NO | وضعیت فعال بودن اشغال (`TRUE`) |

#### `appointment_status_history` (۱۲ ستون)
تاریخچه تغییر وضعیت‌ها، جابه‌جایی زمان نوبت و ثبت موارد لغو خارج از مهلت (`is_policy_override`).
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `appointment_id`، `changed_by_user_id`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه تاریخچه (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `appointment_id` | `UUID` | NO | نوبت (`FK`) |
| `event_type` | `VARCHAR(20)` | NO | نوع رویداد: `status_change`، `reschedule`، `manual_edit` |
| `from_status` | `VARCHAR(20)` | YES | وضعیت قبلی |
| `to_status` | `VARCHAR(20)` | NO | وضعیت جدید |
| `old_start_at` | `TIMESTAMPTZ` | YES | زمان شروع قبلی (در جابه‌جایی) |
| `new_start_at` | `TIMESTAMPTZ` | YES | زمان شروع جدید |
| `reason` | `TEXT` | YES | دلیل تغییر یا لغو |
| `is_policy_override` | `BOOLEAN` | NO | آیا با اختیار مدیر خارج از مهلت انجام شده است؟ |
| `changed_by_user_id` | `UUID` | YES | کاربر انجام‌دهنده (`FK`) |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ثبت |

#### `guest_access_tokens` (۷ ستون)
توکن‌های محدودمدت برای مشاهده و مدیریت نوبت توسط مشتریان مهمان.
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `appointment_id` | **یکتا:** `token_hash`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه توکن (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `appointment_id` | `UUID` | NO | نوبت مرتبط (`FK`) |
| `token_hash` | `TEXT` | NO | هش SHA-256 توکن مهمان (`UK`) |
| `expires_at` | `TIMESTAMPTZ` | NO | زمان انقضا |
| `revoked_at` | `TIMESTAMPTZ` | YES | زمان ابطال |
| `created_at` | `TIMESTAMPTZ` | NO | زمان صدور |

#### `transactions` (۱۶ ستون)
دفتر کل تمام تراکنش‌های مالی (بیعانه آنلاین، تسویه حضوری/کارت‌خوان/کارت‌به‌کارت و بازپرداخت).
- **کلید اصلی:** `id` (`UUID`) | **کلیدهای خارجی:** `salon_id`، `appointment_id`، `recorded_by_user_id` | **یکتا:** `(salon_id, idempotency_key)`

| ستون | نوع داده | Nullable | توضیح |
| :--- | :--- | :---: | :--- |
| `id` | `UUID` | NO | شناسه تراکنش (`PK`) |
| `salon_id` | `UUID` | NO | سالن (`FK`) |
| `appointment_id` | `UUID` | NO | نوبت (`FK`) |
| `transaction_type` | `VARCHAR(20)` | NO | نوع: `deposit`، `settlement`، `refund` |
| `payment_method` | `VARCHAR(20)` | NO | روش: `online_gateway`، `cash`، `pos_card`، `card_to_card` |
| `amount` | `BIGINT` | NO | مبلغ تراکنش |
| `status` | `VARCHAR(20)` | NO | وضعیت: `pending`، `succeeded`، `failed`، `needs_action` |
| `gateway_name` | `VARCHAR(50)` | YES | نام درگاه پرداخت |
| `gateway_ref_id` | `VARCHAR(150)` | YES | کد پیگیری/مرجع درگاه |
| `authority_code` | `VARCHAR(150)` | YES | کد Authority درگاه |
| `idempotency_key` | `VARCHAR(100)` | NO | کلید جلوگیری از ثبت تکراری پرداخت |
| `recorded_by_user_id` | `UUID` | YES | کارمند ثبت‌کننده پرداخت حضوری (`FK`) |
| `note` | `TEXT` | YES | یادداشت مالی |
| `paid_at` | `TIMESTAMPTZ` | YES | زمان قطعی‌شدن پرداخت |
| `created_at` | `TIMESTAMPTZ` | NO | زمان ایجاد |
| `updated_at` | `TIMESTAMPTZ` | NO | زمان به‌روزرسانی |

---

### ۳.۴ جداول پایه فریم‌ورک Django (۹ جدول)

| جدول | کلید اصلی | توضیح نقش |
| :--- | :--- | :--- |
| `django_content_type` | `id` (`INTEGER`) | فهرست مدل‌های ثبت‌شده اپ‌ها (`app_label`, `model` یکتا) |
| `auth_permission` | `id` (`INTEGER`) | مجوزهای سطح مدل Django متصل به `django_content_type` |
| `auth_group` | `id` (`INTEGER`) | گروه‌های مجوز Django Admin (`name` یکتا) |
| `auth_group_permissions` | `id` (`BIGINT`) | نگاشت چندبه‌چند بین `auth_group` و `auth_permission` |
| `users_groups` | `id` (`BIGINT`) | عضویت `users` در `auth_group` |
| `users_user_permissions` | `id` (`BIGINT`) | مجوزهای مستقیم `users` در `auth_permission` |
| `django_admin_log` | `id` (`INTEGER`) | ثبت تاریخچه تغییرات پنل مدیریت Django (`action_flag >= 0`) |
| `django_migrations` | `id` (`BIGINT`) | تاریخچه مایگریشن‌های اعمال‌شده (`app`, `name`, `applied`) |
| `django_session` | `session_key` (`VARCHAR(40)`) | ذخیره نشست‌های پنل ادمین Django |

---

## ۴. مقادیر مجاز و ماشین وضعیت نوبت

### ۴.۱ مقادیر مجاز ستون‌های کنترلی

| مدل / ستون | مقادیر مجاز |
| :--- | :--- |
| `otp_codes.purpose` | `login` · `register` · `guest_verify` |
| `salon_staff.role` | `manager` · `stylist` · `receptionist` |
| `customer_notes.visibility` | `manager_only` · `assigned_staff` |
| `services.pricing_type` | `fixed` · `range` |
| `salons.default_deposit_type` | `none` · `fixed` · `percentage` |
| `services.deposit_type` | `inherit` · `none` · `fixed` · `percentage` |
| `staff_time_offs.block_type` | `leave` · `holiday` · `emergency_block` · `break_override` |
| `discounts.discount_type` | `fixed` · `percentage` |
| `appointments.booking_channel` | `online` · `phone` · `walk_in` |
| `appointments.status` | `pending` · `confirmed` · `in_progress` · `completed` · `cancelled` · `no_show` |
| `appointments.payment_status` | `unpaid` · `pending` · `partially_paid` · `paid` · `failed` · `refund_pending` · `refunded` |
| `appointment_status_history.event_type` | `status_change` · `reschedule` · `manual_edit` |
| `transactions.transaction_type` | `deposit` · `settlement` · `refund` |
| `transactions.payment_method` | `online_gateway` · `cash` · `pos_card` · `card_to_card` |
| `transactions.status` | `pending` · `succeeded` · `failed` · `needs_action` |
| `notifications.category` | `operational` · `marketing` |
| `notifications.channel` | `sms` · `in_app` |
| `notifications.status` | `queued` · `sent` · `failed` · `cancelled` |
| `reviews.status` | `published` · `flagged` · `hidden` |

### ۴.۲ گذارهای مجاز وضعیت نوبت (`ALLOWED_STATUS_TRANSITIONS`)

مطابق ماشین وضعیت [`AppointmentStateService`](../../backend/bookings/services/lifecycle.py):

```
pending     ──▶ confirmed   (تایید یا پرداخت بیعانه)
            ──▶ cancelled   (لغو یا انقضای hold — آزادسازی اسلات)

confirmed   ──▶ in_progress (شروع خدمت توسط آرایشگر)
            ──▶ cancelled   (لغو با بررسی مهلت یا override مدیر — آزادسازی اسلات)
            ──▶ no_show     (عدم حضور مشتری — آزادسازی اسلات)

in_progress ──▶ completed   (اتمام خدمت و باز شدن امکان ثبت نظر)
```

وضعیت‌های `completed`، `cancelled` و `no_show` پایانی هستند و گذار بعدی ندارند.

---

## ۵. استراتژی ایندکس‌گذاری

علاوه بر ایندکس‌های خودکار روی کلیدهای اصلی، کلیدهای یکتا، کلیدهای خارجی و ایندکس‌های `varchar_pattern_ops` / `text_pattern_ops`، ایندکس‌های ترکیبی و شرطی زیر برای کارایی مسیرهای پرتکرار تعریف شده‌اند:

| نام ایندکس | جدول و ستون‌ها | کاربرد |
| :--- | :--- | :--- |
| `idx_otp_phone_active` | `otp_codes (phone_number, expires_at DESC)` | واکشی سریع آخرین کد تایید فعال یک شماره |
| `idx_audit_logs_salon_time` | `audit_logs (salon_id, created_at DESC)` | گزارش ممیزی مرتب‌شده بر اساس زمان در هر سالن |
| `idx_time_offs_salon_range` | `staff_time_offs (salon_id, staff_id, start_at, end_at)` | فیلتر مرخصی‌ها و تعطیلات در محاسبه ظرفیت |
| `idx_appointments_salon_time` | `appointments (salon_id, start_at, status)` | نمایش تقویم روزانه و هفتگی سالن |
| `idx_appointments_customer` | `appointments (salon_id, salon_customer_id, start_at DESC)` | تاریخچه نوبت‌های هر مشتری |
| `uq_appointments_idempotency` | `appointments (salon_id, idempotency_key) WHERE idempotency_key IS NOT NULL` | جلوگیری از رزرو تکراری بدون مسدودکردن مقدار `NULL` |
| `idx_app_services_staff_time` | `appointment_services (salon_id, staff_id, start_at, end_at)` | محاسبه تداخل زمانی و برنامه کاری آرایشگران |

---

## ۶. چرخه مایگریشن و داده‌های اولیه

1. **مرجع ایجاد و ارتقای اسکیما:** در محیط عملیاتی و توسعه با PostgreSQL، دستور `python manage.py migrate` اسکیما را از روی مایگریشن‌های اپ‌های `accounts`، `salons` و `bookings` می‌سازد.
2. **داده‌های پایه آزمایشی:** دستور `python manage.py seed_salon` (و معادل SQL آن در [`002_seed_data.sql`](../../database/seeds/002_seed_data.sql)) سالن آزمایشی «سالن زیبایی رز» (`rose-salon`)، ۲ خدمت نمونه، ۱ افزودنی، ۱ منبع مشترک، شیفت‌های شنبه تا پنج‌شنبه و ۴ حساب کاربری دمو را ایجاد می‌کند.
3. **بازتولید مستقل با SQL:** اجرای [`001_initial_schema.sql`](../../database/migrations/001_initial_schema.sql) و سپس [`002_seed_data.sql`](../../database/seeds/002_seed_data.sql) روی یک دیتابیس خالی PostgreSQL دقیقاً همان ۳۵ جدول، کلیدها، ایندکس‌ها و داده‌های اولیه را بازتولید می‌کند.
