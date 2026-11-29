/** کلاینت ارتباط با RESTful API با مدیریت خطای فارسی و نشست JWT */

import type {
  ApiResponse,
  AppointmentData,
  AuthTokensResponse,
  AvailabilityResponse,
  UserProfile,
} from "../types/api";

export class ApiClientError extends Error {
  code: string;
  status: number;
  data?: unknown;

  constructor(message: string, code: string, status: number, data?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.data = data;
  }
}

const API_BASE = "";

async function request<T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body) {
    headers.set("Content-Type", "application/json");
  }
  if (accessToken) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch {
    throw new ApiClientError(
      "ارتباط با سرور برقرار نشد. لطفاً اتصال اینترنت یا فعال‌بودن سرور را بررسی کنید.",
      "NETWORK_ERROR",
      0
    );
  }

  const json = (await res.json().catch(() => null)) as ApiResponse<T> | null;
  if (!res.ok || !json || !json.success) {
    throw new ApiClientError(
      json?.message || "خطای غیرمنتظره در ارتباط با سرور رخ داد.",
      json?.error?.code || "HTTP_ERROR",
      res.status,
      json?.data
    );
  }
  return json.data;
}

export const api = {
  requestOtp(phone_number: string, purpose: "login" | "register" | "guest_verify" = "login") {
    return request<{ phone_number: string; expires_in_seconds: number; dev_otp_code?: string }>(
      "/api/v1/auth/otp/request",
      { method: "POST", body: JSON.stringify({ phone_number, purpose }) }
    );
  },

  verifyOtp(phone_number: string, code: string, full_name?: string) {
    return request<AuthTokensResponse>("/api/v1/auth/otp/verify", {
      method: "POST",
      body: JSON.stringify({ phone_number, code, purpose: "login", full_name }),
    });
  },

  register(phone_number: string, full_name: string, password: string) {
    return request<AuthTokensResponse>("/api/v1/auth/register", {
      method: "POST",
      body: JSON.stringify({ phone_number, full_name, password }),
    });
  },

  login(phone_number: string, password: string) {
    return request<AuthTokensResponse>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ phone_number, password }),
    });
  },

  logout(refresh_token: string) {
    return request<null>("/api/v1/auth/logout", {
      method: "POST",
      body: JSON.stringify({ refresh_token }),
    });
  },

  getMe(accessToken: string) {
    return request<UserProfile>("/api/v1/auth/me", {}, accessToken);
  },

  getAvailability(
    slug: string,
    jalaliDate: string,
    serviceIds: string[],
    modifierIds: string[],
    staffId?: string | null
  ) {
    const params = new URLSearchParams();
    params.set("jalali_date", jalaliDate);
    serviceIds.forEach((id) => params.append("service_ids", id));
    modifierIds.forEach((id) => params.append("modifier_ids", id));
    if (staffId) params.set("staff_id", staffId);
    return request<AvailabilityResponse>(`/api/v1/salons/${slug}/availability?${params.toString()}`);
  },

  createOnlineBooking(
    slug: string,
    payload: {
      start_at: string;
      services: Array<{ service_id: string; staff_id?: string | null; modifier_ids: string[] }>;
      customer_full_name?: string;
      customer_phone?: string;
      customer_note?: string;
      discount_code?: string;
      accepted_policy: boolean;
      idempotency_key: string;
    },
    accessToken?: string | null
  ) {
    return request<AppointmentData>(
      `/api/v1/salons/${slug}/appointments`,
      { method: "POST", body: JSON.stringify(payload) },
      accessToken
    );
  },

  createWalkInBooking(
    slug: string,
    payload: {
      start_at: string;
      services: Array<{ service_id: string; staff_id?: string | null; modifier_ids: string[] }>;
      booking_channel: "phone" | "walk_in";
      customer_full_name: string;
      customer_phone: string;
      customer_note?: string;
      confirm_immediately: boolean;
      idempotency_key: string;
    },
    accessToken: string
  ) {
    return request<AppointmentData>(
      `/api/v1/salons/${slug}/appointments/walk-in`,
      { method: "POST", body: JSON.stringify(payload) },
      accessToken
    );
  },

  getMyAppointments(slug: string, accessToken: string) {
    return request<AppointmentData[]>(`/api/v1/salons/${slug}/appointments/my`, {}, accessToken);
  },

  trackGuestAppointment(slug: string, trackingCode: string, guestToken: string) {
    const params = new URLSearchParams({ guest_token: guestToken });
    return request<AppointmentData>(
      `/api/v1/salons/${slug}/appointments/track/${encodeURIComponent(trackingCode)}?${params.toString()}`
    );
  },

  cancelAppointment(
    slug: string,
    appointmentId: string,
    body: { reason?: string; is_policy_override?: boolean; guest_token?: string },
    accessToken?: string | null
  ) {
    return request<AppointmentData>(
      `/api/v1/salons/${slug}/appointments/${appointmentId}/cancel`,
      { method: "POST", body: JSON.stringify(body) },
      accessToken
    );
  },

  rescheduleAppointment(
    slug: string,
    appointmentId: string,
    body: { new_start_at: string; staff_id?: string | null; guest_token?: string },
    accessToken?: string | null
  ) {
    return request<AppointmentData>(
      `/api/v1/salons/${slug}/appointments/${appointmentId}/reschedule`,
      { method: "POST", body: JSON.stringify(body) },
      accessToken
    );
  },

  updateAppointmentStatus(
    slug: string,
    appointmentId: string,
    to_status: "confirmed" | "in_progress" | "completed" | "cancelled" | "no_show",
    accessToken: string,
    reason?: string
  ) {
    return request<AppointmentData>(
      `/api/v1/salons/${slug}/appointments/${appointmentId}/status`,
      { method: "PATCH", body: JSON.stringify({ to_status, reason }) },
      accessToken
    );
  },
};

