// Service layer strictly aligned with SRS v1.0 & FastAPI backend contracts.
// Uses REST endpoints under VITE_API_BASE_URL when configured, otherwise in-memory mock DB.
import type {
  Appointment,
  AppointmentService,
  AppointmentSource,
  AppointmentStatus,
  AuditLog,
  Availability,
  Customer,
  CustomerNote,
  DashboardStats,
  Discount,
  Leave,
  NoteVisibility,
  OperationalNotification,
  OtpRequestResult,
  PaymentMethod,
  PaymentSummaryStatus,
  Resource,
  Review,
  ReviewStatus,
  Role,
  SalonProfile,
  SalonWorkingHour,
  Service,
  ServiceCategory,
  ServiceModifier,
  Session,
  Stylist,
  Transaction,
  TransactionType,
  WorkingHours,
} from "../types";
import { API_BASE, ApiError, SALON_SLUG, USE_MOCK, delay, http, readGuestToken, saveGuestToken } from "./client";
import {
  toAppointment,
  toAuditLog,
  toAvailability,
  toCustomer,
  toDashboardStats,
  toDiscount,
  toDiscountPayload,
  toLeave,
  toNotification,
  toResource,
  toReview,
  toSalonPatchPayload,
  toSalonProfile,
  toService,
  toServiceCategory,
  toServiceModifier,
  toServicePayload,
  toStylist,
} from "./adapters";
import { getDb } from "./mock-db";
import {
  calculateSelectionTotals,
  canModify,
  findShiftConflicts,
  generateFirstAvailableSlots,
  generateSlots,
} from "../booking";
import { jalaliDateIso } from "../format";
import { readRegisteredUsers, readSession, saveRegisteredUser, saveSession } from "../session";

const qs = (o: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `?${s}` : "";
};

export interface AppointmentFilter {
  customerId?: string;
  stylistId?: string;
  date?: string; // YYYY-MM-DD
  status?: string;
  source?: string;
  q?: string;
}

export interface CreateAppointmentInput {
  customerId?: string;
  customerName?: string;
  customerPhone?: string;
  stylistId: string; // stylist id or "any" (اولین آرایشگر آزاد - FR-027)
  start: string;
  serviceIds: string[];
  modifierIds?: string[];
  note?: string;
  discountCode?: string;
  acceptedPolicy?: boolean;
  idempotencyKey?: string;
  source: AppointmentSource;
  confirmImmediately?: boolean;
}

const sameDay = (iso: string, day: string) => {
  const d = new Date(iso);
  const [y, m, dd] = day.split("-").map(Number);
  return d.getFullYear() === y && d.getMonth() + 1 === m && d.getDate() === dd;
};

const ALLOWED_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["in_progress", "cancelled", "no_show"],
  in_progress: ["completed"],
  completed: [],
  cancelled: [],
  no_show: [],
};

let seq = 9000;

function appendAudit(
  actorName: string,
  action: string,
  entityType: string,
  entityId: string | undefined,
  summary: string,
) {
  const db = getDb();
  db.auditLogs.unshift({
    id: `aud-${++seq}`,
    actorName,
    action,
    entityType,
    ...(entityId ? { entityId } : {}),
    summary,
    createdAt: new Date().toISOString(),
  });
}

function queueOperationalNotif(
  recipientPhone: string,
  eventType: OperationalNotification["eventType"],
  title: string,
  body: string,
  appointmentId?: string,
) {
  const db = getDb();
  db.notifications.unshift({
    id: `notif-${++seq}`,
    ...(appointmentId ? { appointmentId } : {}),
    recipientPhone,
    category: "operational",
    eventType,
    channel: "sms",
    title,
    body,
    status: "sent",
    read: false,
    createdAt: new Date().toISOString(),
  });
}

const normalizePhoneInput = (raw: string) => {
  const trimmed = raw.trim().replace(/\s+/g, "");
  if (/^\+989\d{9}$/.test(trimmed)) return `0${trimmed.slice(3)}`;
  if (/^989\d{9}$/.test(trimmed)) return `0${trimmed.slice(2)}`;
  return trimmed;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

const mockOtpStore = new Map<string, string>();

async function finalizeBackendSession(
  loginRes: {
    access_token: string;
    refresh_token: string;
    user: {
      id: string;
      username?: string | null;
      phone_number: string;
      full_name: string;
      email?: string | null;
      marketing_opt_in?: boolean;
      is_phone_verified: boolean;
    };
  },
  requestedRole: Role,
  fallbackUsername: string,
): Promise<Session> {
  const tempSession: Session = {
    token: loginRes.access_token,
    refreshToken: loginRes.refresh_token,
    user: {
      id: loginRes.user.id,
      username: loginRes.user.username || fallbackUsername,
      name: loginRes.user.full_name,
      phone: loginRes.user.phone_number,
      ...(loginRes.user.email ? { email: loginRes.user.email } : {}),
      role: requestedRole,
      isPhoneVerified: loginRes.user.is_phone_verified,
      marketingOptIn: Boolean(loginRes.user.marketing_opt_in),
    },
  };
  saveSession(tempSession);

  const me = await http<{
    id: string;
    username?: string | null;
    phone_number: string;
    full_name: string;
    email?: string | null;
    marketing_opt_in?: boolean;
    is_phone_verified: boolean;
    is_system_admin: boolean;
    staff_roles?: { salon_slug: string; staff_id: string; role: string; is_bookable?: boolean }[];
  }>("/api/v1/auth/me");

  const roles = me.staff_roles ?? [];
  const adminMatch =
    me.is_system_admin ||
    roles.some((r) => r.role === "manager" || r.role === "receptionist");
  const stylistMatch = roles.find(
    (r) => r.role === "stylist" || ((r.role === "manager" || r.role === "receptionist") && r.is_bookable),
  );

  if (requestedRole === "admin" && !adminMatch) {
    saveSession(null);
    throw new ApiError(403, "این حساب کاربری مجوز ورود به پنل مدیریت سالن را ندارد.");
  }
  if (requestedRole === "stylist" && !stylistMatch) {
    saveSession(null);
    throw new ApiError(403, "این حساب کاربری به‌عنوان آرایشگر در سالن تعریف نشده است.");
  }

  const finalSession: Session = {
    ...tempSession,
    user: {
      ...tempSession.user,
      username: me.username || tempSession.user.username,
      ...(me.email ? { email: me.email } : {}),
      marketingOptIn: Boolean(me.marketing_opt_in),
      role: requestedRole,
      ...(stylistMatch ? { staffId: stylistMatch.staff_id } : {}),
      ...(roles[0]?.role ? { staffRole: roles[0].role as Stylist["staffRole"] } : {}),
    },
  };
  saveSession(finalSession);
  return finalSession;
}

export const authApi = {
  requestOtp: async (input: {
    phone: string;
    purpose?: "login" | "register" | "guest_verify";
  }): Promise<OtpRequestResult> => {
    const phone = normalizePhoneInput(input.phone);
    const purpose = input.purpose ?? "login";
    if (!USE_MOCK) {
      const res = await http<{
        phone_number: string;
        expires_in_seconds: number;
        dev_otp_code?: string;
      }>("/api/v1/auth/otp/request", {
        method: "POST",
        json: { phone_number: phone, purpose },
      });
      return {
        phoneNumber: res.phone_number,
        expiresInSeconds: res.expires_in_seconds,
        ...(res.dev_otp_code ? { devOtpCode: res.dev_otp_code } : {}),
      };
    }

    if (!/^09\d{9}$/.test(phone)) {
      throw new ApiError(422, "شماره موبایل واردشده معتبر نیست. مثال صحیح: 09123456789");
    }
    const code = String(Math.floor(100000 + Math.random() * 900000));
    mockOtpStore.set(phone, code);
    return delay({ phoneNumber: phone, expiresInSeconds: 300, devOtpCode: code }, 250);
  },

  verifyOtp: async (input: {
    role: Role;
    phone: string;
    code: string;
    purpose?: "login" | "register" | "guest_verify";
    fullName?: string;
    username?: string;
  }): Promise<Session> => {
    const phone = normalizePhoneInput(input.phone);
    if (!USE_MOCK) {
      const loginRes = await http<{
        access_token: string;
        refresh_token: string;
        user: {
          id: string;
          username?: string | null;
          phone_number: string;
          full_name: string;
          email?: string | null;
          marketing_opt_in?: boolean;
          is_phone_verified: boolean;
        };
      }>("/api/v1/auth/otp/verify", {
        method: "POST",
        json: {
          phone_number: phone,
          code: input.code.trim(),
          purpose: input.purpose ?? "login",
          ...(input.fullName?.trim() ? { full_name: input.fullName.trim() } : {}),
          ...(input.username?.trim() ? { username: input.username.trim() } : {}),
        },
      });
      return finalizeBackendSession(loginRes, input.role, phone);
    }

    const expected = mockOtpStore.get(phone);
    if (!expected || expected !== input.code.trim()) {
      throw new ApiError(401, "کد تایید واردشده نادرست یا منقضی شده است.");
    }
    mockOtpStore.delete(phone);
    const db = getDb();
    if (input.role === "admin") {
      return delay(
        {
          token: "mock-admin-token",
          user: {
            id: "admin-1",
            username: "admin",
            name: "سارا رضایی (مدیر سالن)",
            phone,
            role: "admin",
            staffRole: "manager",
            isPhoneVerified: true,
            marketingOptIn: false,
          },
        },
        250,
      );
    }
    if (input.role === "stylist") {
      const st = db.stylists[0]!;
      return delay(
        {
          token: `mock-stylist-${st.id}`,
          user: {
            id: st.id,
            username: "stylist",
            name: st.name,
            phone,
            role: "stylist",
            staffId: st.id,
            staffRole: "stylist",
            isPhoneVerified: true,
            marketingOptIn: false,
          },
        },
        250,
      );
    }
    const existingCust = db.customers.find((c) => normalizePhoneInput(c.phone) === phone);
    const newId = existingCust?.id ?? `c${++seq}`;
    if (!existingCust) {
      db.customers.push({
        id: newId,
        name: input.fullName?.trim() || `کاربر ${phone.slice(-4)}`,
        phone,
        role: "customer",
        visits: 0,
        totalSpent: 0,
        marketingOptIn: false,
        isBlocked: false,
        customerNotes: [],
        joinedAt: new Date().toISOString(),
      });
    }
    return delay(
      {
        token: `mock-customer-${newId}`,
        user: {
          id: newId,
          username: input.username?.trim() || phone,
          name: existingCust?.name ?? (input.fullName?.trim() || `کاربر ${phone.slice(-4)}`),
          phone,
          role: "customer",
          isPhoneVerified: true,
          marketingOptIn: existingCust?.marketingOptIn ?? false,
        },
      },
      250,
    );
  },

  login: async (input: { role: Role; username: string; password: string }): Promise<Session> => {
    const username = input.username.trim();
    const password = input.password;

    if (!USE_MOCK) {
      const loginRes = await http<{
        access_token: string;
        refresh_token: string;
        user: {
          id: string;
          username?: string | null;
          phone_number: string;
          full_name: string;
          email?: string | null;
          marketing_opt_in?: boolean;
          is_phone_verified: boolean;
        };
      }>("/api/v1/auth/login", {
        method: "POST",
        json: { username, password },
      });
      return finalizeBackendSession(loginRes, input.role, username);
    }

    // Mock mode validation
    if (!username || !password) {
      throw new ApiError(400, "لطفاً نام کاربری و رمز عبور را وارد کنید.");
    }

    if (input.role === "admin" || (username.toLowerCase() === "admin" && password === "admin")) {
      if (username.toLowerCase() === "admin" && password === "admin") {
        const session: Session = {
          token: "mock-admin-token",
          user: {
            id: "admin-1",
            username: "admin",
            name: "سارا رضایی (مدیر سالن)",
            phone: "09120000001",
            role: "admin",
            staffRole: "manager",
            isPhoneVerified: true,
            marketingOptIn: false,
          },
        };
        return delay(session, 350);
      }
      throw new ApiError(401, "نام کاربری یا رمز عبور مدیر سالن نادرست است.");
    }

    if (input.role === "stylist") {
      if (
        (username.toLowerCase() === "stylist" || normalizePhoneInput(username) === "09120000002") &&
        (password === "stylist1234" || password === "12345678")
      ) {
        const st = getDb().stylists[0]!;
        return delay(
          {
            token: `mock-stylist-${st.id}`,
            user: {
              id: st.id,
              username: "stylist",
              name: st.name,
              phone: "09120000002",
              role: "stylist",
              staffId: st.id,
              staffRole: "stylist",
              isPhoneVerified: true,
              marketingOptIn: false,
            },
          },
          350,
        );
      }
      throw new ApiError(401, "نام کاربری یا رمز عبور آرایشگر نادرست است.");
    }

    // Customer login in mock mode
    const db = getDb();
    const norm = normalizePhoneInput(username);
    const registered = readRegisteredUsers();
    const matchedReg = registered.find(
      (r) =>
        (r.username.toLowerCase() === username.toLowerCase() ||
          normalizePhoneInput(r.user.phone) === norm) &&
        r.password === password,
    );
    if (matchedReg) {
      return delay({ token: `mock-customer-${matchedReg.user.id}`, user: matchedReg.user }, 350);
    }

    // Test user & demo customer credentials
    const isTestUser =
      (norm === "09123456789" || username.toLowerCase() === "testuser") &&
      password === "TestUser1234";
    if (isTestUser) {
      return delay(
        {
          token: "mock-customer-test-user-1",
          user: {
            id: "test-user-1",
            username: "09123456789",
            name: "کیارش تستی",
            phone: "09123456789",
            role: "customer",
            isPhoneVerified: true,
            marketingOptIn: false,
          },
        },
        350,
      );
    }

    const isDemoUser =
      (username.toLowerCase() === "user" || norm === "09121234567" || norm === "09120000003") &&
      (password === "user1234" || password === "12345678");
    if (isDemoUser) {
      const cust = db.customers[0]!;
      return delay(
        {
          token: `mock-customer-${cust.id}`,
          user: {
            id: cust.id,
            username: "user",
            name: cust.name,
            phone: cust.phone,
            role: "customer",
            isPhoneVerified: true,
            marketingOptIn: cust.marketingOptIn,
          },
        },
        350,
      );
    }

    throw new ApiError(401, "نام کاربری یا رمز عبور نادرست است.");
  },

  register: async (input: {
    fullName: string;
    phone: string;
    username: string;
    password: string;
    email?: string;
    marketingOptIn: boolean;
  }): Promise<Session> => {
    const fullName = input.fullName.trim();
    const username = input.username.trim();
    const phone = normalizePhoneInput(input.phone || username);

    if (!USE_MOCK) {
      const regRes = await http<{
        access_token: string;
        refresh_token: string;
        user: {
          id: string;
          username?: string | null;
          phone_number: string;
          full_name: string;
          marketing_opt_in?: boolean;
          is_phone_verified: boolean;
        };
      }>("/api/v1/auth/register", {
        method: "POST",
        json: {
          username,
          phone_number: phone,
          full_name: fullName,
          password: input.password,
          marketing_opt_in: input.marketingOptIn,
          ...(input.email ? { email: input.email.trim() } : {}),
        },
      });
      return {
        token: regRes.access_token,
        refreshToken: regRes.refresh_token,
        user: {
          id: regRes.user.id,
          username: regRes.user.username || username,
          name: regRes.user.full_name,
          phone: regRes.user.phone_number,
          ...(input.email ? { email: input.email.trim() } : {}),
          role: "customer",
          isPhoneVerified: regRes.user.is_phone_verified,
          marketingOptIn: Boolean(regRes.user.marketing_opt_in ?? input.marketingOptIn),
        },
      };
    }

    if (username.toLowerCase() === "admin" || username.toLowerCase() === "stylist") {
      throw new ApiError(409, "این نام کاربری مجاز نیست.");
    }
    const existing = readRegisteredUsers();
    if (
      existing.some(
        (u) =>
          u.username.toLowerCase() === username.toLowerCase() ||
          normalizePhoneInput(u.user.phone) === phone,
      )
    ) {
      throw new ApiError(409, "کاربری با این نام کاربری یا شماره موبایل قبلاً ثبت‌نام کرده است.");
    }

    const db = getDb();
    const newId = `c${++seq}`;
    const newCustomer: Customer = {
      id: newId,
      name: fullName,
      phone,
      role: "customer",
      visits: 0,
      totalSpent: 0,
      marketingOptIn: input.marketingOptIn,
      isBlocked: false,
      customerNotes: [],
      joinedAt: new Date().toISOString(),
    };
    db.customers.push(newCustomer);

    const newUser = {
      id: newId,
      username,
      name: fullName,
      phone,
      ...(input.email ? { email: input.email.trim() } : {}),
      role: "customer" as const,
      isPhoneVerified: true,
      marketingOptIn: input.marketingOptIn,
    };

    saveRegisteredUser({ username, password: input.password, user: newUser });
    return delay({ token: `mock-customer-${newId}`, user: newUser }, 400);
  },

  logout: async (): Promise<void> => {
    const sess = readSession();
    if (!USE_MOCK && sess?.refreshToken) {
      try {
        await http("/api/v1/auth/logout", {
          method: "POST",
          json: { refresh_token: sess.refreshToken },
        });
      } catch {
        /* ignore logout network errors */
      }
    }
    saveSession(null);
  },
};

export const salonApi = {
  getProfile: async (): Promise<SalonProfile> =>
    USE_MOCK
      ? delay(getDb().salon, 150)
      : toSalonProfile(await http<Raw>(`/api/v1/salons/${SALON_SLUG}`)),
  updateProfile: async (
    patch: Partial<SalonProfile>,
    actorName = "مدیر سالن",
  ): Promise<SalonProfile> => {
    if (!USE_MOCK) {
      const updated = toSalonProfile(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}`, {
          method: "PUT",
          json: toSalonPatchPayload(patch),
        }),
      );
      if (patch.workingHours) {
        return salonApi.updateWorkingHours(patch.workingHours, actorName);
      }
      return updated;
    }
    const db = getDb();
    db.salon = { ...db.salon, ...patch };
    appendAudit(
      actorName,
      "salon_settings_updated",
      "salons",
      db.salon.id,
      "به‌روزرسانی مشخصات و سیاست‌های سالن",
    );
    return delay(db.salon);
  },
  updateWorkingHours: async (
    workingHours: SalonWorkingHour[],
    actorName = "مدیر سالن",
  ): Promise<SalonProfile> => {
    if (!USE_MOCK) {
      return toSalonProfile(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/working-hours`, {
          method: "PUT",
          json: {
            working_hours: workingHours.map((w) => ({
              day_of_week: w.weekday,
              open_time: w.isClosed ? null : w.openTime,
              close_time: w.isClosed ? null : w.closeTime,
              is_closed: w.isClosed,
            })),
          },
        }),
      );
    }
    const db = getDb();
    db.salon = { ...db.salon, workingHours };
    appendAudit(
      actorName,
      "salon_hours_updated",
      "salon_working_hours",
      db.salon.id,
      "ویرایش ساعات کاری هفتگی سالن",
    );
    return delay(db.salon);
  },
};

export const catalogApi = {
  categories: async (): Promise<ServiceCategory[]> =>
    USE_MOCK
      ? delay(
          [...getDb().categories].sort((a, b) => a.sortOrder - b.sortOrder),
          150,
        )
      : (await http<Raw[]>(`/api/v1/salons/${SALON_SLUG}/service-categories`)).map(
          toServiceCategory,
        ),
  saveCategory: async (cat: ServiceCategory): Promise<ServiceCategory> => {
    if (!USE_MOCK) {
      const raw = await http<Raw>(
        cat.id
          ? `/api/v1/salons/${SALON_SLUG}/service-categories/${cat.id}`
          : `/api/v1/salons/${SALON_SLUG}/service-categories`,
        {
          method: cat.id ? "PUT" : "POST",
          json: { name: cat.name, sort_order: cat.sortOrder, is_active: cat.active },
        },
      );
      return toServiceCategory(raw);
    }
    const db = getDb();
    if (!cat.id) {
      const created = { ...cat, id: `cat-${++seq}` };
      db.categories.push(created);
      return delay(created);
    }
    db.categories = db.categories.map((c) => (c.id === cat.id ? cat : c));
    return delay(cat);
  },
  services: async (): Promise<Service[]> =>
    USE_MOCK
      ? delay(getDb().services, 180)
      : (await http<Raw[]>(`/api/v1/salons/${SALON_SLUG}/services`)).map(toService),
  saveService: async (s: Service, actorName = "مدیر سالن"): Promise<Service> => {
    if (!USE_MOCK) {
      const savedRaw = await http<Raw>(
        s.id
          ? `/api/v1/salons/${SALON_SLUG}/services/${s.id}`
          : `/api/v1/salons/${SALON_SLUG}/services`,
        { method: s.id ? "PUT" : "POST", json: toServicePayload(s) },
      );
      const serviceId = String(savedRaw.id);
      const existingMods: ServiceModifier[] = (
        Array.isArray(savedRaw.modifiers) ? savedRaw.modifiers : []
      ).map(toServiceModifier);
      // همگام‌سازی عوامل تغییر (modifiers) با بک‌اند
      const keptIds = new Set(s.modifiers.map((m) => m.id));
      for (const oldMod of existingMods) {
        if (!keptIds.has(oldMod.id)) {
          await http(`/api/v1/salons/${SALON_SLUG}/services/${serviceId}/modifiers/${oldMod.id}`, {
            method: "DELETE",
          });
        }
      }
      for (const modItem of s.modifiers) {
        const isExisting = existingMods.some((em) => em.id === modItem.id);
        const modPayload = {
          group_name: modItem.groupName,
          option_name: modItem.optionName,
          extra_duration_minutes: modItem.extraDurationMin,
          extra_price_min: modItem.extraPriceMin,
          extra_price_max: modItem.extraPriceMax ?? null,
          is_active: modItem.active,
        };
        if (isExisting) {
          await http(
            `/api/v1/salons/${SALON_SLUG}/services/${serviceId}/modifiers/${modItem.id}`,
            { method: "PUT", json: modPayload },
          );
        } else {
          await http(`/api/v1/salons/${SALON_SLUG}/services/${serviceId}/modifiers`, {
            method: "POST",
            json: modPayload,
          });
        }
      }
      await http(`/api/v1/salons/${SALON_SLUG}/services/${serviceId}/resources`, {
        method: "PUT",
        json: { resource_ids: s.resourceIds },
      });
      const all = await catalogApi.services();
      return all.find((x) => x.id === serviceId) ?? toService(savedRaw);
    }
    const db = getDb();
    if (!s.id) {
      const id = `s${++seq}`;
      const created: Service = {
        ...s,
        id,
        modifiers: s.modifiers.map((m) => ({ ...m, serviceId: id })),
      };
      db.services.push(created);
      appendAudit(actorName, "service_created", "services", id, `تعریف خدمت جدید: ${created.name}`);
      return delay(created);
    }
    db.services = db.services.map((x) => (x.id === s.id ? s : x));
    appendAudit(actorName, "service_updated", "services", s.id, `ویرایش خدمت: ${s.name}`);
    return delay(s);
  },
  toggleServiceActive: async (
    id: string,
    active: boolean,
    actorName = "مدیر سالن",
  ): Promise<Service> => {
    if (!USE_MOCK) {
      return toService(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/services/${id}/active`, {
          method: "PATCH",
          json: { is_active: active },
        }),
      );
    }
    const db = getDb();
    const found = db.services.find((s) => s.id === id);
    if (!found) return Promise.reject(new ApiError(404, "خدمت یافت نشد."));
    found.active = active;
    appendAudit(
      actorName,
      active ? "service_activated" : "service_deactivated",
      "services",
      id,
      `${active ? "فعال‌سازی" : "غیرفعال‌سازی"} خدمت ${found.name} (با حفظ سوابق)`,
    );
    return delay(found);
  },
  resources: async (): Promise<Resource[]> =>
    USE_MOCK
      ? delay(getDb().resources, 150)
      : (await http<Raw[]>(`/api/v1/salons/${SALON_SLUG}/resources`)).map(toResource),
  saveResource: async (res: Resource): Promise<Resource> => {
    if (!USE_MOCK) {
      const raw = await http<Raw>(
        res.id
          ? `/api/v1/salons/${SALON_SLUG}/resources/${res.id}`
          : `/api/v1/salons/${SALON_SLUG}/resources`,
        {
          method: res.id ? "PUT" : "POST",
          json: {
            name: res.name,
            resource_type: res.resourceType,
            capacity: res.capacity,
            is_active: res.active,
          },
        },
      );
      return toResource(raw);
    }
    const db = getDb();
    if (!res.id) {
      const created = { ...res, id: `res-${++seq}` };
      db.resources.push(created);
      return delay(created);
    }
    db.resources = db.resources.map((r) => (r.id === res.id ? res : r));
    return delay(res);
  },
};

export const stylistApi = {
  list: async (): Promise<Stylist[]> => {
    if (USE_MOCK) return delay(getDb().stylists, 180);
    const rawList = await http<Raw[]>(`/api/v1/salons/${SALON_SLUG}/staff`);
    let leaves: Leave[] = [];
    if (readSession()) {
      try {
        leaves = await stylistApi.listTimeOffs();
      } catch {
        leaves = [];
      }
    }
    return rawList.map((r) => toStylist(r, leaves));
  },
  get: async (id: string): Promise<Stylist> => {
    if (!USE_MOCK) {
      const raw = await http<Raw>(`/api/v1/salons/${SALON_SLUG}/staff/${id}`);
      return toStylist(raw);
    }
    const s = getDb().stylists.find((x) => x.id === id);
    if (!s) return Promise.reject(new ApiError(404, "کارمند پیدا نشد."));
    return delay(s);
  },
  save: async (
    s: Stylist & { phone?: string; username?: string; password?: string },
    actorName = "مدیر سالن",
  ): Promise<Stylist> => {
    if (!USE_MOCK) {
      const payload: Raw = {
        display_name: s.name,
        role: s.staffRole,
        bio: s.bio || s.title,
        specialties: s.specialties,
        permissions: s.permissions,
        is_bookable: s.isBookable,
        is_active: s.active,
        service_ids: s.serviceIds,
        ...(s.phone ? { phone_number: s.phone } : {}),
        ...(s.username ? { username: s.username } : {}),
        ...(s.password ? { password: s.password } : {}),
      };
      const raw = await http<Raw>(
        s.id ? `/api/v1/salons/${SALON_SLUG}/staff/${s.id}` : `/api/v1/salons/${SALON_SLUG}/staff`,
        { method: s.id ? "PUT" : "POST", json: payload },
      );
      return toStylist(raw);
    }
    const db = getDb();
    if (!s.id) {
      const c = { ...s, id: `st${++seq}` };
      db.stylists.push(c);
      appendAudit(
        actorName,
        "staff_created",
        "salon_staff",
        c.id,
        `افزودن همکار جدید: ${c.name} (${c.staffRole})`,
      );
      return delay(c);
    }
    const prev = db.stylists.find((x) => x.id === s.id);
    db.stylists = db.stylists.map((x) => (x.id === s.id ? s : x));
    if (prev && JSON.stringify(prev.permissions) !== JSON.stringify(s.permissions)) {
      appendAudit(actorName, "permission_changed", "salon_staff", s.id, `تغییر مجوزهای ${s.name}`);
    } else {
      appendAudit(actorName, "staff_updated", "salon_staff", s.id, `ویرایش پروفایل/تخصص ${s.name}`);
    }
    return delay(s);
  },
  saveServices: async (staffId: string, serviceIds: string[]): Promise<void> => {
    if (!USE_MOCK) {
      await http(`/api/v1/salons/${SALON_SLUG}/staff/${staffId}/services`, {
        method: "PUT",
        json: { service_ids: serviceIds },
      });
      return;
    }
    const st = getDb().stylists.find((x) => x.id === staffId);
    if (st) st.serviceIds = [...serviceIds];
  },
  toggleActive: async (
    id: string,
    active: boolean,
    actorName = "مدیر سالن",
  ): Promise<Stylist> => {
    if (!USE_MOCK) {
      return toStylist(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/staff/${id}/active`, {
          method: "PATCH",
          json: { is_active: active },
        }),
      );
    }
    const db = getDb();
    const st = db.stylists.find((x) => x.id === id);
    if (!st) return Promise.reject(new ApiError(404, "کارمند پیدا نشد."));
    st.active = active;
    appendAudit(
      actorName,
      active ? "staff_activated" : "staff_deactivated",
      "salon_staff",
      id,
      `${active ? "فعال‌سازی" : "غیرفعال‌سازی"} حساب ${st.name}`,
    );
    return delay(st);
  },
  checkShiftConflicts: async (
    stylistId: string,
    newShifts: WorkingHours[],
  ): Promise<Appointment[]> => {
    if (!USE_MOCK) {
      const apps = await appointmentApi.list({ stylistId });
      const conflicts: Appointment[] = [];
      for (const sh of newShifts) {
        conflicts.push(...findShiftConflicts(stylistId, sh, apps));
      }
      return conflicts;
    }
    const db = getDb();
    const conflicts: Appointment[] = [];
    for (const sh of newShifts) {
      conflicts.push(...findShiftConflicts(stylistId, sh, db.appointments));
    }
    return delay(conflicts, 100);
  },
  saveSchedule: async (
    id: string,
    workingHours: WorkingHours[],
    actorName = "مدیر سالن",
  ): Promise<Stylist> => {
    if (!USE_MOCK) {
      return toStylist(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/staff/${id}/shifts`, {
          method: "PUT",
          json: { working_hours: workingHours },
        }),
      );
    }
    const db = getDb();
    const s = db.stylists.find((x) => x.id === id);
    if (!s) return Promise.reject(new ApiError(404, "کارمند پیدا نشد."));
    s.workingHours = workingHours;
    appendAudit(
      actorName,
      "shift_updated",
      "staff_shifts",
      id,
      `به‌روزرسانی برنامه شیفت هفتگی ${s.name}`,
    );
    return delay(s);
  },
  listTimeOffs: async (staffId?: string): Promise<Leave[]> => {
    if (!USE_MOCK) {
      const raw = await http<Raw[]>(
        `/api/v1/salons/${SALON_SLUG}/time-offs${qs({ staff_id: staffId })}`,
      );
      return raw.map(toLeave);
    }
    const db = getDb();
    const map = new Map<string, Leave>();
    for (const st of db.stylists) {
      for (const l of st.leaves) {
        if (!staffId || l.staffId === staffId) map.set(l.id, l);
      }
    }
    return delay([...map.values()], 150);
  },
  addTimeOff: async (
    staffId: string | undefined,
    leave: Omit<Leave, "id" | "createdAt">,
    actorName = "مدیر سالن",
  ): Promise<Leave> => {
    if (!USE_MOCK) {
      return toLeave(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/time-offs`, {
          method: "POST",
          json: {
            ...(staffId ? { staff_id: staffId } : {}),
            block_type: leave.blockType,
            start_at: leave.startAt,
            end_at: leave.endAt,
            reason: leave.reason,
          },
        }),
      );
    }
    const db = getDb();
    const entry: Leave = {
      ...leave,
      ...(staffId ? { staffId } : {}),
      id: `to-${++seq}`,
      createdAt: new Date().toISOString(),
    };
    if (staffId) {
      const st = db.stylists.find((x) => x.id === staffId);
      if (!st) return Promise.reject(new ApiError(404, "آرایشگر یافت نشد."));
      st.leaves.push(entry);
      appendAudit(
        actorName,
        "time_off_created",
        "staff_time_offs",
        entry.id,
        `ثبت ${leave.blockType} برای ${st.name}: ${leave.reason}`,
      );
    } else {
      for (const st of db.stylists) st.leaves.push(entry);
      appendAudit(
        actorName,
        "salon_block_created",
        "staff_time_offs",
        entry.id,
        `بلوک/تعطیلی سراسری سالن: ${leave.reason}`,
      );
    }
    return delay(entry);
  },
  removeTimeOff: (id: string): Promise<void> => {
    if (!USE_MOCK)
      return http(`/api/v1/salons/${SALON_SLUG}/time-offs/${id}`, { method: "DELETE" });
    const db = getDb();
    for (const st of db.stylists) {
      st.leaves = st.leaves.filter((l) => l.id !== id);
    }
    return delay(undefined);
  },
  availability: async (
    stylistId: string,
    date: string,
    serviceIds: string[],
    durationMin: number,
    modifierIds: string[] = [],
  ): Promise<Availability> => {
    const jalali = jalaliDateIso(new Date(`${date}T12:00:00`));
    if (!USE_MOCK) {
      const params = new URLSearchParams();
      params.set("jalali_date", jalali);
      for (const sid of serviceIds) params.append("service_ids", sid);
      for (const mid of modifierIds) params.append("modifier_ids", mid);
      if (stylistId && stylistId !== "any") params.set("staff_id", stylistId);
      const raw = await http<Raw>(`/api/v1/salons/${SALON_SLUG}/availability?${params.toString()}`);
      return toAvailability(raw, stylistId, date, jalali);
    }

    const db = getDb();
    const [y, m, d] = date.split("-").map(Number);
    const day = new Date(y ?? 0, (m ?? 1) - 1, d ?? 1);
    const selectedSvcs = db.services.filter((s) => serviceIds.includes(s.id));
    const maxBufBefore = Math.max(0, ...selectedSvcs.map((s) => s.bufferBeforeMin));
    const maxBufAfter = Math.max(0, ...selectedSvcs.map((s) => s.bufferAfterMin));
    const reqResourceIds = new Set(selectedSvcs.flatMap((s) => s.resourceIds));
    const requiredResources = db.resources.filter((r) => reqResourceIds.has(r.id) && r.active);

    if (stylistId === "any") {
      const slots = generateFirstAvailableSlots(
        db.stylists,
        day,
        db.appointments,
        serviceIds,
        durationMin,
        {
          salon: db.salon,
          bufferBeforeMin: maxBufBefore,
          bufferAfterMin: maxBufAfter,
          requiredResources,
          allServices: db.services,
        },
      );
      return delay({ stylistId: "any", date, jalaliDate: jalali, slots }, 280);
    }

    const st = db.stylists.find((s) => s.id === stylistId);
    if (!st) return Promise.reject(new ApiError(404, "آرایشگر پیدا نشد."));
    const booked = db.appointments.filter(
      (a) => a.stylistId === stylistId && sameDay(a.start, date),
    );
    const slots = generateSlots(st, day, booked, durationMin, {
      salon: db.salon,
      bufferBeforeMin: maxBufBefore,
      bufferAfterMin: maxBufAfter,
      requiredResources,
      allAppointments: db.appointments,
      allServices: db.services,
    });
    return delay({ stylistId, date, jalaliDate: jalali, slots }, 280);
  },
};

function buildMockGoogleCalendarUrl(a: Appointment): string {
  const toUtc = (iso: string) =>
    new Date(iso)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d{3}Z$/, "Z");
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: `نوبت زیبایی: ${a.services.map((s) => s.name).join("، ")}`,
    dates: `${toUtc(a.start)}/${toUtc(a.end)}`,
    details: `کد رهگیری: ${a.trackingCode}\nآرایشگر: ${a.stylistName}`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export const appointmentApi = {
  list: async (f: AppointmentFilter = {}): Promise<Appointment[]> => {
    if (!USE_MOCK) {
      const sess = readSession();
      if (f.customerId || sess?.user.role === "customer") {
        const raw = await http<Raw[]>(`/api/v1/salons/${SALON_SLUG}/appointments/my`);
        return raw.map(toAppointment);
      }
      const raw = await http<Raw[]>(
        `/api/v1/salons/${SALON_SLUG}/appointments${qs({
          staff_id: f.stylistId,
          date: f.date,
          status: f.status,
          source: f.source,
          q: f.q,
        })}`,
      );
      return raw.map(toAppointment);
    }
    let r = getDb().appointments;
    if (f.customerId) r = r.filter((a) => a.customerId === f.customerId);
    if (f.stylistId && f.stylistId !== "all") r = r.filter((a) => a.stylistId === f.stylistId);
    if (f.date) r = r.filter((a) => sameDay(a.start, f.date!));
    if (f.status && f.status !== "all") r = r.filter((a) => a.status === f.status);
    if (f.source && f.source !== "all") r = r.filter((a) => a.source === f.source);
    if (f.q) {
      const q = f.q.trim().toLowerCase();
      r = r.filter(
        (a) =>
          a.customerName.toLowerCase().includes(q) ||
          a.trackingCode.toLowerCase().includes(q) ||
          a.customerPhone.includes(q),
      );
    }
    return delay(
      [...r]
        .sort((a, b) => a.start.localeCompare(b.start))
        .map((a) => ({ ...a, googleCalendarUrl: a.googleCalendarUrl ?? buildMockGoogleCalendarUrl(a) })),
      220,
    );
  },

  get: async (id: string): Promise<Appointment> => {
    if (!USE_MOCK) {
      return toAppointment(await http<Raw>(`/api/v1/salons/${SALON_SLUG}/appointments/${id}`));
    }
    const a = getDb().appointments.find((x) => x.id === id || x.trackingCode === id);
    if (!a) return Promise.reject(new ApiError(404, "نوبت پیدا نشد."));
    return delay({ ...a, googleCalendarUrl: a.googleCalendarUrl ?? buildMockGoogleCalendarUrl(a) }, 180);
  },

  trackByCode: async (trackingCode: string, guestToken?: string): Promise<Appointment> => {
    const clean = trackingCode.trim().toUpperCase();
    if (!USE_MOCK) {
      const tok = (guestToken ?? "").trim() || readGuestToken(clean);
      const raw = await http<Raw>(
        `/api/v1/salons/${SALON_SLUG}/appointments/track/${clean}${qs({ guest_token: tok || undefined })}`,
      );
      return toAppointment(raw);
    }
    const a = getDb().appointments.find((x) => x.trackingCode.toUpperCase() === clean);
    if (!a) return Promise.reject(new ApiError(404, "نوبتی با این کد رهگیری یافت نشد."));
    return delay({ ...a, googleCalendarUrl: a.googleCalendarUrl ?? buildMockGoogleCalendarUrl(a) }, 250);
  },

  create: async (input: CreateAppointmentInput): Promise<Appointment> => {
    if (!USE_MOCK) {
      const endpoint =
        input.source === "online"
          ? `/api/v1/salons/${SALON_SLUG}/appointments`
          : `/api/v1/salons/${SALON_SLUG}/appointments/walk-in`;
      const raw = await http<Raw>(endpoint, {
        method: "POST",
        json: {
          start_at: input.start,
          services: input.serviceIds.map((service_id) => ({
            service_id,
            staff_id: input.stylistId === "any" ? null : input.stylistId,
            modifier_ids: input.modifierIds ?? [],
          })),
          booking_channel: input.source,
          customer_full_name: input.customerName,
          customer_phone: input.customerPhone,
          customer_note: input.note,
          discount_code: input.discountCode,
          accepted_policy: input.acceptedPolicy ?? true,
          confirm_immediately: input.confirmImmediately ?? input.source !== "online",
          idempotency_key: input.idempotencyKey,
        },
      });
      const app = toAppointment(raw);
      if (app.guestToken && app.trackingCode) {
        saveGuestToken(app.trackingCode, app.guestToken);
      }
      return app;
    }

    const db = getDb();
    if (input.source === "online" && !input.acceptedPolicy) {
      return Promise.reject(
        new ApiError(400, "تأیید قوانین لغو و جابه‌جایی سالن پیش از ثبت نوبت الزامی است."),
      );
    }

    const selectedConfigs = input.serviceIds.map((id) => {
      const s = db.services.find((x) => x.id === id);
      if (!s) throw new ApiError(404, "خدمت انتخاب‌شده یافت نشد.");
      const mods = s.modifiers.filter((m) => (input.modifierIds ?? []).includes(m.id));
      return { service: s, modifiers: mods };
    });

    const disc = input.discountCode
      ? db.discounts.find((d) => d.code === input.discountCode?.trim().toUpperCase())
      : undefined;
    const calc = calculateSelectionTotals(selectedConfigs, disc, db.salon);

    // Resolve stylist ("any" picks first available qualified stylist)
    let chosenStylist: Stylist | undefined;
    const startMs = new Date(input.start).getTime();
    const endMs = startMs + calc.durationMin * 60000;
    const dayStr = input.start.slice(0, 10);

    const candidates =
      input.stylistId === "any"
        ? db.stylists.filter(
            (st) =>
              st.active &&
              st.isBookable &&
              input.serviceIds.some((sid) => st.serviceIds.includes(sid)),
          )
        : db.stylists.filter((st) => st.id === input.stylistId);

    for (const cand of candidates) {
      const clash = db.appointments.some(
        (a) =>
          a.stylistId === cand.id &&
          (a.status === "pending" || a.status === "confirmed" || a.status === "in_progress") &&
          startMs < new Date(a.end).getTime() &&
          endMs > new Date(a.start).getTime(),
      );
      if (!clash) {
        chosenStylist = cand;
        break;
      }
    }

    if (!chosenStylist) {
      return Promise.reject(
        new ApiError(
          409,
          "متأسفانه در بازه انتخاب‌شده ظرفیت خالی وجود ندارد. لطفاً زمان دیگری انتخاب کنید.",
        ),
      );
    }

    // Ensure or create customer record
    let cust = input.customerId ? db.customers.find((c) => c.id === input.customerId) : undefined;
    if (!cust && input.customerPhone) {
      const normPhone = normalizePhoneInput(input.customerPhone);
      cust = db.customers.find((c) => normalizePhoneInput(c.phone) === normPhone);
      if (!cust) {
        cust = {
          id: input.customerId || `c${++seq}`,
          name: input.customerName?.trim() || "مشتری جدید",
          phone: normPhone,
          role: "customer",
          visits: 0,
          totalSpent: 0,
          marketingOptIn: false,
          isBlocked: false,
          customerNotes: [],
          joinedAt: new Date().toISOString(),
        };
        db.customers.push(cust);
      }
    }

    const items: AppointmentService[] = selectedConfigs.map(({ service, modifiers }) => {
      const extraDur = modifiers.reduce((a, m) => a + m.extraDurationMin, 0);
      const extraPrice = modifiers.reduce((a, m) => a + m.extraPriceMin, 0);
      return {
        id: `as-${++seq}`,
        serviceId: service.id,
        staffId: chosenStylist.id,
        staffName: chosenStylist.name,
        name: service.name,
        durationMin: service.durationMin + extraDur,
        bufferBeforeMin: service.bufferBeforeMin,
        bufferAfterMin: service.bufferAfterMin,
        price: service.price + extraPrice,
        selectedModifiers: modifiers.map((m) => ({
          id: m.id,
          groupName: m.groupName,
          optionName: m.optionName,
        })),
      };
    });

    if (disc) disc.usedCount += 1;

    const appId = `a${++seq}`;
    const trackingCode = `RS-${Math.floor(100000 + Math.random() * 899999)}`;
    const requiresDeposit =
      calc.requiredDeposit > 0 && !input.confirmImmediately && input.source === "online";
    const status: AppointmentStatus = requiresDeposit ? "pending" : "confirmed";
    const paymentStatus: PaymentSummaryStatus = requiresDeposit ? "pending" : "unpaid";

    const a: Appointment = {
      id: appId,
      trackingCode,
      customerId: input.customerId ?? cust?.id ?? `c${seq}`,
      customerName: cust?.name ?? input.customerName ?? "مشتری حضوری",
      customerPhone: cust?.phone ?? input.customerPhone ?? "",
      stylistId: chosenStylist.id,
      stylistName: chosenStylist.name,
      start: input.start,
      end: new Date(endMs).toISOString(),
      services: items,
      totalPrice: calc.total,
      discountAmount: calc.discount,
      ...(disc ? { discountCode: disc.code } : {}),
      requiredDepositAmount: calc.requiredDeposit,
      paidAmount: 0,
      paymentStatus,
      status,
      source: input.source,
      policySnapshot: {
        policyVersion: db.salon.policyVersion,
        cancellationHours: db.salon.defaultCancellationHours,
        rescheduleHours: db.salon.defaultRescheduleHours,
        policyText: db.salon.cancellationPolicyText,
      },
      ...(input.note ? { note: input.note } : {}),
      reviewed: false,
      statusHistory: [
        {
          id: `sh-${++seq}`,
          eventType: "status_change",
          toStatus: status,
          newStartAt: input.start,
          reason:
            input.source === "online"
              ? "ثبت نوبت آنلاین"
              : `ثبت نوبت ${input.source === "phone" ? "تلفنی" : "حضوری"} (${dayStr})`,
          isPolicyOverride: false,
          changedByName: input.source === "online" ? (cust?.name ?? "مشتری") : "مدیر / پذیرش سالن",
          createdAt: new Date().toISOString(),
        },
      ],
      transactions: [],
      createdAt: new Date().toISOString(),
    };
    db.appointments.push(a);
    queueOperationalNotif(
      a.customerPhone,
      status === "confirmed" ? "booking_confirmed" : "booking_pending",
      "ثبت نوبت جدید",
      `نوبت شما با کد رهگیری ${a.trackingCode} ثبت شد.`,
      a.id,
    );
    a.googleCalendarUrl = buildMockGoogleCalendarUrl(a);
    return delay(a, 450);
  },

  cancel: async (
    id: string,
    opts: { reason?: string; isPolicyOverride?: boolean; actorName?: string; guestToken?: string } = {},
  ): Promise<Appointment> => {
    if (!USE_MOCK) {
      return toAppointment(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/appointments/${id}/cancel`, {
          method: "POST",
          json: {
            reason: opts.reason,
            is_policy_override: !!opts.isPolicyOverride,
            ...(opts.guestToken ? { guest_token: opts.guestToken } : {}),
          },
        }),
      );
    }
    const db = getDb();
    const a = db.appointments.find((x) => x.id === id);
    if (!a) return Promise.reject(new ApiError(404, "نوبت پیدا نشد."));
    if (!ALLOWED_TRANSITIONS[a.status].includes("cancelled")) {
      return Promise.reject(new ApiError(400, "این نوبت در وضعیت فعلی قابل لغو نیست."));
    }
    const withinDeadline = canModify(a, "cancel");
    if (!withinDeadline && !opts.isPolicyOverride) {
      return Promise.reject(
        new ApiError(
          400,
          `مهلت مجاز لغو (${a.policySnapshot.cancellationHours} ساعت پیش از نوبت) به پایان رسیده است.`,
        ),
      );
    }
    if (opts.isPolicyOverride && !opts.reason?.trim()) {
      return Promise.reject(
        new ApiError(400, "برای لغو خارج از مهلت توسط مدیر، ثبت دلیل الزامی است."),
      );
    }
    const prev = a.status;
    a.status = "cancelled";
    a.statusHistory.push({
      id: `sh-${++seq}`,
      eventType: "status_change",
      fromStatus: prev,
      toStatus: "cancelled",
      reason: opts.reason?.trim() || "لغو نوبت",
      isPolicyOverride: !!opts.isPolicyOverride,
      changedByName: opts.actorName ?? "کاربر",
      createdAt: new Date().toISOString(),
    });
    if (opts.isPolicyOverride) {
      appendAudit(
        opts.actorName ?? "مدیر سالن",
        "policy_override_cancel",
        "appointments",
        a.id,
        `لغو استثنای مدیر برای ${a.trackingCode}: ${opts.reason}`,
      );
    }
    queueOperationalNotif(
      a.customerPhone,
      "cancelled",
      "لغو نوبت",
      `نوبت ${a.trackingCode} لغو شد.`,
      a.id,
    );
    return delay(a, 350);
  },

  reschedule: async (
    id: string,
    opts: {
      start: string;
      stylistId?: string;
      reason?: string;
      isPolicyOverride?: boolean;
      actorName?: string;
      guestToken?: string;
    },
  ): Promise<Appointment> => {
    if (!USE_MOCK) {
      return toAppointment(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/appointments/${id}/reschedule`, {
          method: "POST",
          json: {
            new_start_at: opts.start,
            staff_id: opts.stylistId,
            reason: opts.reason,
            is_policy_override: !!opts.isPolicyOverride,
            ...(opts.guestToken ? { guest_token: opts.guestToken } : {}),
          },
        }),
      );
    }
    const db = getDb();
    const a = db.appointments.find((x) => x.id === id);
    if (!a) return Promise.reject(new ApiError(404, "نوبت پیدا نشد."));
    if (a.status !== "pending" && a.status !== "confirmed") {
      return Promise.reject(
        new ApiError(400, "فقط نوبت‌های در انتظار یا تأییدشده قابل جابه‌جایی هستند."),
      );
    }
    if (!canModify(a, "reschedule") && !opts.isPolicyOverride) {
      return Promise.reject(
        new ApiError(
          400,
          `مهلت مجاز جابه‌جایی (${a.policySnapshot.rescheduleHours} ساعت قبل از نوبت) گذشته است.`,
        ),
      );
    }

    const dur = new Date(a.end).getTime() - new Date(a.start).getTime();
    const newStartMs = new Date(opts.start).getTime();
    const newEndMs = newStartMs + dur;
    const targetStylistId = opts.stylistId || a.stylistId;

    // Atomic check before mutating (FR-042 / BR-08)
    const clash = db.appointments.some(
      (other) =>
        other.id !== a.id &&
        other.stylistId === targetStylistId &&
        (other.status === "pending" ||
          other.status === "confirmed" ||
          other.status === "in_progress") &&
        newStartMs < new Date(other.end).getTime() &&
        newEndMs > new Date(other.start).getTime(),
    );
    if (clash) {
      return Promise.reject(
        new ApiError(
          409,
          "بازه انتخاب‌شده با نوبت دیگری تداخل دارد؛ نوبت قبلی شما دست‌نخورده حفظ شد.",
        ),
      );
    }

    const oldStart = a.start;
    a.start = opts.start;
    a.end = new Date(newEndMs).toISOString();
    if (opts.stylistId) {
      const st = db.stylists.find((s) => s.id === opts.stylistId);
      if (st) {
        a.stylistId = st.id;
        a.stylistName = st.name;
      }
    }
    a.statusHistory.push({
      id: `sh-${++seq}`,
      eventType: "reschedule",
      fromStatus: a.status,
      toStatus: a.status,
      oldStartAt: oldStart,
      newStartAt: a.start,
      reason: opts.reason?.trim() || "جابه‌جایی زمان نوبت",
      isPolicyOverride: !!opts.isPolicyOverride,
      changedByName: opts.actorName ?? "کاربر",
      createdAt: new Date().toISOString(),
    });
    queueOperationalNotif(
      a.customerPhone,
      "rescheduled",
      "تغییر زمان نوبت",
      `زمان نوبت ${a.trackingCode} جابه‌جا شد.`,
      a.id,
    );
    return delay(a, 350);
  },

  updateStatus: async (
    id: string,
    opts: {
      status: AppointmentStatus;
      actualDurationMin?: number;
      technicalNote?: string;
      finalPrice?: number;
      finalServiceAmount?: number;
      appointmentServiceId?: string;
      reason?: string;
      actorName?: string;
    },
  ): Promise<Appointment> => {
    if (!USE_MOCK) {
      return toAppointment(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/appointments/${id}/status`, {
          method: "PATCH",
          json: {
            to_status: opts.status,
            reason: opts.reason,
            ...(opts.actualDurationMin !== undefined
              ? { actual_duration_minutes: opts.actualDurationMin }
              : {}),
            ...(opts.technicalNote !== undefined ? { technical_note: opts.technicalNote } : {}),
            ...(opts.finalPrice !== undefined ? { final_price: opts.finalPrice } : {}),
            ...(opts.finalServiceAmount !== undefined
              ? { final_service_amount: opts.finalServiceAmount }
              : {}),
            ...(opts.appointmentServiceId
              ? { appointment_service_id: opts.appointmentServiceId }
              : {}),
          },
        }),
      );
    }
    const db = getDb();
    const a = db.appointments.find((x) => x.id === id);
    if (!a) return Promise.reject(new ApiError(404, "نوبت پیدا نشد."));
    if (!ALLOWED_TRANSITIONS[a.status].includes(opts.status)) {
      return Promise.reject(new ApiError(400, "گذار وضعیت انتخاب‌شده مجاز نیست."));
    }
    const prev = a.status;
    a.status = opts.status;
    if (opts.actualDurationMin !== undefined) a.actualDurationMin = opts.actualDurationMin;
    if (opts.finalServiceAmount !== undefined) a.finalServiceAmount = opts.finalServiceAmount;
    else if (opts.status === "completed" && a.finalServiceAmount === undefined) {
      a.finalServiceAmount = a.totalPrice;
    }
    if (opts.technicalNote && a.services[0]) {
      a.services[0].technicalNote = opts.technicalNote;
    }
    if (opts.status === "in_progress" && a.services[0] && !a.services[0].actualStartAt) {
      a.services[0].actualStartAt = new Date().toISOString();
    }
    if (opts.status === "completed" && a.services[0]) {
      a.services[0].actualEndAt = new Date().toISOString();
    }
    a.statusHistory.push({
      id: `sh-${++seq}`,
      eventType: "status_change",
      fromStatus: prev,
      toStatus: opts.status,
      reason: opts.reason || `تغییر وضعیت به ${opts.status}`,
      isPolicyOverride: false,
      changedByName: opts.actorName ?? "مدیر سالن",
      createdAt: new Date().toISOString(),
    });
    return delay(a, 300);
  },

  recordPayment: async (
    id: string,
    opts: {
      transactionType: TransactionType;
      paymentMethod: PaymentMethod;
      amount: number;
      note?: string;
      finalServiceAmount?: number;
      actorName?: string;
    },
  ): Promise<Appointment> => {
    if (!USE_MOCK) {
      await http<Raw>(`/api/v1/salons/${SALON_SLUG}/appointments/${id}/transactions`, {
        method: "POST",
        json: {
          transaction_type: opts.transactionType,
          payment_method: opts.paymentMethod,
          amount: opts.amount,
          ...(opts.finalServiceAmount !== undefined
            ? { final_service_amount: opts.finalServiceAmount }
            : {}),
          ...(opts.note ? { note: opts.note } : {}),
        },
      });
      return appointmentApi.get(id);
    }
    const db = getDb();
    const a = db.appointments.find((x) => x.id === id);
    if (!a) return Promise.reject(new ApiError(404, "نوبت پیدا نشد."));
    if (opts.amount <= 0) return Promise.reject(new ApiError(400, "مبلغ تراکنش باید مثبت باشد."));

    const nowIso = new Date().toISOString();
    const tx: Transaction = {
      id: `tr-${++seq}`,
      appointmentId: a.id,
      transactionType: opts.transactionType,
      paymentMethod: opts.paymentMethod,
      amount: opts.amount,
      status: "succeeded",
      ...(opts.note ? { note: opts.note } : {}),
      paidAt: nowIso,
      createdAt: nowIso,
    };
    a.transactions.push(tx);

    if (opts.finalServiceAmount !== undefined) {
      a.finalServiceAmount = opts.finalServiceAmount;
    }
    const targetAmount = a.finalServiceAmount ?? a.totalPrice;
    const netPaid = a.transactions.reduce((acc, t) => {
      if (t.status !== "succeeded") return acc;
      return t.transactionType === "refund" ? acc - t.amount : acc + t.amount;
    }, 0);
    a.paidAmount = Math.max(0, netPaid);

    if (opts.transactionType === "refund" && a.paidAmount === 0) {
      a.paymentStatus = "refunded";
    } else if (a.paidAmount >= targetAmount && targetAmount > 0) {
      a.paymentStatus = "paid";
    } else if (a.paidAmount > 0) {
      a.paymentStatus = "partially_paid";
    } else {
      a.paymentStatus = "unpaid";
    }

    appendAudit(
      opts.actorName ?? "مدیر سالن",
      "payment_recorded",
      "transactions",
      tx.id,
      `ثبت ${opts.transactionType === "refund" ? "بازپرداخت" : "پرداخت"} ${opts.amount.toLocaleString("fa-IR")} تومان برای ${a.trackingCode}`,
    );
    return delay(a, 300);
  },

  auditEdit: async (
    id: string,
    opts: {
      finalServiceAmount?: number;
      actualDurationMin?: number;
      note?: string;
      reason: string;
      actorName?: string;
    },
  ): Promise<Appointment> => {
    if (!USE_MOCK) {
      return toAppointment(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/appointments/${id}/audit-edit`, {
          method: "PATCH",
          json: {
            ...(opts.finalServiceAmount !== undefined
              ? { final_service_amount: opts.finalServiceAmount }
              : {}),
            ...(opts.actualDurationMin !== undefined
              ? { actual_duration_minutes: opts.actualDurationMin }
              : {}),
            ...(opts.note !== undefined ? { customer_note: opts.note } : {}),
            reason: opts.reason,
          },
        }),
      );
    }
    const db = getDb();
    const a = db.appointments.find((x) => x.id === id);
    if (!a) return Promise.reject(new ApiError(404, "نوبت پیدا نشد."));
    if (!opts.reason.trim())
      return Promise.reject(new ApiError(400, "ثبت دلیل اصلاح مدیریتی الزامی است."));

    if (opts.finalServiceAmount !== undefined) a.finalServiceAmount = opts.finalServiceAmount;
    if (opts.actualDurationMin !== undefined) a.actualDurationMin = opts.actualDurationMin;
    if (opts.note !== undefined) a.note = opts.note;

    a.statusHistory.push({
      id: `sh-${++seq}`,
      eventType: "manual_edit",
      fromStatus: a.status,
      toStatus: a.status,
      reason: opts.reason.trim(),
      isPolicyOverride: true,
      changedByName: opts.actorName ?? "مدیر سالن",
      createdAt: new Date().toISOString(),
    });
    appendAudit(
      opts.actorName ?? "مدیر سالن",
      "manual_edit",
      "appointments",
      a.id,
      `اصلاح ممیزی نوبت ${a.trackingCode}: ${opts.reason}`,
    );
    return delay(a, 300);
  },

  validateDiscount: async (
    code: string,
    subtotal = 0,
    serviceIds: string[] = [],
    customerId?: string,
  ): Promise<Discount> => {
    if (!USE_MOCK) {
      return toDiscount(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/discounts/validate${qs({ code })}`),
      );
    }
    const d = getDb().discounts.find((x) => x.code === code.trim().toUpperCase());
    if (!d || !d.active) return Promise.reject(new ApiError(404, "کد تخفیف معتبر نیست."));
    const now = new Date();
    if (now < new Date(d.validFrom) || now > new Date(d.validTo)) {
      return Promise.reject(new ApiError(400, "مهلت استفاده از این کد تخفیف به پایان رسیده است."));
    }
    if (d.usageLimit !== undefined && d.usedCount >= d.usageLimit) {
      return Promise.reject(new ApiError(400, "سقف استفاده از این کد تخفیف تکمیل شده است."));
    }
    if (subtotal > 0 && subtotal < d.minOrderAmount) {
      return Promise.reject(new ApiError(400, "مبلغ سفارش به حداقل مجاز این کد تخفیف نمی‌رسد."));
    }
    if (d.applicableServiceId && serviceIds.length && !serviceIds.includes(d.applicableServiceId)) {
      return Promise.reject(new ApiError(400, "این کد تخفیف برای خدمات انتخاب‌شده فعال نیست."));
    }
    if (d.applicableCustomerId && customerId && d.applicableCustomerId !== customerId) {
      return Promise.reject(new ApiError(400, "این کد تخفیف اختصاص به حساب کاربری دیگری دارد."));
    }
    return delay(d, 250);
  },

  initiateDepositPayment: async (
    id: string,
    guestToken?: string,
  ): Promise<{ transactionId: string; authorityCode: string; amount: number }> => {
    if (!USE_MOCK) {
      const res = await http<Raw>(
        `/api/v1/salons/${SALON_SLUG}/appointments/${id}/payment/initiate`,
        {
          method: "POST",
          json: { ...(guestToken ? { guest_token: guestToken } : {}) },
        },
      );
      return {
        transactionId: String(res.transaction_id),
        authorityCode: String(res.authority_code),
        amount: Number(res.amount ?? 0),
      };
    }
    const a = getDb().appointments.find((x) => x.id === id);
    if (!a) return Promise.reject(new ApiError(404, "نوبت پیدا نشد."));
    return delay(
      {
        transactionId: `tr-${++seq}`,
        authorityCode: `MOCK-AUTH-${Date.now()}`,
        amount: a.requiredDepositAmount || a.totalPrice,
      },
      250,
    );
  },

  verifyDepositPayment: async (
    id: string,
    authorityCode: string,
    success = true,
    guestToken?: string,
  ): Promise<Appointment> => {
    if (!USE_MOCK) {
      const raw = await http<Raw>(
        `/api/v1/salons/${SALON_SLUG}/appointments/${id}/payment/verify`,
        {
          method: "POST",
          json: {
            authority_code: authorityCode,
            success,
            ...(guestToken ? { guest_token: guestToken } : {}),
          },
        },
      );
      return toAppointment(raw);
    }
    const db = getDb();
    const a = db.appointments.find((x) => x.id === id);
    if (!a) return Promise.reject(new ApiError(404, "نوبت پیدا نشد."));
    if (success) {
      const amt = a.requiredDepositAmount || a.totalPrice;
      a.transactions.push({
        id: `tr-${++seq}`,
        appointmentId: a.id,
        transactionType: "deposit",
        paymentMethod: "online_gateway",
        amount: amt,
        status: "succeeded",
        note: "پرداخت آنلاین بیعانه",
        paidAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      });
      a.paidAmount += amt;
      a.paymentStatus = a.paidAmount >= a.totalPrice ? "paid" : "partially_paid";
      if (a.status === "pending") {
        a.status = "confirmed";
        a.statusHistory.push({
          id: `sh-${++seq}`,
          eventType: "status_change",
          fromStatus: "pending",
          toStatus: "confirmed",
          reason: "پرداخت آنلاین بیعانه و تایید قطعی نوبت",
          isPolicyOverride: false,
          changedByName: a.customerName,
          createdAt: new Date().toISOString(),
        });
      }
    }
    return delay(a, 300);
  },

  getCalendarIcsUrl: (id: string, guestToken?: string): string => {
    if (USE_MOCK) return "";
    return `${API_BASE}/api/v1/salons/${SALON_SLUG}/appointments/${id}/calendar.ics${qs({ guest_token: guestToken })}`;
  },
};

export const reviewApi = {
  list: async (
    f: { stylistId?: string; customerId?: string; status?: ReviewStatus | "all" } = {},
  ): Promise<Review[]> => {
    if (!USE_MOCK) {
      const raw = await http<Raw[]>(
        `/api/v1/salons/${SALON_SLUG}/reviews${qs({
          staff_id: f.stylistId,
          customer_id: f.customerId,
          status: f.status && f.status !== "all" ? f.status : undefined,
        })}`,
      );
      return raw.map(toReview);
    }
    let r = getDb().reviews;
    if (f.stylistId) r = r.filter((x) => x.stylistId === f.stylistId);
    if (f.customerId) r = r.filter((x) => x.customerId === f.customerId);
    if (f.status && f.status !== "all") r = r.filter((x) => x.status === f.status);
    return delay([...r].reverse(), 200);
  },

  create: async (
    appointmentId: string,
    rating: number,
    comment: string,
    appointmentServiceId?: string,
  ): Promise<Review> => {
    if (!USE_MOCK) {
      return toReview(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/reviews`, {
          method: "POST",
          json: {
            appointment_id: appointmentId,
            rating,
            comment,
            ...(appointmentServiceId ? { appointment_service_id: appointmentServiceId } : {}),
          },
        }),
      );
    }
    const db = getDb();
    const a = db.appointments.find((x) => x.id === appointmentId);
    if (!a) return Promise.reject(new ApiError(404, "نوبت یافت نشد."));
    if (a.status !== "completed") {
      return Promise.reject(new ApiError(400, "ثبت نظر فقط پس از انجام شدن نوبت امکان‌پذیر است."));
    }
    const targetSvc =
      (appointmentServiceId
        ? a.services.find((s) => s.id === appointmentServiceId)
        : a.services[0]) ?? a.services[0];
    if (
      targetSvc?.id &&
      db.reviews.some((rev) => rev.appointmentServiceId === targetSvc.id)
    ) {
      return Promise.reject(new ApiError(409, "برای این خدمت قبلاً نظر ثبت کرده‌اید."));
    }
    if (!appointmentServiceId && a.reviewed) {
      return Promise.reject(new ApiError(409, "برای این نوبت قبلاً نظر ثبت کرده‌اید."));
    }
    a.reviewed = true;
    const r: Review = {
      id: `r${++seq}`,
      appointmentId,
      ...(targetSvc?.id ? { appointmentServiceId: targetSvc.id } : {}),
      customerId: a.customerId,
      customerName: a.customerName,
      stylistId: targetSvc?.staffId ?? a.stylistId,
      stylistName: targetSvc?.staffName ?? a.stylistName,
      ...(targetSvc?.serviceId ? { serviceId: targetSvc.serviceId } : {}),
      ...(targetSvc?.name ? { serviceName: targetSvc.name } : {}),
      rating,
      comment,
      status: "published",
      createdAt: new Date().toISOString(),
    };
    db.reviews.push(r);
    return delay(r, 300);
  },

  moderate: async (
    id: string,
    opts: {
      status?: ReviewStatus;
      flaggedReason?: string;
      managerReply?: string;
      actorName?: string;
    },
  ): Promise<Review> => {
    if (!USE_MOCK) {
      return toReview(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/reviews/${id}`, {
          method: "PATCH",
          json: {
            ...(opts.status !== undefined ? { status: opts.status } : {}),
            ...(opts.flaggedReason !== undefined ? { flagged_reason: opts.flaggedReason } : {}),
            ...(opts.managerReply !== undefined ? { manager_reply: opts.managerReply } : {}),
          },
        }),
      );
    }
    const db = getDb();
    const rev = db.reviews.find((r) => r.id === id);
    if (!rev) return Promise.reject(new ApiError(404, "نظر یافت نشد."));
    if (opts.status !== undefined) rev.status = opts.status;
    if (opts.flaggedReason !== undefined) rev.flaggedReason = opts.flaggedReason;
    if (opts.managerReply !== undefined) {
      rev.managerReply = opts.managerReply;
      rev.repliedAt = new Date().toISOString();
    }
    appendAudit(
      opts.actorName ?? "مدیر سالن",
      "review_moderated",
      "reviews",
      rev.id,
      `رسیدگی به نظر ${rev.customerName} (وضعیت: ${rev.status})`,
    );
    return delay(rev, 250);
  },
};

export const customerApi = {
  list: async (): Promise<Customer[]> =>
    USE_MOCK
      ? delay(getDb().customers, 180)
      : (await http<Raw[]>(`/api/v1/salons/${SALON_SLUG}/customers`)).map(toCustomer),
  get: async (id: string): Promise<Customer> => {
    if (!USE_MOCK) {
      return toCustomer(await http<Raw>(`/api/v1/salons/${SALON_SLUG}/customers/${id}`));
    }
    const c = getDb().customers.find((x) => x.id === id);
    return c ? delay(c) : Promise.reject(new ApiError(404, "مشتری پیدا نشد."));
  },
  getMyProfile: async (): Promise<Customer> => {
    if (!USE_MOCK) {
      return toCustomer(await http<Raw>(`/api/v1/salons/${SALON_SLUG}/customers/me`));
    }
    const sess = readSession();
    const db = getDb();
    const c =
      db.customers.find(
        (x) =>
          x.id === sess?.user.id ||
          (sess?.user.phone && normalizePhoneInput(x.phone) === normalizePhoneInput(sess.user.phone)),
      ) ?? {
        id: sess?.user.id ?? "c1",
        name: sess?.user.name ?? "مشتری",
        phone: sess?.user.phone ?? "",
        role: "customer" as const,
        visits: 0,
        totalSpent: 0,
        marketingOptIn: sess?.user.marketingOptIn ?? false,
        isBlocked: false,
        customerNotes: [],
        joinedAt: new Date().toISOString(),
      };
    return delay(c, 150);
  },
  updateMyProfile: async (patch: {
    name?: string;
    marketingOptIn?: boolean;
  }): Promise<Customer> => {
    if (!USE_MOCK) {
      return toCustomer(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/customers/me`, {
          method: "PATCH",
          json: {
            ...(patch.name !== undefined ? { full_name: patch.name } : {}),
            ...(patch.marketingOptIn !== undefined ? { marketing_opt_in: patch.marketingOptIn } : {}),
          },
        }),
      );
    }
    const sess = readSession();
    return customerApi.updateProfile({
      id: sess?.user.id ?? "c1",
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.marketingOptIn !== undefined ? { marketingOptIn: patch.marketingOptIn } : {}),
    });
  },
  requestMyDataDeletion: async (): Promise<Customer> => {
    if (!USE_MOCK) {
      return toCustomer(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/customers/me/deletion-request`, {
          method: "POST",
        }),
      );
    }
    const sess = readSession();
    return customerApi.requestDataDeletion(sess?.user.id ?? "c1");
  },
  updateProfile: async (patch: {
    id: string;
    name?: string;
    phone?: string;
    marketingOptIn?: boolean;
  }): Promise<Customer> => {
    if (!USE_MOCK) {
      return toCustomer(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/customers/${patch.id}`, {
          method: "PATCH",
          json: {
            ...(patch.name !== undefined ? { full_name: patch.name } : {}),
            ...(patch.phone !== undefined ? { phone_number: patch.phone } : {}),
            ...(patch.marketingOptIn !== undefined ? { marketing_opt_in: patch.marketingOptIn } : {}),
          },
        }),
      );
    }
    const db = getDb();
    const c = db.customers.find((x) => x.id === patch.id);
    if (!c) return Promise.reject(new ApiError(404, "مشتری پیدا نشد."));
    if (patch.name !== undefined) c.name = patch.name;
    if (patch.phone !== undefined) c.phone = patch.phone;
    if (patch.marketingOptIn !== undefined) c.marketingOptIn = patch.marketingOptIn;
    return delay(c, 250);
  },
  addNote: async (
    customerId: string,
    opts: { content: string; visibility: NoteVisibility; authorName: string },
  ): Promise<CustomerNote> => {
    if (!USE_MOCK) {
      const raw = await http<Raw>(`/api/v1/salons/${SALON_SLUG}/customers/${customerId}/notes`, {
        method: "POST",
        json: { content: opts.content, visibility: opts.visibility },
      });
      return {
        id: String(raw.id),
        customerId,
        authorName: opts.authorName,
        visibility: (raw.visibility ?? opts.visibility) as NoteVisibility,
        content: String(raw.content ?? opts.content),
        createdAt: new Date().toISOString(),
      };
    }
    const db = getDb();
    const c = db.customers.find((x) => x.id === customerId);
    if (!c) return Promise.reject(new ApiError(404, "مشتری پیدا نشد."));
    const note: CustomerNote = {
      id: `cn-${++seq}`,
      customerId,
      authorName: opts.authorName,
      visibility: opts.visibility,
      content: opts.content.trim(),
      createdAt: new Date().toISOString(),
    };
    c.customerNotes.unshift(note);
    return delay(note, 250);
  },
  toggleBlock: async (
    customerId: string,
    isBlocked: boolean,
    actorName = "مدیر سالن",
  ): Promise<Customer> => {
    if (!USE_MOCK) {
      return toCustomer(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/customers/${customerId}/block`, {
          method: "PATCH",
          json: { is_blocked: isBlocked },
        }),
      );
    }
    const db = getDb();
    const c = db.customers.find((x) => x.id === customerId);
    if (!c) return Promise.reject(new ApiError(404, "مشتری پیدا نشد."));
    c.isBlocked = isBlocked;
    appendAudit(
      actorName,
      isBlocked ? "customer_blocked" : "customer_unblocked",
      "salon_customers",
      c.id,
      `${isBlocked ? "مسدودسازی" : "رفع مسدودیت"} مشتری ${c.name}`,
    );
    return delay(c, 250);
  },
  requestDataDeletion: async (customerId: string): Promise<Customer> => {
    if (!USE_MOCK) {
      return toCustomer(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/customers/${customerId}/deletion-request`, {
          method: "POST",
        }),
      );
    }
    const db = getDb();
    const c = db.customers.find((x) => x.id === customerId);
    if (!c) return Promise.reject(new ApiError(404, "مشتری پیدا نشد."));
    c.dataDeletionRequestedAt = new Date().toISOString();
    appendAudit(
      c.name,
      "data_deletion_requested",
      "salon_customers",
      c.id,
      "درخواست اصلاح/حذف داده مشتری ثبت شد",
    );
    return delay(c, 250);
  },
};

export const discountApi = {
  list: async (): Promise<Discount[]> =>
    USE_MOCK
      ? delay(getDb().discounts, 160)
      : (await http<Raw[]>(`/api/v1/salons/${SALON_SLUG}/discounts`)).map(toDiscount),
  save: async (d: Discount, actorName = "مدیر سالن"): Promise<Discount> => {
    if (!USE_MOCK) {
      const raw = await http<Raw>(
        d.id
          ? `/api/v1/salons/${SALON_SLUG}/discounts/${d.id}`
          : `/api/v1/salons/${SALON_SLUG}/discounts`,
        { method: d.id ? "PUT" : "POST", json: toDiscountPayload(d) },
      );
      return toDiscount(raw);
    }
    const db = getDb();
    if (!d.id) {
      const c = { ...d, id: `d${++seq}`, code: d.code.trim().toUpperCase() };
      db.discounts.push(c);
      appendAudit(actorName, "discount_created", "discounts", c.id, `تعریف کد تخفیف ${c.code}`);
      return delay(c, 250);
    }
    db.discounts = db.discounts.map((x) =>
      x.id === d.id ? { ...d, code: d.code.trim().toUpperCase() } : x,
    );
    appendAudit(actorName, "discount_updated", "discounts", d.id, `ویرایش تخفیف ${d.code}`);
    return delay(d, 250);
  },
  toggleActive: async (
    id: string,
    active: boolean,
    actorName = "مدیر سالن",
  ): Promise<Discount> => {
    if (!USE_MOCK) {
      return toDiscount(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/discounts/${id}/active`, {
          method: "PATCH",
          json: { is_active: active },
        }),
      );
    }
    const db = getDb();
    const d = db.discounts.find((x) => x.id === id);
    if (!d) return Promise.reject(new ApiError(404, "تخفیف پیدا نشد."));
    d.active = active;
    appendAudit(
      actorName,
      "discount_toggled",
      "discounts",
      id,
      `${active ? "فعال‌سازی" : "غیرفعال‌سازی"} کد ${d.code}`,
    );
    return delay(d, 200);
  },
};

export const analyticsApi = {
  dashboard: async (range: "today" | "week" | "month" = "week"): Promise<DashboardStats> => {
    if (!USE_MOCK) {
      return toDashboardStats(
        await http<Raw>(`/api/v1/salons/${SALON_SLUG}/reports/dashboard${qs({ range })}`),
      );
    }
    const db = getDb();
    const now = new Date();
    const days = range === "today" ? 1 : range === "week" ? 7 : 30;
    const rangeStart = new Date(now);
    rangeStart.setHours(0, 0, 0, 0);
    if (days > 1) rangeStart.setDate(rangeStart.getDate() - (days - 1));

    const inWindow = db.appointments.filter((a) => new Date(a.start) >= rangeStart);
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const todayApps = db.appointments.filter(
      (a) => sameDay(a.start, todayIso) && a.status !== "cancelled",
    );

    const completedCount = inWindow.filter((a) => a.status === "completed").length;
    const confirmedCount = inWindow.filter((a) => a.status === "confirmed").length;
    const pendingCount = inWindow.filter((a) => a.status === "pending").length;
    const inProgressCount = inWindow.filter((a) => a.status === "in_progress").length;
    const cancelledCount = inWindow.filter((a) => a.status === "cancelled").length;
    const noShowCount = inWindow.filter((a) => a.status === "no_show").length;

    // FR-086 & NFR-29: Strict separation of realized settled payments vs upcoming booked value
    const realizedRevenue = inWindow
      .filter((a) => a.status === "completed")
      .reduce(
        (s, a) => s + (a.paidAmount > 0 ? a.paidAmount : (a.finalServiceAmount ?? a.totalPrice)),
        0,
      );

    const upcomingBookedValue = db.appointments
      .filter(
        (a) =>
          new Date(a.start) >= now &&
          (a.status === "confirmed" || a.status === "pending" || a.status === "in_progress"),
      )
      .reduce((s, a) => s + a.totalPrice, 0);

    const todayRealizedRevenue = todayApps
      .filter((a) => a.status === "completed")
      .reduce(
        (s, a) => s + (a.paidAmount > 0 ? a.paidAmount : (a.finalServiceAmount ?? a.totalPrice)),
        0,
      );

    const validVisits = inWindow.filter((a) => a.status !== "cancelled" && a.status !== "no_show");
    const uniqueCustomers = new Set(validVisits.map((a) => a.customerId)).size;

    const chartDays = range === "month" ? 14 : 7;
    const fmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "short", day: "numeric" });
    const revenueByDay = Array.from({ length: chartDays }, (_, i) => {
      const d = new Date(now);
      d.setDate(now.getDate() - (chartDays - 1 - i));
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const dayApps = db.appointments.filter((a) => sameDay(a.start, key));
      return {
        label: fmt.format(d),
        realized: dayApps
          .filter((a) => a.status === "completed")
          .reduce(
            (s, a) =>
              s + (a.paidAmount > 0 ? a.paidAmount : (a.finalServiceAmount ?? a.totalPrice)),
            0,
          ),
        booked: dayApps
          .filter(
            (a) => a.status === "confirmed" || a.status === "pending" || a.status === "in_progress",
          )
          .reduce((s, a) => s + a.totalPrice, 0),
      };
    });

    // FR-085: Top services by count and recorded value
    const svcStats = new Map<string, { count: number; value: number }>();
    for (const a of validVisits) {
      for (const s of a.services) {
        const cur = svcStats.get(s.name) ?? { count: 0, value: 0 };
        cur.count += 1;
        cur.value += s.finalPrice ?? s.price;
        svcStats.set(s.name, cur);
      }
    }
    const topServices = [...svcStats.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 6)
      .map(([name, info]) => ({ name, count: info.count, value: info.value }));

    // FR-087: Planned vs actual hours per stylist
    const stylistHours = db.stylists
      .filter((st) => st.isBookable && st.active)
      .map((st) => {
        const stApps = inWindow.filter(
          (a) => a.stylistId === st.id && a.status !== "cancelled" && a.status !== "no_show",
        );
        const plannedMin = stApps.reduce(
          (sum, a) => sum + (new Date(a.end).getTime() - new Date(a.start).getTime()) / 60000,
          0,
        );
        const actualMin = stApps
          .filter((a) => a.status === "completed")
          .reduce(
            (sum, a) =>
              sum +
              (a.actualDurationMin ??
                (new Date(a.end).getTime() - new Date(a.start).getTime()) / 60000),
            0,
          );
        const capacityMin = Math.max(1, days * 6 * 60);
        return {
          name: st.name,
          plannedHours: Math.round((plannedMin / 60) * 10) / 10,
          actualHours: Math.round((actualMin / 60) * 10) / 10,
          occupancy: Math.min(0.98, Math.round((plannedMin / capacityMin) * 100) / 100),
        };
      });

    const avgOcc = stylistHours.length
      ? stylistHours.reduce((s, x) => s + x.occupancy, 0) / stylistHours.length
      : 0;
    const pastApps = inWindow.filter((a) => new Date(a.start) < now);
    const cancellationRate = pastApps.length
      ? pastApps.filter((a) => a.status === "cancelled").length / pastApps.length
      : 0;

    return delay(
      {
        totalAppointments: inWindow.length,
        confirmedCount,
        pendingCount,
        inProgressCount,
        completedCount,
        cancelledCount,
        noShowCount,
        todayAppointments: todayApps.length,
        todayRealizedRevenue,
        realizedRevenue,
        upcomingBookedValue,
        uniqueCustomers,
        totalVisits: validVisits.length,
        occupancy: avgOcc,
        cancellationRate,
        revenueByDay,
        topServices,
        stylistHours,
      },
      260,
    );
  },
};

export const auditApi = {
  listLogs: async (): Promise<AuditLog[]> =>
    USE_MOCK
      ? delay(getDb().auditLogs, 150)
      : (await http<Raw[]>(`/api/v1/salons/${SALON_SLUG}/audit-logs`)).map(toAuditLog),
  listNotifications: async (recipientPhone?: string): Promise<OperationalNotification[]> => {
    if (!USE_MOCK) {
      return (await http<Raw[]>(`/api/v1/salons/${SALON_SLUG}/notifications`)).map(toNotification);
    }
    const list = getDb().notifications;
    const filtered = recipientPhone
      ? list.filter(
          (n) => normalizePhoneInput(n.recipientPhone) === normalizePhoneInput(recipientPhone),
        )
      : list;
    return delay(filtered, 150);
  },
  processReminders: async (): Promise<{ queuedReminders: number }> => {
    if (!USE_MOCK) {
      const res = await http<Raw>(`/api/v1/salons/${SALON_SLUG}/notifications/process-reminders`, {
        method: "POST",
      });
      return { queuedReminders: Number(res.queued_reminders ?? 0) };
    }
    return delay({ queuedReminders: 1 }, 200);
  },
};

const AI_UNAVAILABLE_MSG = "این قابلیت هنوز در دسترس نیست";

export const aiApi = {
  detectServices: async (text: string): Promise<never> => {
    if (!USE_MOCK) {
      await http(`/api/v1/salons/${SALON_SLUG}/ai/detect-services`, {
        method: "POST",
        json: { text },
      });
    }
    throw new ApiError(501, AI_UNAVAILABLE_MSG, "FEATURE_NOT_AVAILABLE");
  },
  estimate: async (serviceIds: string[], modifierIds: string[] = []): Promise<never> => {
    if (!USE_MOCK) {
      await http(`/api/v1/salons/${SALON_SLUG}/ai/estimate`, {
        method: "POST",
        json: { service_ids: serviceIds, modifier_ids: modifierIds },
      });
    }
    throw new ApiError(501, AI_UNAVAILABLE_MSG, "FEATURE_NOT_AVAILABLE");
  },
  customerSummary: async (customerId: string): Promise<never> => {
    if (!USE_MOCK) {
      await http(`/api/v1/salons/${SALON_SLUG}/ai/customer-summary`, {
        method: "POST",
        json: { customer_id: customerId },
      });
    }
    throw new ApiError(501, AI_UNAVAILABLE_MSG, "FEATURE_NOT_AVAILABLE");
  },
  campaignDraft: async (audience: string, goal: string): Promise<never> => {
    if (!USE_MOCK) {
      await http(`/api/v1/salons/${SALON_SLUG}/ai/campaign-draft`, {
        method: "POST",
        json: { audience, goal },
      });
    }
    throw new ApiError(501, AI_UNAVAILABLE_MSG, "FEATURE_NOT_AVAILABLE");
  },
};
