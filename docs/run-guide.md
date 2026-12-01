# راهنمای نصب، پیکربندی و اجرای پروژه

**پروژه:** سامانه رزرو و مدیریت آرایشگاه زنانه  
**معماری اجرایی:** بک‌اند Django 5 / DRF + پایگاه داده PostgreSQL 15+ (یا SQLite در حالت توسعه) + فرانت‌اند React / Vite / TanStack Start  

---

## ۱. پیش‌نیازهای سیستم

| ابزار | نسخه پیشنهادی / تست‌شده | کاربرد |
| :--- | :--- | :--- |
| **Python** | `3.12+` (تست‌شده روی `3.12.10`) | اجرای سرور و دستورات مدیریتی Django |
| **PostgreSQL** | `15+` (تست‌شده روی `18.7`) | پایگاه داده عملیاتی (اختیاری در توسعه؛ در نبود `DATABASE_URL` از SQLite استفاده می‌شود) |
| **Node.js و npm** | Node `20+` / npm `10+` (تست‌شده روی `v24.18.0` / `11.16.0`) | اجرای سرور توسعه و بیلد فرانت‌اند |

---

## ۲. ساختار پوشه‌های اجرایی پروژه

```text
salon-booking-platform/
├── backend/          # سرویس REST API جنگو، مدل‌ها، مایگریشن‌ها و تست‌های pytest
├── frontend/         # اپلیکیشن وب React + TypeScript + Vite + Vitest
├── database/         # اسکریپت‌های SQL همگام با پایگاه داده (001_initial_schema.sql، 002_seed_data.sql)
└── docs/             # مستندات معماری C4، قراردادهای API، مدل داده/ERD و راهنمای اجرا
```

---

## ۳. راه‌اندازی پایگاه داده PostgreSQL

اگر می‌خواهید از PostgreSQL استفاده کنید (حالت استاندارد عملیاتی):

1. مطمئن شوید سرویس PostgreSQL در حال اجرا است (در ویندوز سرویس `postgresql-x64-*` در حالت `Running` باشد).
2. یک دیتابیس خالی بسازید (به‌طور نمونه `salon-booking-db`):
   ```sql
   CREATE DATABASE "salon-booking-db";
   ```
   > **نکته:** اگر نیازی به استفاده از Django migrations ندارید و صرفاً می‌خواهید ساختار و داده‌های پایه را مستقیم در Postgres بسازید، می‌توانید به‌ترتیب فایل‌های [`database/migrations/001_initial_schema.sql`](../database/migrations/001_initial_schema.sql) و [`database/seeds/002_seed_data.sql`](../database/seeds/002_seed_data.sql) را اجرا کنید؛ اما در اجرای عادی پروژه با Django، روش استاندارد اجرای `python manage.py migrate` روی دیتابیس خالی است.

---

## ۴. راه‌اندازی و اجرای بک‌اند (Django REST API)

### ۴.۱ ساخت محیط مجازی و نصب وابستگی‌ها

**در Windows (PowerShell):**
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\pip.exe install -r requirements.txt
```

**در Linux / macOS:**
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
```

### ۴.۲ تنظیم متغیرهای محیطی (`backend/.env`)

فایل `backend/.env` توسط [`backend/config/settings.py`](../backend/config/settings.py) به‌صورت خودکار بارگذاری می‌شود. یک فایل به نام `.env` در پوشه `backend/` بسازید:

```env
DJANGO_DEBUG=true
DJANGO_SECRET_KEY=replace-with-a-random-secret-key
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@127.0.0.1:5432/salon-booking-db
CORS_ALLOWED_ORIGINS=http://127.0.0.1:8080,http://localhost:8080,http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:3000,http://localhost:3000
```

> **نکات مهم درباره `backend/.env`:**
> - **SQLite بدون نیاز به Postgres:** اگر `DATABASE_URL` را تنظیم نکنید (یا خالی بگذارید)، بک‌اند به‌طور خودکار از فایل `backend/db.sqlite3` استفاده می‌کند.
> - **کاراکترهای خاص در رمز Postgres:** تابع `_build_databases()` در `settings.py` نشانی `DATABASE_URL` را با `urlparse` پارس می‌کند؛ از قرار دادن کاراکترهای رزروشده URL (مثل `@`، `:`، `/`، `#`، `%`) در رمز عبور داخل `DATABASE_URL` خودداری کنید.
> - **پورت `8080` در CORS:** سرور توسعه فرانت‌اند به‌طور پیش‌فرض روی پورت `8080` اجرا می‌شود؛ بنابراین حضور `http://localhost:8080` و `http://127.0.0.1:8080` در `CORS_ALLOWED_ORIGINS` برای ارتباط فرانت‌اند با بک‌اند ضروری است.

#### جدول کامل متغیرهای محیطی بک‌اند (`backend/config/settings.py`)

| متغیر | مقدار پیش‌فرض | توضیح |
| :--- | :--- | :--- |
| `DATABASE_URL` | *(خالی -> SQLite)* | رشته اتصال PostgreSQL با فرمت `postgresql://USER:PASS@HOST:PORT/DB` |
| `DJANGO_DEBUG` | `true` | حالت اشکال‌زدایی جنگو |
| `DJANGO_SECRET_KEY` | *(در `DEBUG=true` خودکار)* | کلید امضای جنگو (در محیط عملیاتی الزامی است) |
| `DJANGO_ALLOWED_HOSTS` | `127.0.0.1,localhost` | دامنه‌ها/آدرس‌های مجاز جداشده با ویرگول |
| `DEFAULT_TIMEZONE` | `Asia/Tehran` | منطقه زمانی پیش‌فرض سامانه |
| `CORS_ALLOW_ALL_ORIGINS` | `false` | آزادسازی کامل CORS (در توسعه فقط در صورت نیاز) |
| `CORS_ALLOWED_ORIGINS` | پورت‌های `5173` و `3000` | مبداهای مجاز فرانت‌اند |
| `JWT_SECRET_KEY` | مقدار `SECRET_KEY` | کلید امضای توکن‌های JWT |
| `JWT_ACCESS_EXPIRE_MINUTES` | `15` | مدت اعتبار Access Token (دقیقه) |
| `JWT_REFRESH_EXPIRE_DAYS` | `14` | مدت اعتبار Refresh Token (روز) |
| `OTP_EXPIRE_MINUTES` | `5` | مدت اعتبار کد OTP (دقیقه) |
| `EXPOSE_DEV_OTP` | `true` | برگرداندن کد OTP در پاسخ API برای تست بدون پنل پیامک |
| `THROTTLE_OTP_REQUEST` | `15/min` | محدودیت نرخ درخواست OTP |
| `THROTTLE_OTP_VERIFY` | `30/min` | محدودیت نرخ تایید OTP |
| `THROTTLE_AUTH_LOGIN` | `30/min` | محدودیت نرخ ورود با رمز عبور |

### ۴.۳ اعمال مایگریشن‌ها، ایجاد داده‌های پایه و اجرای سرور

در پوشه `backend/` (با محیط مجازی `.venv`):

```powershell
# ۱. بررسی تنظیمات و سلامت پروژه
.\.venv\Scripts\python.exe manage.py check

# ۲. ساخت جداول در پایگاه داده
.\.venv\Scripts\python.exe manage.py migrate

# ۳. ایجاد داده‌های پایه سالن آزمایشی «رز» و کاربران دمو
.\.venv\Scripts\python.exe manage.py seed_salon

# ۴. (اختیاری) ساخت سوپریوزر برای ورود به پنل /admin/
.\.venv\Scripts\python.exe manage.py createsuperuser

# ۵. اجرای سرور توسعه بک‌اند روی پورت 8000
.\.venv\Scripts\python.exe manage.py runserver
```

> در Linux/macOS به‌جای `.\.venv\Scripts\python.exe` از `python` داخل محیط مجازی فعال‌شده استفاده کنید.

### ۴.۴ بررسی سلامت اتصال بک‌اند

پس از اجرای `runserver`، نشانی زیر را در مرورگر یا `curl` باز کنید:
- `http://127.0.0.1:8000/health`

خروجی موفق با PostgreSQL:
```json
{
  "success": true,
  "message": "عملیات با موفقیت انجام شد.",
  "data": {
    "status": "سالم",
    "storage_mode": "postgresql"
  },
  "error": null,
  "request_id": "req-..."
}
```
اگر `DATABASE_URL` تنظیم نشده باشد، مقدار `"storage_mode"` برابر `"sqlite"` خواهد بود.

---

## ۵. راه‌اندازی و اجرای فرانت‌اند (React / Vite)

### ۵.۱ نصب وابستگی‌ها

```powershell
cd frontend
npm install
```
*(در PowerShell ویندوز در صورت محدودیت اجرای فایل‌های `.ps1` از `npm.cmd install` استفاده کنید.)*

### ۵.۲ تنظیم متغیرهای محیطی (`frontend/.env.development`)

بر اساس [`frontend/src/lib/api/client.ts`](../frontend/src/lib/api/client.ts):
- اگر `VITE_API_BASE_URL` تنظیم **نشود**، فرانت‌اند از پایگاه داده آزمایشی درون‌حافظه‌ای (`mock-db`) استفاده می‌کند.
- برای اتصال فرانت‌اند در حالت توسعه به بک‌اند واقعی (بدون تداخل با تست‌های واحد `vitest`)، فایل `frontend/.env.development` را بسازید:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000
VITE_SALON_SLUG=rose-salon
```

| متغیر | مقدار پیش‌فرض | توضیح |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | *(خالی -> Mock DB)* | نشانی پایه بک‌اند Django (مثلاً `http://127.0.0.1:8000`) |
| `VITE_SALON_SLUG` | `rose-salon` | نامک سالن پیش‌فرض در مسیرهای API |

### ۵.۳ اجرای سرور توسعه و بیلد

```powershell
cd frontend

# اجرای سرور توسعه (پورت پیش‌فرض 8080)
npm run dev       # یا در PowerShell ویندوز: npm.cmd run dev

# بررسی Lint و ساخت نسخه نهایی
npm run lint
npm run build
```

پس از اجرای هم‌زمان بک‌اند (`127.0.0.1:8000`) و فرانت‌اند، برنامه در مرورگر روی آدرس زیر در دسترس است:
- `http://localhost:8080`

---

## ۶. حساب‌های کاربری آزمایشی (`seed_salon`)

پس از اجرای `python manage.py seed_salon` (یا [`002_seed_data.sql`](../database/seeds/002_seed_data.sql))، حساب‌های زیر روی سالن «سالن زیبایی رز» (`rose-salon`) آماده استفاده هستند:

| نقش | نام کامل | نام کاربری | شماره موبایل | رمز عبور |
| :--- | :--- | :--- | :--- | :--- |
| **مدیر سالن (`manager`)** | سارا رضایی | `admin` | `+989120000001` | `admin` |
| **آرایشگر ۱ (`stylist`)** | نگین محمدی | `stylist` | `+989120000002` | `stylist1234` |
| **آرایشگر ۲ (`stylist`)** | الهام نوری | `stylist2` | `+989120000005` | `stylist1234` |
| **مشتری تستی** | کیارش تستی | `testuser` | `+989123456789` | `TestUser1234` |

> در محیط توسعه (`EXPOSE_DEV_OTP=true`)، برای ورود با OTP کافی است درخواست ارسال کد بدهید؛ کد ۶رقمی آزمایشی بدون نیاز به سرور پیامک در پاسخ API و رابط کاربری نمایش داده می‌شود.

---

## ۷. اجرای تست‌ها و دستورات نگهداری

### ۷.۱ اجرای تست‌های خودکار

**تست‌های بک‌اند (`pytest`):**
```powershell
cd backend
.\.venv\Scripts\pytest.exe
```
> **نکته:** اگر `DATABASE_URL` به PostgreSQL متصل باشد، `pytest-django` به‌طور خودکار یک دیتابیس موقت (`test_<db_name>`) می‌سازد و پس از اتمام ۱۴ تست آن را حذف می‌کند؛ بنابراین کاربر Postgres باید مجوز `CREATEDB` داشته باشد.

**تست‌های فرانت‌اند (`vitest`):**
```powershell
cd frontend
npm run test      # یا npm.cmd test
```

### ۷.۲ دستورات دوره‌ای بک‌اند

- **پردازش و صف‌بندی اعلان‌های یادآور نوبت‌های نزدیک** ([`send_due_reminders.py`](../backend/salons/management/commands/send_due_reminders.py)):
  ```powershell
  cd backend
  .\.venv\Scripts\python.exe manage.py send_due_reminders
  ```

---

## ۸. عیب‌یابی رایج (Troubleshooting)

- **خطای `password authentication failed for user "postgres"`:** نام کاربری، رمز عبور یا نام دیتابیس در `backend/.env` را بررسی کنید و از اجرای سرویس PostgreSQL مطمئن شوید.
- **خطای اتصال به `::1` روی ویندوز یا تاخیر در اتصال:** در `DATABASE_URL` به‌جای `localhost` از `127.0.0.1` استفاده کنید تا اتصال مستقیم روی IPv4 برقرار شود.
- **خطای CORS در مرورگر هنگام فراخوانی API:** مطمئن شوید آدرس فرانت‌اند (معمولاً `http://localhost:8080` یا `http://127.0.0.1:8080`) در `CORS_ALLOWED_ORIGINS` داخل `backend/.env` وجود دارد و سرور جنگو را ری‌استارت کرده‌اید.
- **خطای ExecutionPolicy در PowerShell ویندوز هنگام اجرای `npm`:** از `npm.cmd` (مثل `npm.cmd run dev` و `npm.cmd test`) استفاده کنید.
- **استفاده ناخواسته فرانت‌اند از Mock DB:** مطمئن شوید فایل `frontend/.env.development` دارای `VITE_API_BASE_URL=http://127.0.0.1:8000` است و سرور Vite پس از ایجاد فایل `.env.development` مجدداً راه‌اندازی شده است.
