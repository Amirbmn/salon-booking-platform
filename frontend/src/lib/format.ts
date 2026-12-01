const faDigits = "۰۱۲۳۴۵۶۷۸۹";

export const toFa = (v: string | number) =>
  String(v).replace(/\d/g, (d) => faDigits[Number(d)] ?? d);

export const toEn = (v: string) =>
  v
    .replace(/[۰-۹]/g, (d) => String(faDigits.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

export const price = (n: number) => `${new Intl.NumberFormat("fa-IR").format(n)} تومان`;

export const priceRange = (
  base: number,
  max?: number,
  pricingType: "fixed" | "range" = "fixed",
) => {
  if (pricingType === "range" && max !== undefined && max > base) {
    return `از ${new Intl.NumberFormat("fa-IR").format(base)} تا ${new Intl.NumberFormat("fa-IR").format(max)} تومان`;
  }
  return price(base);
};

export const num = (n: number) => new Intl.NumberFormat("fa-IR").format(n);
export const percent = (r: number) => `${toFa(Math.round(r * 100))}٪`;

export const duration = (min: number) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${toFa(m)} دقیقه`;
  return m ? `${toFa(h)} ساعت و ${toFa(m)} دقیقه` : `${toFa(h)} ساعت`;
};

const dFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  weekday: "long",
  day: "numeric",
  month: "long",
});
const dShort = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  day: "numeric",
  month: "short",
});
const dFull = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  year: "numeric",
  month: "long",
  day: "numeric",
});
const dIsoParts = new Intl.DateTimeFormat("en-CA-u-ca-persian", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const wd = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "short" });
const dayNum = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric" });

export const dateLong = (iso: string | Date) =>
  dFmt.format(typeof iso === "string" ? new Date(iso) : iso);
export const dateShort = (iso: string | Date) =>
  dShort.format(typeof iso === "string" ? new Date(iso) : iso);
export const dateFull = (iso: string | Date) =>
  dFull.format(typeof iso === "string" ? new Date(iso) : iso);
export const weekdayShort = (d: Date) => wd.format(d);
export const dayOfMonth = (d: Date) => dayNum.format(d);

/** Converts Date/ISO to Jalali YYYY-MM-DD (Latin digits) compatible with backend `jalali_date`. */
export const jalaliDateIso = (iso: string | Date): string => {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const parts = dIsoParts.formatToParts(d);
  const year = parts.find((p) => p.type === "year")?.value ?? "1405";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year.padStart(4, "0")}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
};

export const time = (iso: string) => {
  const d = new Date(iso);
  return toFa(
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`,
  );
};

export const WEEKDAYS = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنج‌شنبه", "جمعه"];

/** JS getDay() (0 = Sunday) → Salon DB weekday index (0 = شنبه ... 6 = جمعه) */
export const faWeekday = (d: Date) => (d.getDay() + 1) % 7;

export const initials = (name: string) =>
  name
    .split(" ")
    .map((p) => p[0] ?? "")
    .slice(0, 2)
    .join("‌");
