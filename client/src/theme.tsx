import { useSyncExternalStore } from "react";

export type ThemePreference = "light" | "dark" | "system";
const key = "tracker-theme";
const event = "tracker-theme-change";
let unavailableStoragePreference: ThemePreference = "system";

export function getThemePreference(): ThemePreference {
  try {
    const value = localStorage.getItem(key);
    if (value === "light" || value === "dark") return value;
  } catch {
    return unavailableStoragePreference;
  }
  return "system";
}

function resolveTheme(preference: ThemePreference): "light" | "dark" {
  return preference === "system"
    ? window.matchMedia?.("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light"
    : preference;
}

function applyTheme() {
  const theme = resolveTheme(getThemePreference());
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  window.dispatchEvent(new Event(event));
}

export function setThemePreference(preference: ThemePreference) {
  try {
    if (preference === "system") localStorage.removeItem(key);
    else localStorage.setItem(key, preference);
  } catch {
    /* Still apply the choice for this page. */
    unavailableStoragePreference = preference;
    const theme = resolveTheme(preference);
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    window.dispatchEvent(new Event(event));
    return;
  }
  applyTheme();
}

export function initializeTheme() {
  applyTheme();
  window
    .matchMedia?.("(prefers-color-scheme: dark)")
    .addEventListener?.("change", () => {
      if (getThemePreference() === "system") applyTheme();
    });
  window.addEventListener("storage", (e) => {
    if (e.key === key || e.key === null) applyTheme();
  });
}

function subscribe(callback: () => void) {
  window.addEventListener(event, callback);
  return () => window.removeEventListener(event, callback);
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, () =>
    document.documentElement.dataset.theme === "dark" ? "dark" : "light",
  );
  const dark = theme === "dark";
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={dark ? "تفعيل المظهر الفاتح" : "تفعيل المظهر الداكن"}
      aria-pressed={dark}
      onClick={() => setThemePreference(dark ? "light" : "dark")}
    >
      <span aria-hidden="true">{dark ? "☀" : "☾"}</span>
    </button>
  );
}
