import { useEffect, useState } from "react";
export function ServiceStatus() {
  const [message, setMessage] = useState("جارٍ الاتصال بالخادم…");
  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const response = await fetch("/api/v1/health", {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok || (await response.json()).status !== "ok")
          throw new Error();
        if (!controller.signal.aborted) setMessage("الخادم متصل");
      } catch {
        if (!controller.signal.aborted) setMessage("تعذّر الاتصال بالخادم");
      }
    }
    void check();
    return () => controller.abort();
  }, []);
  return <p role="status">{message}</p>;
}
