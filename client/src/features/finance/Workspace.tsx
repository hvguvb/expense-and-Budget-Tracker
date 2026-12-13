import { useState, useEffect, useCallback, useRef } from "react";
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
import { timezone } from "../planning/data";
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
};
export const isFinance = (p: string) =>
  p === "/onboarding" || p === "/reports" || Object.hasOwn(pages, p);
export function Workspace({ path }: { path: string }) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, bump] = useState(0);
  const lock = useRef(false);
  const pendingRefresh = useRef(false);
  const requestNumber = useRef(0);
  const reload = useCallback(async () => {
    const request = ++requestNumber.current;
    let responses;
    try {
      responses = await Promise.all([
        finance<Accounts>(
          "/accounts?" + new URLSearchParams({ timezone: timezone() }),
        ),
        finance<Category[]>("/categories"),
        api("/me", "GET", undefined, true),
      ]);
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
          <a href="/sessions">جلساتي</a>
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
            {props &&
              (path === "/onboarding" ? (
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
