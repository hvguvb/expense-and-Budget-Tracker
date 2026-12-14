import { useState, useEffect, useCallback, useRef } from "react";
import { ThemeToggle } from "../../theme";
import { api, friendlyError } from "../../services/auth";
import {
  finance,
  type Accounts,
  type Category,
  type Data,
  type Run,
} from "./data";
import { Feedback } from "./feedback";
import { AccountsPage } from "./AccountsPage";
import { CategoriesPage } from "./CategoriesPage";
import { HistoryPage } from "./HistoryPage";
import "./workspace.css";
import { GoalsPage, DebtsPage } from "../goals/GoalsPage";
import { RecurringPage } from "../recurring/RecurringPage";
import { ReportsPage } from "../reports/ReportsPage";
import { PlanningPage } from "../planning/PlanningPage";
import { Onboarding } from "../planning/Onboarding";
import "../planning/planning.css";
import {
  SettingsPage,
  NotificationsPage,
  useSettings,
  type NotificationList,
  type Settings,
} from "../settings/SettingsPage";
const pages = {
  "/dashboard": "لوحة التحكم",
  "/budgets": "الميزانيات",
  "/goals": "الأهداف",
  "/debts": "الديون",
  "/charts": "الرسوم البيانية",
  "/transactions": "المعاملات",
  "/recurring": "المتكررة",
  "/income": "الدخل",
  "/accounts": "الحسابات",
  "/transfers": "التحويلات",
  "/categories": "التصنيفات",
  "/settings": "الإعدادات",
  "/notifications": "التنبيهات",
};
export const isFinance = (p: string) =>
  p === "/onboarding" || p === "/reports" || Object.hasOwn(pages, p);
export function Workspace({ path }: { path: string }) {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, bump] = useState(0);
  const [settings, setSettings, settingsLoading] = useSettings(data?.userId);
  const [notificationError, setNotificationError] = useState("");
  const [notificationState, setNotificationState] = useState<{
    owner?: string;
    list: NotificationList;
  }>({ list: { notifications: [], unreadCount: 0 } });
  const notificationOwner = useRef(data?.userId);
  notificationOwner.current = data?.userId;
  const notifications =
    notificationState.owner === data?.userId
      ? notificationState.list
      : { notifications: [], unreadCount: 0 };
  const refreshNotifications = useCallback(async () => {
    const owner = data?.userId;
    const list = await finance<NotificationList>("/notifications");
    if (owner && owner === notificationOwner.current)
      setNotificationState({ owner, list });
  }, [data?.userId]);
  useEffect(() => {
    const owner = data?.userId;
    if (!owner) return;
    let active = true;
    void finance<NotificationList>("/notifications/sync", "POST", {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
      .then((list) => {
        if (active && owner === notificationOwner.current) {
          setNotificationState({ owner, list });
          setNotificationError("");
        }
      })
      .catch(() => {
        if (active)
          setNotificationError(
            "تعذّر تحديث التنبيهات. أعد تحميل الصفحة للمحاولة مجدداً.",
          );
      });
    return () => {
      active = false;
    };
  }, [data?.userId, revision]);
  const lock = useRef(false);
  const pendingRefresh = useRef(false);
  const requestNumber = useRef(0);
  const reload = useCallback(async () => {
    const request = ++requestNumber.current;
    let responses;
    try {
      const me = await api("/me", "GET", undefined, true);
      const preferences = await finance<Settings>("/settings");
      const [accounts, categories] = await Promise.all([
        finance<Accounts>(
          "/accounts?" +
            new URLSearchParams({
              timezone:
                preferences.timezone ||
                Intl.DateTimeFormat().resolvedOptions().timeZone,
            }),
        ),
        finance<Category[]>("/categories"),
      ]);
      responses = [accounts, categories, me] as const;
    } catch (error) {
      if (request !== requestNumber.current) return;
      throw error;
    }
    if (request !== requestNumber.current) return;
    const [accounts, categories, me] = responses;
    if (path === "/dashboard" && me.onboarding === "pending") {
      location.replace("/onboarding");
      return;
    }
    setData({
      userId: me.id,
      accounts,
      categories,
      currency: me.preferredCurrency,
      onboarding: me.onboarding,
    });
    bump((r) => r + 1);
  }, [path]);
  const start = useCallback(async () => {
    setError("");
    try {
      await finance("/finance/init", "POST", {});
      await reload();
    } catch (e) {
      setError(friendlyError(e));
    }
  }, [reload]);
  useEffect(() => {
    void start();
    return () => {
      requestNumber.current++;
    };
  }, [start]);
  useEffect(() => {
    if (!data?.userId) return;
    const key = "tracker-change-" + data.userId;
    const refresh = () => {
      if (lock.current) {
        pendingRefresh.current = true;
        return;
      }
      void reload().catch((e) => setError(friendlyError(e)));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) refresh();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", refresh);
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [data?.userId, reload]);
  const run: Run = async (op, message) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await op();
      if (data?.userId) {
        try {
          localStorage.setItem(
            "tracker-change-" + data.userId,
            crypto.randomUUID(),
          );
        } catch {
          // Other tabs also refresh when they regain focus.
        }
      }
      setNotice(message ?? "تم الحفظ.");
      try {
        await reload();
      } catch (e) {
        setError(friendlyError(e));
      }
      return true;
    } catch (e) {
      setError(friendlyError(e));
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
      if (pendingRefresh.current) {
        pendingRefresh.current = false;
        void reload().catch((e) => setError(friendlyError(e)));
      }
    }
  };
  const props = data ? { data, busy, run } : null;
  return (
    <Feedback.Provider value={error}>
      <div className="finance">
        <header className="masthead">
          <a href="/dashboard" className="brand">
            <span className="book" aria-hidden="true" />
            دفتر الميزانية
          </a>
          <div className="header-links">
            <ThemeToggle />
            <a
              href="/notifications"
              aria-label={`التنبيهات، ${notifications.unreadCount} غير مقروء`}
            >
              🔔 <span aria-hidden="true">{notifications.unreadCount}</span>
            </a>
            <a href="/sessions">جلساتي</a>
          </div>
        </header>
        <div
          className={path === "/onboarding" ? "setup-layout" : "ledger-layout"}
        >
          {path !== "/onboarding" && (
            <nav className="ledger-nav" aria-label="دفتر الميزانية">
              {Object.entries(pages).map(([p, n]) => (
                <a
                  href={p}
                  key={p}
                  aria-current={path === p ? "page" : undefined}
                >
                  {n}
                </a>
              ))}
            </nav>
          )}
          <main className="ledger-content" key={data?.userId ?? "pending"}>
            {!online && (
              <p role="status" className="offline-notice">
                أنت غير متصل بالإنترنت. لا يمكن حفظ التغييرات الآن، ولن تُرسل
                تلقائياً لاحقاً.
              </p>
            )}
            {error && (
              <p role="alert">
                {error}{" "}
                <button className="quiet" onClick={() => void start()}>
                  إعادة تحميل البيانات
                </button>
              </p>
            )}
            {notice && <p role="status">{notice}</p>}
            {!data && !error && <p role="status">جارٍ فتح الدفتر…</p>}
            {props && settingsLoading && (
              <p role="status">جارٍ تحميل التفضيلات…</p>
            )}
            {props &&
              !settingsLoading &&
              (path === "/settings" ? (
                settings ? (
                  <SettingsPage
                    userId={data!.userId}
                    accounts={data!.accounts.items}
                    settings={settings}
                    onSaved={(s) => {
                      if (
                        data?.userId &&
                        settings?.preferredCurrency !== s.preferredCurrency
                      ) {
                        try {
                          const key = "tracker-period-" + data.userId;
                          const period = new URLSearchParams(
                            localStorage.getItem(key) ?? "",
                          );
                          period.set("currency", s.preferredCurrency);
                          localStorage.setItem(key, period.toString());
                        } catch {
                          /* Storage is optional. */
                        }
                      }
                      setSettings(s);
                      void reload().catch((e) => setError(friendlyError(e)));
                    }}
                  />
                ) : (
                  <p role="alert">
                    تعذّر تحميل الإعدادات. أعد تحميل الصفحة للمحاولة مجدداً.
                  </p>
                )
              ) : path === "/notifications" ? (
                <>
                  {notificationError && <p role="alert">{notificationError}</p>}
                  <NotificationsPage
                    list={notifications}
                    refresh={refreshNotifications}
                  />
                </>
              ) : path === "/onboarding" ? (
                <Onboarding {...props} />
              ) : path === "/dashboard" || path === "/budgets" ? (
                <PlanningPage
                  {...props}
                  revision={revision}
                  budgets={path === "/budgets"}
                />
              ) : path === "/reports" || path === "/charts" ? (
                <ReportsPage data={props.data} revision={revision} />
              ) : path === "/recurring" ? (
                <RecurringPage {...props} revision={revision} />
              ) : path === "/goals" ? (
                <GoalsPage {...props} revision={revision} />
              ) : path === "/debts" ? (
                <DebtsPage {...props} revision={revision} />
              ) : path === "/accounts" ? (
                <AccountsPage {...props} />
              ) : path === "/categories" ? (
                <CategoriesPage {...props} />
              ) : (
                <HistoryPage
                  {...props}
                  revision={revision}
                  scope={
                    path === "/income"
                      ? "income"
                      : path === "/transfers"
                        ? "transfer"
                        : ""
                  }
                />
              ))}
          </main>
        </div>
      </div>
    </Feedback.Provider>
  );
}
