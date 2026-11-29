# قراردادهای RESTful API (فاز دوم — نسخه ۱.۰)

تمام پاسخ‌ها با ساختار یکسان زیر برگردانده می‌شوند و پیام‌های خطا و وضعیت به **زبان فارسی** هستند:

```json
{
  "success": true,
  "message": "عملیات با موفقیت انجام شد.",
  "data": {},
  "error": null,
  "request_id": "req-..."
}
```

در صورت خطا:
```json
{
  "success": false,
  "message": "بازه زمانی انتخاب‌شده دیگر آزاد نیست.",
  "data": { "alternatives": [] },
  "error": {
    "code": "SLOT_CONFLICT",
    "details": {}
  },
  "request_id": "req-..."
}
```

## ۱. احراز هویت و نشست (`AuthController` — کیارش)
- `POST /api/v1/auth/otp/request`: ارسال کد تایید یک‌بارمصرف (`purpose`: `login` | `register` | `guest_verify`).
- `POST /api/v1/auth/otp/verify`: تایید کد OTP و دریافت توکن دسترسی/بازنشانی (یا ثبت‌نام خودکار مشتری).
- `POST /api/v1/auth/register`: ثبت‌نام مشتری با شماره موبایل، نام کامل و رمز عبور.
- `POST /api/v1/auth/login`: ورود با شماره موبایل و رمز عبور.
- `POST /api/v1/auth/refresh`: تمدید نشست با `refresh_token`.
- `POST /api/v1/auth/logout`: لغو نشست فعلی.
- `GET /api/v1/auth/me`: دریافت پروفایل کاربر جاری و نقش‌های او در سالن‌ها.

## ۲. محاسبه ظرفیت و زمان‌های آزاد (`AvailabilityController` — کیارش)
- `GET /api/v1/salons/{slug}/availability`:
  - ورودی Query: `jalali_date` (مثال: `1405-09-10`) یا `date` (میلادی)، `service_ids` (لیست UUID)، `modifier_ids` (اختیاری)، `staff_id` (اختیاری؛ در صورت عدم ارسال حالت «اولین آرایشگر آزاد» محاسبه می‌شود).
  - خروجی: بازه‌های آزاد به وقت محلی سالن و شمسی، مدت کل، حدود قیمت (`base_price` تا `max_price`) و یادداشت برآورد (`estimation_note`).

## ۳. موتور رزرو اتمیک (`BookingController` — کیارش)
- `POST /api/v1/salons/{slug}/appointments`: ثبت نوبت آنلاین (مشتری لاگین‌شده یا مهمان) با پشتیبانی از `idempotency_key` و چند خدمت متوالی.
- `POST /api/v1/salons/{slug}/appointments/walk-in`: ثبت سریع نوبت حضوری یا تلفنی توسط مدیر/پذیرش (`FR-030`).
- `GET /api/v1/salons/{slug}/appointments/my`: فهرست نوبت‌های مشتری جاری (`FR-034`).
- `GET /api/v1/salons/{slug}/appointments/track/{tracking_code}`: پیگیری نوبت مهمان با کد رهگیری و توکن مهمان (`FR-002`).

## ۴. چرخه عمر، لغو و جابه‌جایی (`AppointmentLifecycleController` — کیارش + سرویس مشترک برای متین)
- `POST /api/v1/salons/{slug}/appointments/{appointment_id}/cancel`: لغو نوبت توسط مشتری (با بررسی مهلت `policy_snapshot`) یا مدیر/پذیرش (با امکان `is_policy_override` و دلیل اجباری).
- `POST /api/v1/salons/{slug}/appointments/{appointment_id}/reschedule`: جابه‌جایی اتمیک به زمان جدید (در صورت شکست بازه جدید، نوبت قبلی دست‌نخورده حفظ می‌شود).
- `PATCH /api/v1/salons/{slug}/appointments/{appointment_id}/status`: تغییر وضعیت (`confirmed`, `in_progress`, `completed`, `no_show`) از طریق ماشین وضعیت مشترک (`AppointmentStateService`).

## ۵. قراردادهای ماژول‌های متین (برای یکپارچه‌سازی)
- مدیریت خدمات، دسته‌بندی‌ها، عوامل تغییر (`modifiers`) و منابع مشترک (`FR-008..018`).
- مدیریت شیفت‌ها، مرخصی‌ها و بلوک اضطراری (`FR-016..025`).
- پنل آرایشگر: ثبت حضور، شروع/پایان واقعی و یادداشت فنی (`FR-066..071`) با استفاده از `AppointmentStateService`.
- نظرات و امتیازدهی (`FR-079..082`) و گزارش‌های پایه مدیریتی (`FR-083..087`).

