# مستند فناوری‌ها و ابزارهای استفاده‌شده در پروژه

این سند فهرست کامل فناوری‌ها، فریم‌ورک‌ها، کتابخانه‌ها و ابزارهای به‌کاررفته در **پلتفرم رزرو و مدیریت سالن زیبایی (`salon-booking-platform`)** را به‌همراه نسخه و نقش دقیق هر یک در پروژه شرح می‌دهد.

---

## ۱. نمای کلی معماری

پروژه از معماری **کلاینت–سرور (Client–Server)** با جداسازی کامل لایه‌های **Frontend** و **Backend** پیروی می‌کند:

* **فرانت‌اند:** اپلیکیشن وب مبتنی بر **React + TypeScript** و **TanStack Start / Router** که با **Vite** بیلد می‌شود و می‌تواند در حالت متصل به API واقعی (`VITE_API_BASE_URL`) یا حالت داده‌های آزمایشی درون‌حافظه (`mock-db`) اجرا شود.
* **بک‌اند:** سرویس **RESTful API** مبتنی بر **Django** و **Django REST Framework (DRF)** با ساختار ماژولار (`accounts`، `salons`، `bookings`، `common`، `config`).
* **دیتابیس:** پشتیبانی دوگانه از **SQLite** در محیط توسعه محلی (`db.sqlite3`) و **PostgreSQL** در محیط عملیاتی (از طریق `DATABASE_URL` و درایور `psycopg`).

---

## ۲. فناوری‌های سمت سرور (Backend)

فهرست وابستگی‌های اصلی در فایل [`backend/requirements.txt`](../backend/requirements.txt) تعریف شده است:

| فناوری / کتابخانه | نسخه در پروژه | نقش و کاربرد در پروژه |
| :--- | :--- | :--- |
| **Python** | محیط مجازی `.venv` | زبان برنامه‌نویسی هسته بک‌اند |
| **Django** | `>=5.1,<6.0` | فریم‌ورک اصلی بک‌اند، ORM، مدیریت مدل‌ها و مایگریشن‌ها (`migrations`)، دستورات مدیریتی (`seed_salon`، `send_due_reminders`) و اجرای سرور |
| **Django REST Framework (DRF)** | `>=3.15` | پیاده‌سازی اندپوینت‌های RESTful API (`APIView`)، سریالایزرها (`Serializer`)، رندر JSON، مدیریت خطای یکپارچه و محدودیت نرخ درخواست (`ScopedRateThrottle`) |
| **django-cors-headers** | `>=4.6` | مدیریت سیاست‌های CORS و اجازه دسترسی از مبداهای مجاز فرانت‌اند (`CORS_ALLOWED_ORIGINS`) |
| **PyJWT** | `>=2.9` | صدور، اعتبارسنجی و امضای توکن‌های **JWT** (Access Token و Refresh Token با الگوریتم `HS256`) در `common/validators.py` و `accounts/authentication.py` |
| **bcrypt** | `>=4.2` | هش‌کردن امن رمز عبور و کدهای OTP (`hash_password_bcrypt` و `verify_password_bcrypt`) در کنار مکانیزم احراز هویت رمز عبور جنگو |
| **jdatetime** | `>=5.0` | تبدیل تاریخ میلادی به **تقویم جلالی (شمسی)** و برعکس، محاسبه روزهای هفته سالن و نمایش تاریخ شمسی در گزارش‌ها و دسترس‌پذیری (`common/jalali.py`) |
| **python-dotenv** | `>=1.0` | بارگذاری متغیرهای محیطی از فایل `.env` در [`backend/config/settings.py`](../backend/config/settings.py) |
| **psycopg[binary]** | `>=3.2` | درایور اتصال به پایگاه‌داده **PostgreSQL** هنگام تنظیم `DATABASE_URL` |

### ویژگی‌های فنی کلیدی پیاده‌سازی‌شده در بک‌اند
* **تقویم و خروجی استاندارد `.ics` و Google Calendar:** ماژول [`backend/bookings/services/calendar.py`](../backend/bookings/services/calendar.py) با ماژول‌های استاندارد پایتون لینک افزودن به تقویم گوگل و فایل استاندارد iCalendar (`.ics`) تولید می‌کند.
* **الگوهای امنیتی و کنترل هم‌زمانی:** استفاده از تراکنش‌های اتمیک جنگو (`transaction.atomic`)، کلیدهای یکتاسازی (`idempotency_key`) برای رزرو و تراکنش مالی، توکن دسترسی مهمان هش‌شده با SHA-256 و مقایسه مقاوم در برابر حمله زمانی (`hmac.compare_digest`).

---

## ۳. پایگاه داده و مدل‌سازی داده (Database)

* **PostgreSQL / SQLite:**
  * در محیط توسعه محلی به‌صورت پیش‌فرض از **SQLite** (`db.sqlite3`) استفاده می‌شود و در صورت تنظیم `DATABASE_URL` از **PostgreSQL** استفاده خواهد شد.
* **اسکریپت‌های SQL و مایگریشن‌ها:**
  * اسکیمای اولیه SQL در [`database/migrations/001_initial_schema.sql`](../database/migrations/001_initial_schema.sql) و داده‌های پایه SQL در [`database/seeds/002_seed_data.sql`](../database/seeds/002_seed_data.sql).
  * مایگریشن‌های Django ORM در پوشه‌های `migrations/` اپ‌های `accounts`، `salons` و `bookings`.

---

## ۴. فناوری‌های سمت کاربر (Frontend)

فهرست دقیق وابستگی‌ها در فایل [`frontend/package.json`](../frontend/package.json) و تنظیمات تایپ‌اسکریپت در [`frontend/tsconfig.json`](../frontend/tsconfig.json) قرار دارد:

### الف) هسته، مسیریابی و مدیریت وضعیت
| فناوری / کتابخانه | نسخه در پروژه | نقش و کاربرد در پروژه |
| :--- | :--- | :--- |
| **React & React DOM** | `^19.2.0` | کتابخانه اصلی ساخت رابط کاربری (UI) مبتنی بر کامپوننت |
| **TypeScript** | `^5.8.3` | تایپ‌بندی ایستا و سخت‌گیرانه (`strict: true`، `exactOptionalPropertyTypes`، `noUncheckedIndexedAccess`) |
| **TanStack Router & TanStack Start** | `1.170.42` / `1.168.61` | مسیریابی فایل‌محور تایپ‌سیف (`src/routes/` و `routeTree.gen.ts`)، پشتیبانی SSR و تفکیک مسیرهای مشتری، آرایشگر (`/stylist`) و مدیر (`/admin`) |
| **TanStack React Query** | `^5.101.1` | کش‌کردن داده‌های سرور، همگام‌سازی خودکار، مدیریت `useQuery` / `useSuspenseQuery` / `useMutation` و باطل‌سازی کوئری‌ها (`invalidateQueries`) |
| **Nitro** | `3.0.260603-beta` | موتور سرور SSR و تولید خروجی بیلد سمت سرور (`.output/server/`) همراه با `@lovable.dev/vite-tanstack-config` (`2.28.0`) |
| **Vite** | `8.1.7` | ابزار توسعه سریع (Dev Server با HMR) و باندلر بیلد تولیدی به همراه `vite-tsconfig-paths` (`^6.0.2`) |

### ب) طراحی رابط کاربری، استایلینگ و کامپوننت‌ها
| فناوری / کتابخانه | نسخه در پروژه | نقش و کاربرد در پروژه |
| :--- | :--- | :--- |
| **Tailwind CSS** | `^4.3.5` | استایل‌دهی Utility-First به همراه `@tailwindcss/vite` (`^4.3.5`) و انیمیشن‌های `tw-animate-css` (`^1.3.4`) و `tailwind-merge` (`^3.5.0`) |
| **Radix UI Primitives (الگوی shadcn/ui)** | نسخه `1.x` / `2.x` | کامپوننت‌های دسترس‌پذیر پایه شامل `Dialog`، `Sheet`، `Select`، `Tabs`، `Switch`، `Checkbox`، `DropdownMenu`، `Tooltip`، `Accordion`، `Popover` و `Slider` |
| **class-variance-authority (CVA) & clsx** | `^0.7.1` / `^2.1.1` | مدیریت واریانت‌های دکمه‌ها و ترکیب کلاس‌های CSS |
| **Lucide React** | `^0.575.0` | مجموعه آیکون‌های برداری UI |
| **Sonner** | `^2.0.7` | نمایش اعلان‌ها و پیام‌های لحظه‌ای (`toast`) در کل برنامه |
| **Vaul & react-resizable-panels** | `^1.1.2` / `^4.6.5` | کامپوننت‌های Drawer و پنل‌های قابل تغییر اندازه |
| **Embla Carousel** | `^8.6.0` | اسلایدر نمایش خدمات و کارت‌ها در صفحه اصلی مشتری |
| **input-otp** | `^1.4.2` | کامپوننت ورود کد یک‌بارمصرف (OTP) |

### پ) فرم‌ها، اعتبارسنجی، تاریخ، نمودارها و انیمیشن
| فناوری / کتابخانه | نسخه در پروژه | نقش و کاربرد در پروژه |
| :--- | :--- | :--- |
| **React Hook Form & @hookform/resolvers** | `^7.71.2` / `^5.2.2` | مدیریت وضعیت فرم‌ها |
| **Zod** | `^4.6.7` | تعریف اسکیما و اعتبارسنجی داده‌ها در سمت کلاینت |
| **date-fns & react-day-picker** | `^4.1.0` / `^9.14.0` | کار با تاریخ‌ها و انتخابگر روز، در کنار `Intl.DateTimeFormat("fa-IR-u-ca-persian")` در `lib/format.ts` برای نمایش تاریخ شمسی و اعداد فارسی |
| **Recharts** | `^2.15.4` | رسم نمودارهای تحلیلی و مالی در داشبورد مدیر (درآمد روزانه، آمار نوبت‌ها و خدمات) |
| **GSAP & Lenis** | `^3.15.1` / `^1.3.29` | انیمیشن‌های رابط کاربری (`reactbits.tsx`)، رفتار کشویی Drawer و اسکرول نرم (`use-lenis.ts`) |
| **cmdk** | `^1.1.1` | رابط جستجو و فرمان سریع (Command Palette) |

---

## ۵. ابزارهای تست، کیفیت کد و بررسی ایستا

### سمت سرور (Backend)
* **pytest (`>=8.3`) و pytest-django (`>=4.9`):** اجرای تست‌های یکپارچه و واحد API در پوشه `backend/tests/` (تنظیمات در [`backend/pytest.ini`](../backend/pytest.ini)).
* **Django System Check (`manage.py check`):** بررسی یکپارچگی مدل‌ها، تنظیمات و مسیریابی جنگو.

### سمت کاربر (Frontend)
* **Vitest (`^4.1.12`) و jsdom (`^20.0.3`):** اجرای تست‌های واحد مسیریابی، قوانین رزرو، ژست Drawer، احراز هویت و درگاه پرداخت شبیه‌سازی‌شده (`frontend/src/test/`).
* **Testing Library (`@testing-library/react ^16.0.0`, `@testing-library/jest-dom ^6.6.0`):** ابزارهای تست کامپوننت‌های React.
* **TypeScript Compiler (`tsc --noEmit`):** بررسی کامل تایپ‌ها با قوانین سخت‌گیرانه.
* **ESLint (`^9.32.0`) & Prettier (`^3.7.3`):** بررسی کیفیت کد و قالب‌بندی یکنواخت با پلاگین‌های `typescript-eslint` (`^8.73.0`)، `eslint-plugin-react-hooks`، `eslint-plugin-react-refresh` و `eslint-config-prettier`.

---

## ۶. ابزارهای مستندسازی معماری و کنترل نسخه

* **PlantUML (`.puml` / `.png`):** ترسیم نمودارهای معماری **C4** در سطوح Context، Container و Component (بک‌اند و فرانت‌اند) در پوشه [`docs/architecture/`](./architecture/).
* **Mermaid (`.mmd` / `.png`):** ترسیم نمودار موجودیت–رابطه پایگاه داده (ERD) در [`docs/erd.mmd`](./erd.mmd).
* **Markdown (`.md`):** مستندسازی قراردادهای API در [`docs/api-contracts.md`](./api-contracts.md) و فهرست فناوری‌ها در همین فایل.
* **Git:** مدیریت نسخه کد منبع (`.gitignore` و `.gitattributes`).

