/** کاتالوگ پایه سالن آزمایشی رز هماهنگ با داده‌های 002_seed_data.sql تا زمان آماده‌شدن APIهای کاتالوگ متین */

import type { CatalogService, CatalogStylist } from "../types/api";

export const DEFAULT_SALON_SLUG = "rose-salon";
export const DEFAULT_SALON_NAME = "سالن زیبایی رز";

export const SEED_SERVICES: CatalogService[] = [
  {
    id: "60000000-0000-0000-0000-000000000001",
    title: "کوتاهی ژورنالی",
    duration_minutes: 60,
    price_min: 5000000,
    estimation_note: "قیمت قطعی برای قد موی متوسط (نیازمند صندلی VIP)",
    modifiers: [],
  },
  {
    id: "60000000-0000-0000-0000-000000000002",
    title: "رنگ و مش",
    duration_minutes: 90,
    price_min: 12000000,
    price_max: 25000000,
    estimation_note: "قیمت نهایی بر اساس حجم و قد مو در سالن تعیین می‌شود. (بیعانه: ۲۰۰,۰۰۰ تومان)",
    modifiers: [
      {
        id: "61000000-0000-0000-0000-000000000001",
        group_name: "طول مو",
        option_name: "بلند (تا کمر)",
        extra_duration_minutes: 30,
        extra_price_min: 5000000,
      },
    ],
  },
];

export const SEED_STYLISTS: CatalogStylist[] = [
  {
    id: "30000000-0000-0000-0000-000000000002",
    display_name: "نگین محمدی",
    role: "stylist",
    specialty: "کوتاهی، رنگ و مش",
  },
  {
    id: "30000000-0000-0000-0000-000000000004",
    display_name: "الهام نوری",
    role: "stylist",
    specialty: "کوتاهی ژورنالی",
  },
];

