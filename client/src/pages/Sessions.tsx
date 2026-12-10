import { useEffect, useState } from "react";
import { api, ApiError, friendlyError } from "../services/auth";
interface Session {
  id: string;
  current: boolean;
  userAgent: string;
  ipAddress: string;
  lastUsedAt: string;
}
export function Sessions() {
  const [rows, setRows] = useState<Session[]>([]),
    [busy, setBusy] = useState(true),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    api("/sessions", "GET", undefined, true)
      .then((data) => {
        if (live) setRows(data);
      })
      .catch((e) => {
        if (!live) return;
        if (e instanceof ApiError && e.status === 401)
          location.replace("/login");
        else setError(friendlyError(e));
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, []);
  async function revoke(path: string, exit: boolean) {
    if (busy || !window.confirm("هل تريد إنهاء الجلسات المحددة؟")) return;
    setBusy(true);
    setError("");
    try {
      await api(
        path,
        path.startsWith("/sessions/") ? "DELETE" : "POST",
        undefined,
        true,
      );
      if (exit) {
        location.replace("/login");
        return;
      }
      setRows(await api("/sessions", "GET", undefined, true));
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main>
      <h1>الجلسات النشطة</h1>
      <a href="/transactions">العودة إلى المعاملات</a>
      {busy && <p role="status">جارٍ التحميل…</p>}
      {error && <p role="alert">{error}</p>}
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <strong>{r.current ? "جلستك الحالية" : "جلسة أخرى"}</strong>
            <p dir="auto">{r.userAgent}</p>
            <p>
              عنوان الاتصال <bdi>{r.ipAddress}</bdi>
            </p>
            <p>آخر استخدام {new Date(r.lastUsedAt).toLocaleString("ar")}</p>
            <button
              disabled={busy}
              onClick={() =>
                revoke(r.current ? "/logout" : "/sessions/" + r.id, r.current)
              }
            >
              إنهاء الجلسة
            </button>
          </li>
        ))}
      </ul>
      {rows.length > 0 && (
        <button disabled={busy} onClick={() => revoke("/logout-all", true)}>
          إنهاء جميع الجلسات
        </button>
      )}
    </main>
  );
}
