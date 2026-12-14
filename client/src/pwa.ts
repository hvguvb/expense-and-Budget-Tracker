export function registerServiceWorker() {
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  if (
    "serviceWorker" in navigator &&
    window.isSecureContext &&
    (import.meta.env.PROD || local)
  ) {
    window.addEventListener("load", () => {
      void navigator.serviceWorker.register("/sw.js").catch(() => {
        // The application remains usable when service workers are unavailable.
      });
    });
  }
}
