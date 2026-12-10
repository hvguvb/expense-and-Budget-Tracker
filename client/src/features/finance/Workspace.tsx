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
import { PlanningPage } from "../planning/PlanningPage";
import { Onboarding } from "../planning/Onboarding";
import "../planning/planning.css";
const pages = {
  "/dashboard": "لوحة التحكم",
  "/budgets": "الميزانيات",
  "/transactions": "المعاملات",
  "/income": "الدخل",
  "/accounts": "الحسابات",
  "/transfers": "التحويلات",
  "/categories": "التصنيفات",
};
export const isFinance = (p: string) =>
  p === "/onboarding" || Object.hasOwn(pages, p);
export function Workspace({ path }: { path: string }) {
  const [data, setData] = useState<Data | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, bump] = useState(0);
  const lock = useRef(false);
  const reload = useCallback(async () => {
    const [accounts, categories, me] = await Promise.all([
      finance<Accounts>("/accounts"),
      finance<Category[]>("/categories"),
      api("/me", "GET", undefined, true),
    ]);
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
  }, [start]);
  const run: Run = async (op, message) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await op();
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
          <main className="ledger-content">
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
