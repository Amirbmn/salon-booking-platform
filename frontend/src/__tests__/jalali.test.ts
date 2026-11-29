import { describe, expect, it } from "vitest";
import {
  formatJalaliIso,
  formatRialToToman,
  gregorianToJalali,
  isJalaliLeapYear,
  jalaliDayOfWeek,
  jalaliMonthLength,
  jalaliToGregorian,
  toPersianDigits,
} from "../utils/jalali";

describe("ابزارهای تقویم شمسی و قالب‌بندی فارسی (R-12)", () => {
  it("تبدیل دقیق تاریخ میلادی به شمسی و برعکس برای 2026-12-01", () => {
    expect(gregorianToJalali(2026, 12, 1)).toEqual([1405, 9, 10]);
    expect(jalaliToGregorian(1405, 9, 10)).toEqual([2026, 12, 1]);
    expect(formatJalaliIso(1405, 9, 10)).toBe("1405-09-10");
  });

  it("نگاشت روز هفته با قرارداد ۰=شنبه تا ۶=جمعه", () => {
    // 1405-09-10 سه‌شنبه است -> 3
    expect(jalaliDayOfWeek(1405, 9, 10)).toBe(3);
    // 1405-09-13 جمعه است -> 6
    expect(jalaliDayOfWeek(1405, 9, 13)).toBe(6);
  });

  it("تشخیص سال کبیسه و تعداد روزهای اسفند", () => {
    expect(isJalaliLeapYear(1403)).toBe(true);
    expect(jalaliMonthLength(1403, 12)).toBe(30);
    expect(isJalaliLeapYear(1405)).toBe(false);
    expect(jalaliMonthLength(1405, 12)).toBe(29);
  });

  it("تبدیل ارقام فارسی و قالب‌بندی تومان", () => {
    expect(toPersianDigits("1405-09-10")).toBe("۱۴۰۵-۰۹-۱۰");
    expect(formatRialToToman(5000000)).toBe("۵۰۰,۰۰۰ تومان");
  });
});

