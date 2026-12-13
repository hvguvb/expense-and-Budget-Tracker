import { useEffect, useState } from "react";
import { friendlyError } from "../../services/auth";
import { Money } from "../finance/Common";
import { EntryEditor } from "../finance/EntryEditor";
import { currencies, day, finance, type Actions } from "../finance/data";
import { BudgetEditor } from "./BudgetEditor";
import { BudgetList, Warnings } from "./BudgetList";
import { Overview } from "./Overview";
import { CurrencyBalances } from "./CurrencyBalances";
import { SavingsInsight } from "../goals/GoalsPage";
import { UpcomingPayments } from "../recurring/RecurringPage";
import { HistoryPage } from "../finance/HistoryPage";
import { currentMonth, months, timezone, type Summary } from "./data";

type Props = Actions & { budgets: boolean; revision: number };
function periodKey(userId?: string) {
  return userId ? "tracker-period-" + userId : null;
}
function initialPeriod(preferred: string, userId?: string) {
  let remembered = new URLSearchParams();
  try {
    const key = periodKey(userId);
    if (key) remembered = new URLSearchParams(localStorage.getItem(key) ?? "");
  } catch {
    /* Use the account preference when browser storage is unavailable. */
  }
  const search = new URLSearchParams(location.search);
  const month = search.get("month") ?? remembered.get("month") ?? "",
    currency = search.get("currency") ?? remembered.get("currency") ?? "";
  return {
    month:
      /^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(month) && month <= currentMonth()
        ? month
        : currentMonth(),
    currency: currencies.includes(currency) ? currency : preferred,
  };
}
export function PlanningPage(props: Props) {
  const { data, budgets, revision, busy, run } = props;
  const [period, setPeriod] = useState(() =>
    initialPeriod(data.currency, data.userId),
  );
  const { month, currency } = period;
  const [report, show] = useState<Summary | null>(null),
    [error, setError] = useState(""),
    [retry, refresh] = useState(0);
  const [modal, open] = useState<"budget" | "entry" | null>(null);
  const [futureNotice, setFutureNotice] = useState(false);
  const query = new URLSearchParams({
    month,
    currency,
    timezone: timezone(),
  }).toString();
  useEffect(() => {
    try {
      const key = periodKey(data.userId);
      if (key)
        localStorage.setItem(
          key,
          new URLSearchParams({ month, currency }).toString(),
        );
    } catch {
      /* The URL still preserves the selection for the current page. */
    }
  }, [month, currency, data.userId]);
  useEffect(() => {
    let live = true;
    setError("");
    finance<Summary>("/dashboard?" + query)
      .then((result) => {
        if (live) show(result);
      })
      .catch((e) => {
        if (live) setError(friendlyError(e));
      });
    return () => {
      live = false;
    };
  }, [query, revision, retry]);
  const now = currentMonth(),
    thisYear = Number(now.slice(0, 4));
  const year = Number(month.slice(0, 4));
  const years = Array.from({ length: thisYear - 1899 }, (_, i) => thisYear - i);
  if (year < 1900) years.push(year);
  function choose(value: typeof period) {
    setPeriod(value);
    history.replaceState(
      null,
      "",
      location.pathname + "?" + new URLSearchParams(value),
    );
  }
  function saved(entry: { currency: string; date: string }) {
    setFutureNotice(entry.date > day());
    choose({
      currency: entry.currency,
      month:
        entry.date.slice(0, 7) > currentMonth()
          ? currentMonth()
          : entry.date.slice(0, 7),
    });
  }
  const r =
    report?.currency === currency && report.month === month ? report : null;
  const budget = r?.budget;
  const params = "?month=" + month + "&currency=" + currency;
  return (
    <div className="planning">
      <div className="page-title">
        <h1>{budgets ? "ميزانية الشهر" : "لوحة التحكم"}</h1>
        <div className="period">
          <select
            aria-label="الشهر"
            value={month.slice(-2)}
            onChange={(e) =>
              choose({ currency, month: year + "-" + e.target.value })
            }
          >
            {months.map((m, i) => {
              const v = String(i + 1).padStart(2, "0");
              return (
                <option value={v} disabled={year + "-" + v > now} key={m}>
                  {m}
                </option>
              );
            })}
          </select>
          <select
            aria-label="السنة"
            value={year}
            onChange={(e) => {
              const selected = e.target.value + month.slice(4);
              choose({ currency, month: selected > now ? now : selected });
            }}
          >
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          <select
            aria-label="عملة العرض"
            value={currency}
            onChange={(e) => choose({ month, currency: e.target.value })}
          >
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>
      {futureNotice && (
        <p role="status">
          حُفظت المعاملة بتاريخ مستقبلي، وستظهر في الملخص عند حلول تاريخها.
        </p>
      )}
      {error ? (
        <p role="alert">
          {error}{" "}
          <button className="quiet" onClick={() => refresh(retry + 1)}>
            إعادة المحاولة
          </button>
        </p>
      ) : (
        !r && (
          <div className="plan-loading" role="status">
            جارٍ تحميل الملخص…
          </div>
        )
      )}
      {r && budget && (
        <>
          {r.demo && (
            <div className="warning pair">
              <strong>يحتوي الدفتر على بيانات تجريبية</strong>
              <button
                className="quiet"
                disabled={busy}
                onClick={() => {
                  if (confirm("حذف جميع المعاملات التجريبية ونسخها؟"))
                    void run(
                      () => finance("/demo", "DELETE"),
                      "حُذفت البيانات التجريبية.",
                    );
                }}
              >
                حذف البيانات التجريبية
              </button>
            </div>
          )}
          {!budgets && (
            <>
              <CurrencyBalances
                report={r}
                busy={busy}
                choose={(value) => choose({ month, currency: value })}
              />
              {data.onboarding === "optional" && (
                <a className="setup-link" href="/onboarding">
                  إعداد الدفتر
                </a>
              )}
              {!r.hasActivity && (
                <div className="empty-period">
                  <strong>
                    {r.empty
                      ? "دفترك جاهز. أضف أول معاملة لتبدأ."
                      : "لا يوجد دخل أو مصروف بهذه العملة في الفترة المحددة."}
                  </strong>
                  {r.empty && r.current && (
                    <button
                      className="text-action"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () =>
                            finance("/demo", "POST", {
                              currency,
                              timezone: timezone(),
                            }),
                          "أُضيفت معاملات تجريبية قابلة للحذف.",
                        )
                      }
                    >
                      تجربة بيانات تجريبية
                    </button>
                  )}
                </div>
              )}
              <Overview
                report={r}
                categories={data.categories}
                add={() => open("entry")}
              />
              <Warnings report={r} categories={data.categories} />
              <SavingsInsight currency={currency} revision={revision} />
              <UpcomingPayments
                data={data}
                currency={currency}
                revision={revision}
              />
            </>
          )}
          <section className="plan-panel budget-panel">
            <div className="pair">
              <h2>{budgets ? "توزيع الميزانية" : "ميزانية الشهر"}</h2>
              {budgets || !budget.items.length ? (
                <button className="quiet" onClick={() => open("budget")}>
                  {budget.revision ? "تعديل الميزانية" : "إنشاء ميزانية"}
                </button>
              ) : (
                <a href={"/budgets" + params}>إدارة الميزانية ←</a>
              )}
            </div>
            {budget.remaining === null ? (
              <p>
                لم تُحدّد ميزانية لهذا الشهر. اختر نسباً من دخلك أو مبالغ ثابتة
                للتصنيفات.
              </p>
            ) : (
              <>
                <div className="budget-summary">
                  <span>
                    إجمالي الميزانية{" "}
                    <Money amount={budget.total} currency={currency} />
                  </span>
                  <span>
                    المتبقي بعد جميع المصروفات{" "}
                    <Money amount={budget.remaining} currency={currency} />
                  </span>
                </div>
                {budgets && budget.inherited && (
                  <p>تُطبّق نسب آخر خطة تلقائية على دخل هذا الشهر.</p>
                )}
                {budgets && budget.carryForward && (
                  <p>ترحيل المبالغ غير المستخدمة مفعّل للشهر التالي.</p>
                )}
                <BudgetList
                  report={r}
                  categories={data.categories}
                  compact={!budgets}
                />
                {budgets && (
                  <small>
                    تقدير نهاية الشهر مبني على متوسط الإنفاق اليومي حتى الآن.
                    هذه تقديرات تنظيمية وليست نصيحة مالية متخصصة.
                  </small>
                )}
              </>
            )}
          </section>
          {!budgets && (
            <section className="dashboard-history" aria-label="إدارة المعاملات">
              <HistoryPage
                key={currency + month}
                {...props}
                data={{ ...data, currency }}
                scope=""
                period={{ currency, from: month + "-01", to: r.end }}
                onSaved={saved}
              />
            </section>
          )}
          {budgets && (
            <a href={"/dashboard" + params}>العودة إلى لوحة التحكم</a>
          )}
          {modal === "budget" && (
            <BudgetEditor {...props} report={r} close={() => open(null)} />
          )}
          {modal === "entry" && (
            <EntryEditor
              {...props}
              data={{ ...data, currency }}
              kind="expense"
              defaultDate={r.end}
              onSaved={saved}
              close={() => open(null)}
            />
          )}
        </>
      )}
    </div>
  );
}
