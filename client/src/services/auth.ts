const base = "/api/v1/auth";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
async function call(
  path: string,
  method = "GET",
  body?: unknown,
  finance = false,
  key?: string,
): Promise<Response> {
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    const csrf = await fetch(base + "/csrf", {
      credentials: "include",
      cache: "no-store",
    });
    if (!csrf.ok) throw new Error("تعذّر التحقق من الاتصال.");
    headers["X-CSRF-Token"] = (await csrf.json()).csrfToken;
  }
  if (key) headers["Idempotency-Key"] = key;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const options: RequestInit = {
    method,
    headers,
    credentials: "include",
    cache: "no-store",
  };
  if (body !== undefined) options.body = JSON.stringify(body);
  const res = await fetch((finance ? "/api/v1" : base) + path, options);
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new ApiError(res.status, error.message || "تعذّر إكمال الطلب.");
  }
  return res;
}
let pending: Promise<void> | null = null;
function refresh() {
  async function renew() {
    try {
      await call("/me");
      return;
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) throw e;
    }
    await call("/refresh", "POST");
  }
  pending ??= (
    navigator.locks
      ? navigator.locks.request("tracker-session-refresh", renew)
      : renew()
  )
    .then(() => undefined)
    .finally(() => {
      pending = null;
    });
  return pending;
}
export async function api(
  path: string,
  method = "GET",
  body?: unknown,
  protectedRoute = false,
  finance = false,
  key?: string,
) {
  let res: Response;
  try {
    res = await call(path, method, body, finance, key);
  } catch (e) {
    if (!protectedRoute || !(e instanceof ApiError && e.status === 401))
      throw e;
    await refresh();
    res = await call(path, method, body, finance, key);
  }
  return res.status === 204 ? null : res.json();
}
export function friendlyError(e: unknown) {
  return e instanceof ApiError
    ? e.message
    : "تعذّر الاتصال بالخادم. حاول مجدداً.";
}
