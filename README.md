# سامانه رزرو و مدیریت آرایشگاه زنانه (`salon-booking-platform`)

پلتفرم تمام‌صفحه راست‌به‌چپ (RTL) با پشتیبانی از تقویم شمسی برای **رزرو آنلاین نوبت، مدیریت زمان‌بندی و منابع مشترک آرایشگاه زنانه**. این سامانه موتور رزرو اتمیک، مدیریت چندسالنی، احراز هویت با رمز عبور و OTP، پرداخت بیعانه/تسویه، پنل آرایشگران و داشبورد مدیریت و پذیرش را یکپارچه ارائه می‌دهد.

---

## نقش‌ها و قابلیت‌های کلیدی

- **مشتری (ثبت‌نام‌شده و مهمان):**
  - مشاهده کاتالوگ خدمات، دسته‌بندی‌ها و عوامل تغییر قیمت/زمان (`modifiers`)
  - محاسبه هوشمند زمان‌های آزاد (تک‌خدمتی و چندخدمتی متوالی همراه با بافر و منابع مشترک) به وقت محلی و تاریخ شمسی
  - رزرو آنلاین، پیگیری نوبت با کد رهگیری، لغو/جابه‌جایی بر اساس قوانین سالن، خروجی `.ics` / Google Calendar و ثبت امتیاز و نظر پس از اتمام خدمت
- **آرایشگر (`/stylist`):**
  - مشاهده برنامه کاری روزانه، ثبت شروع/پایان واقعی خدمت، ثبت یادداشت فنی مشتری و مشاهده نظرات
- **مدیر سالن و پذیرش (`/admin`):**
  - مدیریت خدمات، پرسنل، منابع مشترک، شیفت‌ها، مرخصی‌ها، کدهای تخفیف و ساعات کاری سالن
  - ثبت سریع نوبت حضوری/تلفنی (`walk-in`)، ثبت تراکنش‌ها، بررسی گزارش‌های داشبورد و لاگ ممیزی (`audit_logs`)

---

## پشته فناوری در یک نگاه

| لایه | فناوری‌های اصلی |
| :--- | :--- |
| **Frontend** | React 19 · TypeScript · TanStack Start / Router · TanStack React Query · Tailwind CSS v4 · Radix UI · Vite · Vitest |
| **Backend** | Python 3.12+ · Django 5.2 · Django REST Framework · PyJWT · bcrypt · jdatetime · pytest |
| **Database** | PostgreSQL 15+ (`psycopg[binary]`) با پشتیبانی خودکار از SQLite در توسعه محلی |

---

## مستندات تحویلی پروژه

| عنوان سند | مسیر فایل | توضیح |
| :--- | :--- | :--- |
| **راهنمای نصب و اجرای پروژه** | [`docs/run-guide.md`](docs/run-guide.md) | پیش‌نیازها، متغیرهای محیطی، راه‌اندازی کامل، دستورات نگهداری و عیب‌یابی |
| **مستندات مدل داده و پایگاه داده** | [`docs/database/data-model.md`](docs/database/data-model.md) | فرهنگ داده کامل ۳۵ جدول، قواعد طراحی، ماشین وضعیت و استراتژی ایندکس‌گذاری |
| **نمودار ERD کامل (با ستون‌ها)** | [`docs/database/erd.png`](docs/database/erd.png) · [`erd.mmd`](docs/database/erd.mmd) | نمودار موجودیت–رابطه تمام جداول، ستون‌ها و ۶۹ رابطه کلید خارجی |
| **نمودار ERD خلاصه (نمای کلی)** | [`docs/database/erd2.png`](docs/database/erd2.png) · [`erd2.mmd`](docs/database/erd2.mmd) | نمای کلی ارتباط بین جداول بدون جزئیات ستون‌ها |
| **اسکریپت‌های SQL دیتابیس** | [`001_initial_schema.sql`](database/migrations/001_initial_schema.sql) · [`002_seed_data.sql`](database/seeds/002_seed_data.sql) | اسکریپت ساختار PostgreSQL و داده‌های پایه همگام با Django |
| **قراردادهای RESTful API** | [`docs/api-contracts.md`](docs/api-contracts.md) | ساختار پاسخ یکپارچه و فهرست اندپوینت‌های احراز هویت، رزرو و مدیریت |
| **مستند فناوری‌ها و ابزارها** | [`docs/architecture/tech-stack.md`](docs/architecture/tech-stack.md) · [PDF](docs/architecture/tech-stack.pdf) | معرفی کتابخانه‌ها، نسخه‌ها و نقش هر ابزار در بک‌اند، فرانت‌اند و تست |
| **نمودارهای معماری C4** | [`docs/architecture/c4/`](docs/architecture/c4/) | نمودارهای Context، Container و Component (بک‌اند و فرانت‌اند) در قالب PlantUML و PNG |
| **گزارش وضعیت پیاده‌سازی (SRS)** | [`docs/srs-status-report.md`](docs/srs-status-report.md) | مقایسه قابلیت‌های تکمیل‌شده، شبیه‌سازی‌شده و باقی‌مانده بر اساس سند SRS |

---

## ساختار مخزن

```text
salon-booking-platform/
├── backend/       # بک‌اند Django 5 / DRF، مدل‌ها، سرویس‌های رزرو و تست‌های pytest
├── frontend/      # اپلیکیشن وب React + TypeScript + TanStack + Vitest
├── database/      # اسکریپت‌های SQL (ساختار جداول و داده‌های اولیه)
└── docs/          # مستندات معماری C4، مدل داده، ERD، API و راهنمای اجرا
```

---

## راه‌اندازی سریع (Quick Start)

> برای جزئیات کامل تنظیمات، جدول تمام متغیرهای محیطی و رفع خطاهای رایج، فایل [`docs/run-guide.md`](docs/run-guide.md) را ببینید.

### ۱. راه‌اندازی بک‌اند (Django + PostgreSQL)

ابتدا یک دیتابیس خالی در PostgreSQL بسازید (مثلاً `salon-booking-db`)، سپس فایل `backend/.env` را ایجاد کنید:

```env
DJANGO_DEBUG=true
DJANGO_SECRET_KEY=replace-with-a-random-secret-key
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@127.0.0.1:5432/salon-booking-db
CORS_ALLOWED_ORIGINS=http://127.0.0.1:8080,http://localhost:8080,http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:3000,http://localhost:3000
```

*(در صورت حذف `DATABASE_URL`، بک‌اند به‌طور خودکار از `backend/db.sqlite3` استفاده می‌کند.)*

سپس در پوشه `backend/`:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\pip.exe install -r requirements.txt
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py seed_salon
.\.venv\Scripts\python.exe manage.py runserver
```

بررسی سلامت سرور و اتصال دیتابیس: `http://127.0.0.1:8000/health`

### ۲. راه‌اندازی فرانت‌اند (React / Vite)

برای اتصال فرانت‌اند در محیط توسعه به بک‌اند واقعی، فایل `frontend/.env.development` را بسازید:

```env
VITE_API_BASE_URL=http://127.0.0.1:8000
VITE_SALON_SLUG=rose-salon
```

سپس در پوشه `frontend/`:

```powershell
cd frontend
npm install        # در PowerShell ویندوز در صورت نیاز: npm.cmd install
npm run dev        # در PowerShell ویندوز در صورت نیاز: npm.cmd run dev
```

رابط کاربری روی نشانی `http://localhost:8080` در دسترس خواهد بود.

---

## حساب‌های کاربری آزمایشی (`seed_salon`)

| نقش | نام کاربری | شماره موبایل | رمز عبور |
| :--- | :--- | :--- | :--- |
| **مدیر سالن (`manager`)** | `admin` | `+989120000001` | `admin` |
| **آرایشگر ۱ (`stylist`)** | `stylist` | `+989120000002` | `stylist1234` |
| **آرایشگر ۲ (`stylist`)** | `stylist2` | `+989120000005` | `stylist1234` |
| **مشتری تستی** | `testuser` | `+989123456789` | `TestUser1234` |

---

## اجرای تست‌ها

```powershell
# تست‌های بک‌اند (۱۴ تست با pytest-django)
cd backend
.\.venv\Scripts\pytest.exe

# تست‌های فرانت‌اند (۳۱ تست با Vitest)
cd frontend
npm.cmd test
```
