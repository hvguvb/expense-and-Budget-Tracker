import { useEffect, useRef, useState } from "react";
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
  const generation = useRef(0);
  const revoking = useRef(false);
  useEffect(() => {
    let live = true;
    const refresh = () => {
      if (revoking.current || document.visibilityState === "hidden") return;
      const request = ++generation.current;
      void api("/sessions", "GET", undefined, true)
        .then((data) => {
          if (live && request === generation.current) {
            setRows(data);
            setError("");
          }
        })
        .catch((e) => {
          if (!live || request !== generation.current) return;
          if (e instanceof ApiError && e.status === 401)
            location.replace("/login");
          else setError(friendlyError(e));
        })
        .finally(() => {
          if (live && request === generation.current) setBusy(false);
        });
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      live = false;
      generation.current++;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  async function revoke(path: string, exit: boolean) {
    if (
      busy ||
      revoking.current ||
      !window.confirm("هل تريد إنهاء الجلسات المحددة؟")
    )
      return;
    revoking.current = true;
    generation.current++;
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
      revoking.current = false;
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
