// HTTP client for the FastAPI v1.0 backend. Set VITE_API_BASE_URL (e.g. http://127.0.0.1:8000) to switch off mocks.
const BASE = (import.meta.env["VITE_API_BASE_URL"] as string | undefined)?.replace(/\/$/, "");
export const SALON_SLUG =
  (import.meta.env["VITE_SALON_SLUG"] as string | undefined) || "rose-salon";
export const USE_MOCK = !BASE;

const TOKEN_KEY = "salon.session";

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(TOKEN_KEY);
    return raw ? (JSON.parse(raw) as { token: string }).token : null;
  } catch {
    return null;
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

export async function http<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const { json, headers, ...rest } = init;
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
