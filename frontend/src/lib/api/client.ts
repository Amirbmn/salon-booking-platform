// HTTP client for the Django REST Framework v1.0 backend. Set VITE_API_BASE_URL (e.g. http://127.0.0.1:8000) to switch off mocks.
const BASE = (import.meta.env["VITE_API_BASE_URL"] as string | undefined)?.replace(/\/$/, "");
export const API_BASE = BASE || "";
export const SALON_SLUG =
  (import.meta.env["VITE_SALON_SLUG"] as string | undefined) || "rose-salon";
export const USE_MOCK = !BASE;

const TOKEN_KEY = "salon.session";
const GUEST_TOKENS_KEY = "salon.guest_tokens";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as { token: string }).token : null;
  } catch {
    return null;
  }
}

export function saveGuestToken(trackingCode: string, guestToken: string): void {
  if (typeof window === "undefined" || !trackingCode || !guestToken) return;
  try {
    const raw = localStorage.getItem(GUEST_TOKENS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    map[trackingCode.trim().toUpperCase()] = guestToken;
    localStorage.setItem(GUEST_TOKENS_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage errors */
  }
}

export function readGuestToken(trackingCode: string): string {
  if (typeof window === "undefined" || !trackingCode) return "";
  try {
    const raw = localStorage.getItem(GUEST_TOKENS_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, string>) : {};
    return map[trackingCode.trim().toUpperCase()] ?? "";
  } catch {
    return "";
  }
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

interface BackendEnvelope<T> {
  success?: boolean;
  message?: string;
  data?: T;
  error?: { code?: string; details?: unknown } | null;
}

async function tryRefreshAccessToken(): Promise<string | null> {
  if (typeof window === "undefined" || !BASE) return null;
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { refreshToken?: string; token?: string; user?: unknown };
    if (!parsed.refreshToken) return null;
    const res = await fetch(`${BASE}/api/v1/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ refresh_token: parsed.refreshToken }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as BackendEnvelope<{
      access_token: string;
      refresh_token: string;
    }>;
    const data = body.data;
    if (!data?.access_token) return null;
    localStorage.setItem(
      TOKEN_KEY,
      JSON.stringify({
        ...parsed,
        token: data.access_token,
        refreshToken: data.refresh_token,
      }),
    );
    return data.access_token;
  } catch {
    return null;
  }
}

export async function http<T>(
  path: string,
  init: RequestInit & { json?: unknown; _retried?: boolean } = {},
): Promise<T> {
  const { json, headers, _retried, ...rest } = init;
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    ...rest,
    headers: {
      Accept: "application/json",
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
  });

  if (res.status === 401 && !_retried && !path.startsWith("/api/v1/auth/")) {
    const fresh = await tryRefreshAccessToken();
    if (fresh) {
      return http<T>(path, { ...init, _retried: true });
    }
  }

  if (!res.ok) {
    let msg = "خطایی در ارتباط با سرور رخ داد.";
    let code: string | undefined;
    let details: unknown;
    try {
      const body = (await res.json()) as BackendEnvelope<unknown>;
      if (body.message) msg = body.message;
      code = body.error?.code;
      details = body.error?.details ?? body.data;
    } catch {
      /* ignore */
    }
    if (res.status === 401 && msg === "خطایی در ارتباط با سرور رخ داد.") {
      msg = "نشست شما منقضی شده است. لطفاً دوباره وارد شوید.";
    }
    throw new ApiError(res.status, msg, code, details);
  }

  if (res.status === 204) return undefined as T;

  const parsed = (await res.json()) as BackendEnvelope<T> | T;
  if (parsed && typeof parsed === "object" && "success" in parsed && "data" in parsed) {
    return (parsed as BackendEnvelope<T>).data as T;
  }
  return parsed as T;
}

/** Simulated latency so loading states remain realistic with mock data. */
export const delay = <T>(value: T, ms = 300): Promise<T> =>
  new Promise((r) => setTimeout(() => r(structuredClone(value)), ms));

export { TOKEN_KEY };
