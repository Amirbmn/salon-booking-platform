// In-memory mock database strictly aligned with SRS v1.0 & PostgreSQL schema v1.0.
// Built lazily (never at module scope) and only used when VITE_API_BASE_URL is unset.
import type {
  Appointment,
  AppointmentStatus,
  AuditLog,
  Customer,
  Discount,
  OperationalNotification,
  PaymentSummaryStatus,
  Resource,
  Review,
  SalonProfile,
  Service,
  ServiceCategory,
  ServiceModifier,
  Stylist,
  Transaction,
  WorkingHours,
} from "../types";

export const initialCategories = (): ServiceCategory[] => [
  { id: "hair", name: "مو", sortOrder: 1, active: true },
  { id: "brow", name: "ابرو و مژه", sortOrder: 2, active: true },
  { id: "skin", name: "پوست و زیبایی", sortOrder: 3, active: true },
  { id: "nail", name: "ناخن", sortOrder: 4, active: true },
  { id: "makeup", name: "میکاپ", sortOrder: 5, active: true },
];

export const initialResources = (): Resource[] => [
  { id: "res1", name: "صندلی VIP کوتاهی", resourceType: "chair", capacity: 1, active: true },
  { id: "res2", name: "اتاق تخصصی رنگ و بالیاژ", resourceType: "room", capacity: 2, active: true },
  { id: "res3", name: "اتاق مراقبت پوست", resourceType: "room", capacity: 1, active: true },
  {
    id: "res4",
    name: "میز مانیکور و طراحی ناخن",
    resourceType: "chair",
    capacity: 2,
    active: true,
  },
];

export const initialSalon = (): SalonProfile => ({
  id: "10000000-0000-0000-0000-000000000001",
  name: "آتلیه زیبایی ماهرو",
  slug: "rose-salon",
  description:
    "سالن تخصصی زیبایی زنانه با رزرو آنلاین، تقویم شمسی و خدمات حرفه‌ای مو، پوست و ناخن.",
  phoneNumber: "02188000001",
  address: "تهران، بلوار ناهید شرقی، پلاک ۱۸",
  timezone: "Asia/Tehran",
  reminderHoursBefore: 24,
  defaultCancellationHours: 12,
  defaultRescheduleHours: 12,
  defaultDepositType: "none",
  defaultDepositValue: 0,
  holdTimeoutMinutes: 15,
  policyVersion: 1,
  cancellationPolicyText:
    "لغو یا جابه‌جایی نوبت تا ۱۲ ساعت پیش از زمان شروع بدون جریمه امکان‌پذیر است.",
  workingHours: [
    { weekday: 0, openTime: "09:00", closeTime: "20:00", isClosed: false },
    { weekday: 1, openTime: "09:00", closeTime: "20:00", isClosed: false },
    { weekday: 2, openTime: "09:00", closeTime: "20:00", isClosed: false },
    { weekday: 3, openTime: "09:00", closeTime: "20:00", isClosed: false },
    { weekday: 4, openTime: "09:00", closeTime: "20:00", isClosed: false },
    { weekday: 5, openTime: "09:00", closeTime: "20:00", isClosed: false },
    { weekday: 6, openTime: "09:00", closeTime: "20:00", isClosed: true },
  ],
  isActive: true,
});

const mod = (
  id: string,
  serviceId: string,
  groupName: string,
  optionName: string,
  extraDurationMin: number,
  extraPriceMin: number,
  extraPriceMax?: number,
): ServiceModifier => ({
  id,
  serviceId,
  groupName,
  optionName,
  extraDurationMin,
  extraPriceMin,
  ...(extraPriceMax !== undefined ? { extraPriceMax } : {}),
  active: true,
});

const svc = (
  id: string,
  categoryId: string,
  name: string,
  durationMin: number,
  price: number,
  description: string,
  opts: Partial<
    Omit<Service, "id" | "categoryId" | "name" | "durationMin" | "price" | "description">
  > = {},
): Service => ({
  id,
  categoryId,
  name,
  durationMin,
  bufferBeforeMin: opts.bufferBeforeMin ?? 0,
  bufferAfterMin: opts.bufferAfterMin ?? 10,
  pricingType: opts.pricingType ?? "fixed",
  price,
  ...(opts.maxPrice !== undefined ? { maxPrice: opts.maxPrice } : {}),
  ...(opts.estimationNote !== undefined ? { estimationNote: opts.estimationNote } : {}),
  depositType: opts.depositType ?? "inherit",
  ...(opts.depositValue !== undefined ? { depositValue: opts.depositValue } : {}),
  ...(opts.cancellationHoursOverride !== undefined
    ? { cancellationHoursOverride: opts.cancellationHoursOverride }
    : {}),
  description,
  active: opts.active ?? true,
  modifiers: opts.modifiers ?? [],
  resourceIds: opts.resourceIds ?? [],
});

const seedServices = (): Service[] => [
  svc("s1", "hair", "کوتاهی مو", 45, 450_000, "مشاوره فرم صورت، شست‌وشو و کوتاهی ژورنالی", {
    bufferAfterMin: 15,
    resourceIds: ["res1"],
    modifiers: [
      mod("m1", "s1", "حجم و بلندی مو", "مو کوتاه تا متوسط", 0, 0),
      mod("m2", "s1", "حجم و بلندی مو", "مو بلند و پرحجم", 15, 150_000),
    ],
  }),
  svc("s2", "hair", "رنگ ریشه", 90, 1_200_000, "پوشش کامل ریشه با رنگ بدون آمونیاک", {
    bufferAfterMin: 15,
    resourceIds: ["res2"],
  }),
  svc("s3", "hair", "بالیاژ", 240, 5_500_000, "روشن‌سازی دست‌آزاد با تونر و پلکس‌تراپی", {
    pricingType: "range",
    maxPrice: 8_500_000,
    estimationNote: "بازه قیمت نهایی بر اساس قد، حجم مو و میزان مواد مصرفی در سالن تثبیت می‌شود.",
    depositType: "percentage",
    depositValue: 20,
    bufferAfterMin: 20,
    resourceIds: ["res2"],
    modifiers: [
      mod("m3", "s3", "طول مو", "تا شانه", 0, 0, 0),
      mod("m4", "s3", "طول مو", "متوسط (تا بند لباس)", 30, 1_200_000, 1_800_000),
      mod("m5", "s3", "طول مو", "بلند (تا کمر)", 60, 2_500_000, 3_500_000),
    ],
  }),
  svc("s4", "hair", "براشینگ", 40, 380_000, "حالت‌دهی صاف، موج‌دار یا کرلی ماندگار", {
    modifiers: [
      mod("m6", "s4", "طول مو", "تا شانه", 0, 0),
      mod("m7", "s4", "طول مو", "بلند", 15, 120_000),
    ],
  }),
  svc(
    "s5",
    "hair",
    "کراتین و احیا",
    180,
    4_200_000,
    "صاف‌کردن و احیای عمیق با کراتین بدون فرمالدئید",
    {
      pricingType: "range",
      maxPrice: 6_800_000,
      estimationNote: "هزینه دقیق پس از بررسی ضخامت و آسیب مو در سالن مشخص می‌شود.",
      depositType: "fixed",
      depositValue: 1_000_000,
      bufferAfterMin: 15,
      resourceIds: ["res2"],
    },
  ),
  svc("s6", "brow", "اصلاح و فرم ابرو", 30, 250_000, "طراحی قرینه و متناسب با فرم چهره", {
    bufferAfterMin: 5,
  }),
  svc(
    "s7",
    "brow",
    "لیفت و لمینت ابرو",
    60,
    950_000,
    "حالت‌دهی و تقویت تارهای ابرو با مواد ارگانیک",
    {
      bufferAfterMin: 10,
    },
  ),
  svc("s8", "brow", "لیفت مژه", 60, 900_000, "فر و مشکی‌کردن طبیعی مژه‌ها با کراتین", {
    bufferAfterMin: 10,
  }),
  svc("s9", "skin", "پاکسازی و فیشیال پوست", 75, 1_100_000, "پاکسازی عمیق، آبرسانی و نوردرمانی", {
    bufferBeforeMin: 5,
    bufferAfterMin: 15,
    resourceIds: ["res3"],
    modifiers: [
      mod("m8", "s9", "پروتکل مراقبت", "کلاسیک آبرسان", 0, 0),
      mod("m9", "s9", "پروتکل مراقبت", "هیدرافیشیال و ماسک تخصصی", 20, 450_000),
    ],
  }),
  svc(
    "s10",
    "skin",
    "تزریق فیلر گونه",
    45,
    7_500_000,
    "کانتورینگ و حجم‌دهی طبیعی با مشاوره تخصصی",
    {
      pricingType: "range",
      maxPrice: 9_800_000,
      estimationNote: "بسته به برند ژل و حجم مورد نیاز (۱ تا ۲ سی‌سی) تعیین می‌شود.",
      depositType: "fixed",
      depositValue: 1_500_000,
      resourceIds: ["res3"],
    },
  ),
  svc("s11", "skin", "بوتاکس تخصصی", 30, 5_200_000, "رفع خطوط پیشانی و دور چشم با برند معتبر", {
    resourceIds: ["res3"],
  }),
  svc("s12", "nail", "مانیکور روسی و ژلیش", 45, 420_000, "مانیکور دقیق با لاک ژل براق", {
    resourceIds: ["res4"],
  }),
  svc("s13", "nail", "پدیکور اسپا", 60, 520_000, "مراقبت کف پا، اسکراب و لاک ژل", {
    resourceIds: ["res4"],
  }),
  svc("s14", "nail", "کاشت ناخن", 120, 1_400_000, "کاشت پودر یا پلی‌ژل همراه با طراحی مینیمال", {
    depositType: "fixed",
    depositValue: 300_000,
    resourceIds: ["res4"],
  }),
  svc(
    "s15",
    "makeup",
    "میکاپ مجلسی و عروس",
    90,
    2_800_000,
    "گریم ضدآب و متعادل‌سازی چهره با شینیون پایه",
    {
      pricingType: "range",
      maxPrice: 5_500_000,
      estimationNote: "تعرفه برای میکاپ مجلسی تا VIP متغیر است.",
      depositType: "percentage",
      depositValue: 25,
      bufferAfterMin: 15,
    },
  ),
];

const hours = (start = "10:00", end = "19:00", offDays: number[] = [6]): WorkingHours[] =>
  Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    start,
    end,
    breakStart: "13:30",
    breakEnd: "14:15",
    off: offDays.includes(weekday),
  }));

const seedStylists = (): Stylist[] => [
  {
    id: "st1",
    name: "نیلوفر احمدی",
    staffRole: "stylist",
    isBookable: true,
    title: "استایلیست ارشد مو",
    bio: "۱۲ سال تجربه در رنگ، لایت و بالیاژ؛ آموزش‌دیده در میلان.",
    specialties: ["hair"],
    serviceIds: ["s1", "s2", "s3", "s4", "s5"],
    permissions: {},
    rating: 4.9,
    reviewCount: 214,
    active: true,
    workingHours: hours("09:30", "19:00", [6]),
    leaves: [],
  },
  {
    id: "st2",
    name: "سارا کریمی",
    staffRole: "stylist",
    isBookable: true,
    title: "متخصص ابرو و مژه",
    bio: "طراحی ابرو بر اساس آناتومی صورت و لیفت ارگانیک.",
    specialties: ["brow", "makeup"],
    serviceIds: ["s6", "s7", "s8", "s15"],
    permissions: {},
    rating: 4.8,
    reviewCount: 167,
    active: true,
    workingHours: hours("09:00", "17:30", [5, 6]),
    leaves: [],
  },
  {
    id: "st3",
    name: "دکتر مهسا رضایی",
    staffRole: "stylist",
    isBookable: true,
    title: "پزشک و متخصص پوست",
    bio: "فیشیال تخصصی، مراقبت پوست و خدمات زیبایی با رویکرد طبیعی.",
    specialties: ["skin"],
    serviceIds: ["s9", "s10", "s11"],
    permissions: {},
    rating: 4.95,
    reviewCount: 98,
    active: true,
    workingHours: hours("11:00", "19:30", [4, 6]),
    leaves: [],
  },
  {
    id: "st4",
    name: "الهام موسوی",
    staffRole: "stylist",
    isBookable: true,
    title: "هنرمند ناخن",
    bio: "مانیکور روسی، کاشت ژل و طراحی مینیمال.",
    specialties: ["nail"],
    serviceIds: ["s12", "s13", "s14"],
    permissions: {},
    rating: 4.7,
    reviewCount: 132,
    active: true,
    workingHours: hours("10:00", "19:00", [6]),
    leaves: [],
  },
  {
    id: "st5",
    name: "ترانه صادقی",
    staffRole: "stylist",
    isBookable: true,
    title: "استایلیست مو و میکاپ",
    bio: "میکاپ عروس، گریم سینمایی و کوتاهی ژورنالی.",
    specialties: ["hair", "makeup"],
    serviceIds: ["s1", "s4", "s15"],
    permissions: {},
    rating: 4.85,
    reviewCount: 121,
    active: true,
    workingHours: hours("10:00", "19:30", [0, 6]),
    leaves: [],
  },
  {
    id: "st6",
    name: "مونا شاکری",
    staffRole: "receptionist",
    isBookable: false,
    title: "پذیرش و هماهنگی سالن",
    bio: "ثبت نوبت‌های تلفنی و حضوری و راهنمایی مراجعین.",
    specialties: [],
    serviceIds: [],
    permissions: {
      can_book: true,
      can_cancel: true,
      can_collect_payment: false,
      can_view_reports: false,
    },
    rating: 5,
    reviewCount: 0,
    active: true,
    workingHours: hours("09:00", "18:00", [6]),
    leaves: [],
  },
];

const names = [
  "مریم حسینی",
  "زهرا نوری",
  "فاطمه جعفری",
  "آیدا شریفی",
  "رها کاظمی",
  "شیما فرهادی",
  "پریسا عطایی",
  "نگار باقری",
  "سحر یزدانی",
  "لیلا رحیمی",
];

const seedCustomers = (now: Date): Customer[] =>
  names.map((name, i) => {
    const id = `c${i + 1}`;
    const noteText =
      i % 3 === 0
        ? "به رنگ‌های حاوی آمونیاک حساسیت دارد."
        : i % 3 === 1
          ? "ترجیح می‌دهد محیط آرام باشد. قهوه بدون شکر."
          : "";
    return {
      id,
      name,
      role: "customer",
      phone: `0912${String(1234567 + i * 7919).slice(0, 7)}`,
      visits: 3 + ((i * 7) % 15),
      totalSpent: 4_000_000 + i * 1_750_000,
      marketingOptIn: i % 3 !== 2,
      isBlocked: false,
      ...(noteText ? { notes: noteText } : {}),
      customerNotes: noteText
        ? [
            {
              id: `cn${i + 1}`,
              customerId: id,
              authorName: "سارا رضایی (مدیر)",
              visibility: i % 2 === 0 ? "assigned_staff" : "manager_only",
              content: noteText,
              createdAt: new Date(now.getTime() - (15 + i * 3) * 86400000).toISOString(),
            },
          ]
        : [],
      joinedAt: new Date(now.getTime() - (60 + i * 40) * 86400000).toISOString(),
    };
  });

export interface MockDb {
  salon: SalonProfile;
  categories: ServiceCategory[];
  resources: Resource[];
  services: Service[];
  stylists: Stylist[];
  customers: Customer[];
  appointments: Appointment[];
  reviews: Review[];
  discounts: Discount[];
  notifications: OperationalNotification[];
  auditLogs: AuditLog[];
}

let db: MockDb | null = null;

export function getDb(): MockDb {
  if (db) return db;
  const now = new Date();
  const salon = initialSalon();
  const categories = initialCategories();
  const resources = initialResources();
  const services = seedServices();
  const stylists = seedStylists();
  const customers = seedCustomers(now);
  const appointments: Appointment[] = [];
  let n = 0;

  for (let day = -14; day <= 10; day++) {
    for (const st of stylists) {
      if (!st.isBookable) continue;
      const base = new Date(now);
      base.setDate(now.getDate() + day);
      const wh = st.workingHours.find((w) => w.weekday === (base.getDay() + 1) % 7);
      if (!wh || wh.off) continue;
      const startH = Number(wh.start.slice(0, 2));
      const pool = services.filter((s) => st.serviceIds.includes(s.id));
      if (!pool.length) continue;

      const count = 2 + ((day + 25 + Number(st.id.slice(2))) % 3);
      let cursor = startH * 60 + (n % 2) * 30;
      for (let k = 0; k < count; k++) {
        n++;
        const firstPick = pool[n % pool.length]!;
        const secondPick = pool[(n + 1) % pool.length]!;
        const picks =
          n % 3 === 0 && secondPick.id !== firstPick.id ? [firstPick, secondPick] : [firstPick];
        const dur = picks.reduce((a, s) => a + s.durationMin, 0);
        const s = new Date(base);
        s.setHours(0, cursor, 0, 0);
        const e = new Date(s.getTime() + dur * 60000);
        cursor += dur + 45 + (n % 2) * 15;
        if (cursor > Number(wh.end.slice(0, 2)) * 60) break;

        const c = customers[n % customers.length]!;
        const past = e < now;
        const total = picks.reduce((a, x) => a + x.price, 0);

        const status: AppointmentStatus = past
          ? n % 11 === 0
            ? "cancelled"
            : n % 17 === 0
              ? "no_show"
              : "completed"
          : s < now
            ? "in_progress"
            : n % 5 === 0
              ? "pending"
              : "confirmed";

        const isCompleted = status === "completed";
        const isCancelled = status === "cancelled";
        const paymentStatus: PaymentSummaryStatus = isCompleted
          ? "paid"
          : isCancelled
            ? "unpaid"
            : status === "pending"
              ? "pending"
              : "unpaid";

        const finalAmount = isCompleted ? total : undefined;
        const paidAmount = isCompleted ? total : 0;
        const appId = `a${n}`;
        const transactions: Transaction[] = isCompleted
          ? [
              {
                id: `tr${n}`,
                appointmentId: appId,
                transactionType: "settlement",
                paymentMethod: n % 2 === 0 ? "pos_card" : "cash",
                amount: total,
                status: "succeeded",
                note: "تسویه کامل در سالن",
                paidAt: e.toISOString(),
                createdAt: e.toISOString(),
              },
            ]
          : [];

        appointments.push({
          id: appId,
          trackingCode: `RS-${(48210 + n * 37).toString()}`,
          customerId: c.id,
          customerName: c.name,
          customerPhone: c.phone,
          stylistId: st.id,
          stylistName: st.name,
          start: s.toISOString(),
          end: e.toISOString(),
          services: picks.map((p) => ({
            id: `as-${n}-${p.id}`,
            serviceId: p.id,
            staffId: st.id,
            staffName: st.name,
            name: p.name,
            durationMin: p.durationMin,
            bufferBeforeMin: p.bufferBeforeMin,
            bufferAfterMin: p.bufferAfterMin,
            price: p.price,
            ...(isCompleted
              ? {
                  finalPrice: p.price,
                  actualStartAt: s.toISOString(),
                  actualEndAt: e.toISOString(),
                }
              : {}),
          })),
          totalPrice: total,
          ...(finalAmount !== undefined ? { finalServiceAmount: finalAmount } : {}),
          discountAmount: 0,
          requiredDepositAmount: 0,
          paidAmount,
          paymentStatus,
          status,
          source: n % 4 === 0 ? "phone" : n % 7 === 0 ? "walk_in" : "online",
          policySnapshot: {
            policyVersion: salon.policyVersion,
            cancellationHours: salon.defaultCancellationHours,
            rescheduleHours: salon.defaultRescheduleHours,
            policyText: salon.cancellationPolicyText,
          },
          ...(n % 4 === 1 ? { note: "لطفاً ۱۰ دقیقه پیش از زمان نوبت اطلاع دهید." } : {}),
          ...(past ? { actualDurationMin: Math.max(15, dur + ((n % 5) - 2) * 5) } : {}),
          reviewed: isCompleted && n % 2 === 0,
          statusHistory: [
            {
              id: `sh-${n}-1`,
              eventType: "status_change",
              toStatus: status,
              newStartAt: s.toISOString(),
              reason: isCancelled ? "لغو توسط مشتری در مهلت مجاز" : "ثبت نوبت",
              isPolicyOverride: false,
              changedByName: n % 4 === 0 || n % 7 === 0 ? "پذیرش سالن" : c.name,
              createdAt: new Date(s.getTime() - 3 * 86400000).toISOString(),
            },
          ],
          transactions,
          createdAt: new Date(s.getTime() - 5 * 86400000).toISOString(),
        });
      }
    }
  }

  const comments = [
    "کار بی‌نقص و فضای خیلی آرام. حتماً دوباره مراجعه می‌کنم.",
    "دقیقاً مطابق مشاوره اولیه و بسیار منظم انجام شد.",
    "خیلی حرفه‌ای، تمیز و با حوصله بودند.",
    "نتیجه نهایی فوق‌العاده طبیعی و ماندگار شد.",
    "بهترین تجربه‌ام در سالن‌های زیبایی تهران.",
  ];

  const reviews: Review[] = appointments
    .filter((a) => a.reviewed)
    .slice(-24)
    .map((a, i) => ({
      id: `r${i + 1}`,
      appointmentId: a.id,
      ...(a.services[0]?.id ? { appointmentServiceId: a.services[0].id } : {}),
      customerId: a.customerId,
      customerName: a.customerName,
      stylistId: a.stylistId,
      stylistName: a.stylistName,
      ...(a.services[0]?.serviceId ? { serviceId: a.services[0].serviceId } : {}),
      ...(a.services[0]?.name ? { serviceName: a.services[0].name } : {}),
      rating: i % 6 === 0 ? 4 : 5,
      comment: comments[i % comments.length]!,
      status: i === 2 ? "flagged" : "published",
      ...(i === 2 ? { flaggedReason: "نیاز به بررسی عبارت غیرمرتبط" } : {}),
      ...(i === 0
        ? {
            managerReply: "سپاس از همراهی شما در ماهرو، همیشه میزبان لبخند شما هستیم.",
            repliedAt: a.end,
          }
        : {}),
      createdAt: a.end,
    }));

  const iso = (d: number) => new Date(now.getTime() + d * 86400000).toISOString();
  const discounts: Discount[] = [
    {
      id: "d1",
      code: "YALDA20",
      title: "جشنواره فصلی ماهرو",
      type: "percent",
      value: 20,
      maxDiscountAmount: 1_200_000,
      minOrderAmount: 400_000,
      validFrom: iso(-5),
      validTo: iso(25),
      usageLimit: 200,
      usedCount: 64,
      active: true,
    },
    {
      id: "d2",
      code: "WELCOME",
      title: "تخفیف اولین مراجعه",
      type: "fixed",
      value: 300_000,
      minOrderAmount: 500_000,
      validFrom: iso(-90),
      validTo: iso(180),
      usageLimit: 1000,
      usedCount: 412,
      active: true,
    },
    {
      id: "d3",
      code: "NAIL10",
      title: "تخفیف ویژه خدمات ناخن",
      type: "percent",
      value: 10,
      minOrderAmount: 300_000,
      validFrom: iso(-60),
      validTo: iso(-2),
      usageLimit: 100,
      usedCount: 100,
      applicableServiceId: "s14",
      active: false,
    },
  ];

  const notifications: OperationalNotification[] = [
    {
      id: "notif-1",
      recipientPhone: "09121234567",
      category: "operational",
      eventType: "booking_confirmed",
      channel: "sms",
      title: "تأیید ثبت نوبت",
      body: "مریم حسینی عزیز، نوبت شما با کد رهگیری RS-48580 با موفقیت ثبت شد.",
      status: "sent",
      read: false,
      createdAt: iso(-1),
    },
    {
      id: "notif-2",
      recipientPhone: "09121242486",
      category: "operational",
      eventType: "reminder",
      channel: "sms",
      title: "یادآوری نوبت فردا",
      body: "یادآوری نوبت ۲۴ ساعت پیش از شروع در آتلیه زیبایی ماهرو.",
      status: "sent",
      read: true,
      createdAt: iso(0),
    },
    {
      id: "notif-3",
      recipientPhone: "09121250405",
      category: "operational",
      eventType: "rescheduled",
      channel: "sms",
      title: "تغییر زمان نوبت",
      body: "زمان نوبت شما مطابق هماهنگی با سالن به‌روزرسانی شد.",
      status: "queued",
      read: true,
      createdAt: iso(0),
    },
  ];

  const auditLogs: AuditLog[] = [
    {
      id: "aud-1",
      actorName: "سارا رضایی (مدیر سالن)",
      action: "permission_changed",
      entityType: "salon_staff",
      entityId: "st6",
      summary: "تنظیم مجوزهای پذیرش (ثبت و لغو نوبت فعال، ثبت پرداخت غیرفعال)",
      createdAt: iso(-3),
    },
    {
      id: "aud-2",
      actorName: "سارا رضایی (مدیر سالن)",
      action: "policy_override_cancel",
      entityType: "appointments",
      entityId: "a11",
      summary: "لغو خارج از مهلت به دلیل درخواست تلفنی اضطراری مشتری",
      createdAt: iso(-1),
    },
  ];

  db = {
    salon,
    categories,
    resources,
    services,
    stylists,
    customers,
    appointments,
    reviews,
    discounts,
    notifications,
    auditLogs,
  };
  return db;
}
