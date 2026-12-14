import { useEffect, useState } from "react";
import { finance, currencies, type Account } from "../finance/data";
import { friendlyError } from "../../services/auth";
import "./settings.css";
import { PrivacySection } from "./PrivacySection";
import { setPreferences } from "./preferences";
import { timezone } from "../planning/data";
import { getThemePreference, setThemePreference } from "../../theme";

export type Settings = {
  name: string;
  email: string;
  emailVerified: boolean;
  preferredCurrency: string;
  firstDayOfWeek: number;
  defaultAccountId: string | null;
  theme: "light" | "dark" | "system";
  timezone: string | null;
  notifications: Record<"budget" | "debt" | "recurring" | "savings", boolean>;
  budget: { carryForward: boolean };
};
export type NotificationItem = {
  id: string;
  type: string;
  title: string;
  message: string;
  createdAt: string;
  read: boolean;
};
export type NotificationList = {
  notifications: NotificationItem[];
  unreadCount: number;
};
export function applySettings(settings: Settings) {
  setPreferences(settings);
  window.dispatchEvent(
    new CustomEvent("tracker-settings", { detail: settings }),
  );
}
const weekdays = [
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];
const notificationLabels = {
  budget: "الميزانيات",
  debt: "الديون",
  recurring: "المعاملات المتكررة",
  savings: "الادخار",
};
export function SettingsPage({
  accounts,
  settings,
  onSaved,
  userId,
}: {
  userId?: string | undefined;
  accounts: Account[];
  settings: Settings;
  onSaved: (s: Settings) => void;
}) {
  const [draft, setDraft] = useState(() => ({
      ...settings,
      theme: getThemePreference(),
    })),
    [themeChanged, setThemeChanged] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  useEffect(() => {
    const syncTheme = () => {
      setDraft((current) => ({ ...current, theme: getThemePreference() }));
      setThemeChanged(false);
    };
    window.addEventListener("tracker-theme-change", syncTheme);
    return () => window.removeEventListener("tracker-theme-change", syncTheme);
  }, []);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const changes: Record<string, unknown> = {};
      for (const key of [
        "name",
        "preferredCurrency",
        "firstDayOfWeek",
        "defaultAccountId",
        "timezone",
      ] as const)
        if (draft[key] !== settings[key]) changes[key] = draft[key];
      if (themeChanged && draft.theme !== settings.theme)
        changes.theme = draft.theme;
      const notificationChanges = Object.fromEntries(
        Object.entries(draft.notifications).filter(
          ([key, value]) =>
            settings.notifications[key as keyof Settings["notifications"]] !==
            value,
        ),
      );
      if (Object.keys(notificationChanges).length)
        changes.notifications = notificationChanges;
      if (draft.budget.carryForward !== settings.budget.carryForward)
        changes.budget = draft.budget;
      const result = await finance<Settings>("/settings", "PATCH", changes);
      if (themeChanged) setThemePreference(draft.theme);
      setDraft({ ...result, theme: getThemePreference() });
      setThemeChanged(false);
      onSaved(result);
      setSaved(true);
    } catch (err) {
      setError(friendlyError(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="page-title">
        <div>
          <h1>الإعدادات</h1>
          <p>خصّص دفتر ميزانيتك وتفضيلات التنبيهات.</p>
        </div>
      </div>
      <form className="settings-form" onSubmit={save}>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">تم حفظ الإعدادات.</p>}
        <fieldset>
          <legend>الملف الشخصي</legend>
          <label>
            الاسم
            <input
              value={draft.name}
              required
              maxLength={100}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label>
            البريد الإلكتروني
            <input
              type="email"
              value={draft.email}
              readOnly
              aria-describedby="email-help"
            />
          </label>
          <small id="email-help">البريد الإلكتروني للعرض فقط.</small>
        </fieldset>
        <fieldset>
          <legend>التفضيلات</legend>
          <label>
            العملة المفضلة
            <select
              value={draft.preferredCurrency}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  preferredCurrency: e.target.value,
                  defaultAccountId:
                    accounts.find(
                      (a) =>
                        !a.isArchived &&
                        a.currency === e.target.value &&
                        a.isDefault,
                    )?.id ?? null,
                })
              }
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            أول يوم في الأسبوع
            <select
              value={draft.firstDayOfWeek}
              onChange={(e) =>
                setDraft({ ...draft, firstDayOfWeek: Number(e.target.value) })
              }
            >
              {weekdays.map((d, i) => (
                <option key={d} value={i}>
                  {d}
                </option>
              ))}
            </select>
          </label>
          <label>
            الحساب الافتراضي
            <select
              value={draft.defaultAccountId ?? ""}
              onChange={(e) =>
                setDraft({ ...draft, defaultAccountId: e.target.value || null })
              }
            >
              <option value="">استخدام الحساب الافتراضي للعملة</option>
              {accounts
                .filter(
                  (a) =>
                    !a.isArchived && a.currency === draft.preferredCurrency,
                )
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
            </select>
          </label>
          <label>
            المظهر
            <select
              value={draft.theme}
              onChange={(e) => {
                setThemeChanged(true);
                setDraft({
                  ...draft,
                  theme: e.target.value as Settings["theme"],
                });
              }}
            >
              <option value="light">فاتح</option>
              <option value="dark">داكن</option>
              <option value="system">حسب الجهاز</option>
            </select>
          </label>
          <label>
            المنطقة الزمنية
            <input
              value={draft.timezone ?? ""}
              placeholder={Intl.DateTimeFormat().resolvedOptions().timeZone}
              onChange={(e) =>
                setDraft({ ...draft, timezone: e.target.value || null })
              }
              aria-describedby="timezone-help"
            />
          </label>
          <small id="timezone-help">
            استخدم اسم منطقة زمنية مثل Asia/Damascus، أو اتركها فارغة لاستخدام
            إعداد الجهاز.
          </small>
        </fieldset>
        <fieldset>
          <legend>التنبيهات داخل التطبيق</legend>
          {Object.entries(notificationLabels).map(([key, label]) => (
            <label className="check" key={key}>
              <input
                type="checkbox"
                checked={
                  draft.notifications[key as keyof Settings["notifications"]]
                }
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    notifications: {
                      ...draft.notifications,
                      [key]: e.target.checked,
                    },
                  })
                }
              />
              {label}
            </label>
          ))}
          <p>
            تظهر هذه التنبيهات داخل التطبيق. إشعارات المتصفح والبريد الإلكتروني
            غير مفعّلة.
          </p>
        </fieldset>
        <fieldset>
          <legend>الميزانية</legend>
          <label className="check">
            <input
              type="checkbox"
              checked={draft.budget.carryForward}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  budget: { ...draft.budget, carryForward: e.target.checked },
                })
              }
            />
            ترحيل المتبقي افتراضياً للميزانيات الجديدة
          </label>
        </fieldset>
        <details>
          <summary>تثبيت التطبيق</summary>
          <p>
            من قائمة المتصفح اختر «تثبيت التطبيق» أو «إضافة إلى الشاشة
            الرئيسية». على iPhone أو iPad، افتح قائمة المشاركة في Safari ثم اختر
            «إضافة إلى الشاشة الرئيسية».
          </p>
        </details>
        <button disabled={busy}>{busy ? "جارٍ الحفظ…" : "حفظ الإعدادات"}</button>
      </form>
      {userId && <PrivacySection userId={userId} />}
    </>
  );
}
export function NotificationsPage({
  list,
  refresh,
}: {
  list: NotificationList;
  refresh: () => Promise<void>;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState("");
  async function toggle(item: NotificationItem) {
    setBusy(item.id);
    setError("");
    try {
      await finance(`/notifications/${encodeURIComponent(item.id)}`, "PATCH", {
        read: !item.read,
      });
      await refresh();
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <div className="page-title">
        <div>
          <h1>التنبيهات</h1>
          <p>{list.unreadCount} غير مقروء</p>
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {list.notifications.length ? (
        <ul className="notification-list">
          {list.notifications.map((item) => (
            <li key={item.id}>
              <div>
                <strong>{item.title}</strong>{" "}
                <span>{item.read ? "مقروء" : "غير مقروء"}</span>
                <p>{item.message}</p>
                <time dateTime={item.createdAt}>
                  {new Date(item.createdAt).toLocaleString("ar", {
                    timeZone: timezone(),
                  })}
                </time>
              </div>
              <button
                className="quiet"
                disabled={!!busy}
                onClick={() => void toggle(item)}
              >
                {item.read ? "تحديد كغير مقروء" : "تحديد كمقروء"}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">لا توجد تنبيهات حالياً.</p>
      )}
    </>
  );
}
export function useSettings(userId?: string) {
  const [state, setState] = useState<{
    owner?: string | undefined;
    settings: Settings | null;
    loading: boolean;
  }>({ settings: null, loading: true });
  useEffect(() => {
    let active = true;
    setState({ owner: userId, settings: null, loading: true });
    if (!userId)
      return () => {
        active = false;
      };
    void finance<Settings>("/settings")
      .then((s) => {
        if (active) {
          setState({ owner: userId, settings: s, loading: false });
          applySettings(s);
        }
      })
      .catch(() => {
        if (active) setState({ owner: userId, settings: null, loading: false });
      });
    return () => {
      active = false;
    };
  }, [userId]);
  const current = state.owner === userId ? state.settings : null;
  return [
    current,
    (s: Settings) => {
      setState({ owner: userId, settings: s, loading: false });
      applySettings(s);
    },
    state.owner !== userId || state.loading,
  ] as const;
}
