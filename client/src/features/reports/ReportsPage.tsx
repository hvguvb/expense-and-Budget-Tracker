import { firstDayOfWeek } from "../settings/preferences";
import { downloadFinance } from "../../services/auth";
import { useEffect, useState } from "react";
import { friendlyError } from "../../services/auth";
import { currencies, day, finance, type Data } from "../finance/data";
import "./reports.css";

type Row = {
  label: string;
  value: string;
  second?: string;
  href?: string | undefined;
  color?: string | undefined;
};
type Report = {
  from: string;
  to: string;
  currency: string;
  previous: {
    from: string;
    to: string;
    income: string;
    expenses: string;
    net: string;
  };
  changes: {
    income: string | null;
    expenses: string | null;
    net: string | null;
  };
  income: string;
  expenses: string;
  net: string;
  savingsRate: string | null;
  averageDailySpending: string;
  highestExpense: { amount: string; date: string; note: string } | null;
  categorySpending: {
    categoryId: string;
    name: string;
    amount: string;
    color: string;
  }[];
  accountSpending: { accountId: string; name: string; amount: string }[];
  incomeSources: { source: string; amount: string }[];
  weeklySpending: {
    from: string;
    to: string;
    amount: string;
    categories: { categoryId: string; amount: string }[];
  }[];
  dailySpending: { date: string; amount: string }[];
  monthly: { month: string; income: string; expenses: string }[];
  cumulativeSpending: { date: string; amount: string }[];
  budgetVsActual: { month: string; budget: string; actual: string }[];
};
function formatAmount(value: string) {
  return value.replace(
    /^(-?\d+)(\.\d+)?$/,
    (_, integer: string, fraction: string | undefined) =>
      integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (fraction ?? ""),
  );
}
type Range = "daily" | "weekly" | "monthly" | "yearly" | "custom";
function dates(range: Range) {
  const [year, month, date] = day().split("-").map(Number);
  const now = new Date(year!, month! - 1, date!),
    end =
      range === "monthly"
        ? [
            now.getFullYear(),
            String(now.getMonth() + 1).padStart(2, "0"),
            String(
              new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(),
            ).padStart(2, "0"),
          ].join("-")
        : day(),
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === "weekly")
    start.setDate(
      start.getDate() - ((start.getDay() - firstDayOfWeek + 7) % 7),
    );
  if (range === "monthly") start.setDate(1);
  if (range === "yearly") {
    start.setMonth(0);
    start.setDate(1);
  }
  const from = [
    start.getFullYear(),
    String(start.getMonth() + 1).padStart(2, "0"),
    String(start.getDate()).padStart(2, "0"),
  ].join("-");
  return { from, to: end };
}
function Chart({
  title,
  description,
  rows,
  currency,
  second,
  mode,
  empty,
}: {
  title: string;
  description: string;
  rows: Row[];
  currency: string;
  second?: string;
  mode?: "line" | "category";
  empty?: string;
}) {
  const [detail, setDetail] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = mode === "line" ? 62 : 12;
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pages - 1);
  const visible = rows.slice(
    currentPage * pageSize,
    (currentPage + 1) * pageSize,
  );
  const max = Math.max(
    0,
    ...rows.flatMap((r) => [Number(r.value), Number(r.second ?? 0)]),
  );
  const maxText = rows
    .flatMap((r) => [r.value, r.second ?? "0"])
    .reduce(
      (best, value) => (Number(value) > Number(best) ? value : best),
      "0",
    );
  const firstLabel = second === "المصروفات" ? "الدخل" : "الميزانية";
  const point = (r: Row, i: number) => ({
    x: visible.length === 1 ? 200 : 12 + (i * 376) / (visible.length - 1),
    y: 138 - (Number(r.value) / (max || 1)) * 118,
  });
  return (
    <section className="report-panel report-chart" aria-label={title}>
      <header className="report-chart-head">
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <span className="report-unit">{currency}</span>
      </header>
      {rows.length === 0 ? (
        <p className="report-empty">
          {empty ?? "لا توجد بيانات لعرضها في هذه الفترة."}
        </p>
      ) : mode === "line" ? (
        <div className="report-line-area">
          <div className="report-axis">
            <span dir="ltr">
              {formatAmount(maxText)} {currency}
            </span>
            <span>0</span>
          </div>
          <div className="report-plot">
            <svg
              viewBox="0 0 400 150"
              preserveAspectRatio="none"
              className="report-line"
              aria-label={title}
            >
              <line x1="0" y1="20" x2="400" y2="20" stroke="#e3e8e2" />
              <line x1="0" y1="79" x2="400" y2="79" stroke="#e3e8e2" />
              <line x1="0" y1="138" x2="400" y2="138" stroke="#cad7ce" />
              <polyline
                points={visible
                  .map((r, i) => {
                    const p = point(r, i);
                    return `${p.x},${p.y}`;
                  })
                  .join(" ")}
                fill="none"
                stroke="#25634d"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
              {visible.map((r, i) => {
                const p = point(r, i);
                return (
                  <circle
                    key={i}
                    cx={p.x}
                    cy={p.y}
                    r="4"
                    fill="#25634d"
                    role="button"
                    tabIndex={0}
                    aria-label={`${r.label}: ${formatAmount(r.value)} ${currency}`}
                    onClick={() =>
                      setDetail(
                        `${r.label}: ${formatAmount(r.value)} ${currency}`,
                      )
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setDetail(
                          `${r.label}: ${formatAmount(r.value)} ${currency}`,
                        );
                      }
                    }}
                  >
                    <title>
                      {r.label}: {formatAmount(r.value)} {currency}
                    </title>
                  </circle>
                );
              })}
            </svg>
            <div className="report-date-axis" dir="ltr">
              <span>{visible[0]?.label}</span>
              <span className="report-middle-date">
                {visible.length > 2
                  ? visible[Math.floor((visible.length - 1) / 2)]?.label
                  : ""}
              </span>
              <span>{visible.at(-1)?.label}</span>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="report-legend">
            {second ? (
              <>
                <span>
                  <i className="income-key" />
                  {firstLabel}
                </span>
                <span>
                  <i className="expense-key" />
                  {second}
                </span>
              </>
            ) : (
              <span>المبالغ مرتبة حسب الإنفاق</span>
            )}
          </div>
          <div className="report-bars">
            {visible.map((r, i) => (
              <div className="report-bar-row" key={i}>
                <div className="report-row-heading">
                  {r.href ? (
                    <a href={r.href}>{r.label}</a>
                  ) : (
                    <strong>{r.label}</strong>
                  )}
                  {!second && (
                    <b dir="ltr">
                      {formatAmount(r.value)} {currency}
                    </b>
                  )}
                </div>
                <div className="report-tracks">
                  <div className="report-track">
                    <span
                      style={{
                        width: `${(Number(r.value) / (max || 1)) * 100}%`,
                        background:
                          mode === "category"
                            ? r.color || "#527d68"
                            : "#25634d",
                      }}
                    />
                  </div>
                  {r.second !== undefined && (
                    <div className="report-track">
                      <span
                        className="secondary"
                        style={{
                          width: `${(Number(r.second) / (max || 1)) * 100}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
                {second && (
                  <div className="report-row-values" dir="ltr">
                    <span>
                      {firstLabel}: {formatAmount(r.value)}
                    </span>
                    <span>
                      {second}: {formatAmount(r.second ?? "")}
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="report-scale" dir="ltr">
            <span>0</span>
            <span>
              {formatAmount(maxText)} {currency}
            </span>
          </div>
        </>
      )}
      {detail && (
        <p className="report-point-detail" role="status">
          {detail}
        </p>
      )}
      {pages > 1 && (
        <div className="report-pagination">
          <button
            type="button"
            disabled={currentPage === 0}
            onClick={() => {
              setDetail("");
              setPage(currentPage - 1);
            }}
          >
            السابق
          </button>
          <span>
            الصفحة {currentPage + 1} من {pages}
          </span>
          <button
            type="button"
            disabled={currentPage >= pages - 1}
            onClick={() => {
              setDetail("");
              setPage(currentPage + 1);
            }}
          >
            التالي
          </button>
        </div>
      )}
      <details className="report-details">
        <summary>عرض البيانات</summary>
        <div className="report-table-wrap">
          <table>
            <caption>
              {title} — {currency}
            </caption>
            <thead>
              <tr>
                <th scope="col">البيان</th>
                <th scope="col">{second ? firstLabel : "المبلغ"}</th>
                {second && <th scope="col">{second}</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => (
                <tr key={i}>
                  <th scope="row">
                    {r.href ? <a href={r.href}>{r.label}</a> : r.label}
                  </th>
                  <td dir="ltr">{formatAmount(r.value)}</td>
                  {second && <td dir="ltr">{formatAmount(r.second ?? "")}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}

export function ReportsPage({
  data,
  revision,
}: {
  data: Data;
  revision: number;
}) {
  const [range, setRange] = useState<Range>("monthly"),
    [period, setPeriod] = useState(() => dates("monthly")),
    [currency, setCurrency] = useState(data.currency),
    [report, setReport] = useState<Report | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const valid = !!period.from && !!period.to && period.from <= period.to;
  const query = new URLSearchParams({ ...period, currency }).toString();
  useEffect(() => {
    if (!valid) {
      setReport(null);
      setError("");
      return;
    }
    let live = true;
    setReport(null);
    setError("");
    finance<Report>("/reports?" + query)
      .then((value) => {
        if (live) setReport(value);
      })
      .catch((e) => {
        if (live) setError(friendlyError(e));
      });
    return () => {
      live = false;
    };
  }, [query, revision, retry, valid]);
  const choose = (value: Range) => {
    setRange(value);
    if (value !== "custom") setPeriod(dates(value));
  };
  const link = (categoryId: string) =>
    "/transactions?" +
    new URLSearchParams({ categoryId, type: "expense", ...period, currency });
  return (
    <div className="planning reports">
      <div className="page-title">
        <div>
          <p className="report-eyebrow">نظرة على أموالك</p>
          <h1>التقارير</h1>
          <p>تابع دخلك ومصروفاتك واتجاهاتها خلال الفترة التي تختارها.</p>
        </div>
      </div>
      <div className="tools">
        <label>
          شهر التقرير PDF
          <input
            type="month"
            value={period.from.slice(0, 7)}
            onChange={(e) => {
              if (e.target.value) {
                const [year, month] = e.target.value.split("-").map(Number);
                const end = new Date(year!, month!, 0).getDate();
                setRange("custom");
                setPeriod({
                  from: e.target.value + "-01",
                  to: e.target.value + "-" + String(end).padStart(2, "0"),
                });
              }
            }}
          />
        </label>
        <button
          onClick={async () => {
            try {
              await downloadFinance(
                "/exports/monthly?" +
                  new URLSearchParams({
                    month: period.from.slice(0, 7),
                    currency,
                  }),
                "monthly-report.pdf",
              );
            } catch (e) {
              setError(friendlyError(e));
            }
          }}
          disabled={!valid}
        >
          تنزيل التقرير الشهري PDF
        </button>
      </div>
      <section className="report-controls" aria-label="خيارات التقرير">
        <label>
          الفترة
          <select
            value={range}
            onChange={(e) => choose(e.target.value as Range)}
          >
            <option value="daily">اليوم</option>
            <option value="weekly">هذا الأسبوع</option>
            <option value="monthly">هذا الشهر</option>
            <option value="yearly">هذه السنة</option>
            <option value="custom">فترة مخصصة</option>
          </select>
        </label>
        <label>
          من
          <input
            type="date"
            value={period.from}
            onChange={(e) => {
              setRange("custom");
              setPeriod({ ...period, from: e.target.value });
            }}
          />
        </label>
        <label>
          إلى
          <input
            type="date"
            value={period.to}
            onChange={(e) => {
              setRange("custom");
              setPeriod({ ...period, to: e.target.value });
            }}
          />
        </label>
        <label>
          العملة
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          >
            {currencies.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </section>
      {!valid && (
        <p role="alert">
          اختر تاريخ بداية ونهاية صحيحين، على أن تكون البداية قبل النهاية.
        </p>
      )}
      {error && (
        <p role="alert">
          {error}{" "}
          <button onClick={() => setRetry(retry + 1)}>إعادة المحاولة</button>
        </p>
      )}
      {valid && !report && !error && <p role="status">جارٍ تحميل التقرير…</p>}
      {report && (
        <>
          <div className="report-period">
            {report.from} — {report.to} · {currency}
          </div>
          <div className="report-stats">
            {[
              ["الدخل", report.income],
              ["المصروفات", report.expenses],
              ["الصافي", report.net],
            ].map(([label, value]) => (
              <article key={label}>
                <h2>{label}</h2>
                <strong dir="ltr">
                  {formatAmount(value ?? "")} <small>{currency}</small>
                </strong>
              </article>
            ))}
          </div>
          <div className="report-grid">
            <Chart
              title="الإنفاق حسب التصنيف"
              description="اختر تصنيفاً لعرض معاملاته في الفترة المحددة."
              mode="category"
              currency={currency}
              rows={report.categorySpending.map((r) => ({
                label: r.name,
                value: r.amount,
                color: r.color,
                href: r.categoryId ? link(r.categoryId) : undefined,
              }))}
            />
            <Chart
              title="الإنفاق اليومي"
              description="تطور المصروفات يوماً بيوم خلال الفترة."
              mode="line"
              currency={currency}
              rows={report.dailySpending.map((r) => ({
                label: r.date,
                value: r.amount,
              }))}
            />
            <Chart
              title="الدخل والمصروفات الشهرية"
              description="مقارنة التدفقات المسجلة في كل شهر من الفترة."
              currency={currency}
              second="المصروفات"
              rows={report.monthly.map((r) => ({
                label: r.month,
                value: r.income,
                second: r.expenses,
              }))}
            />
            <Chart
              title="الميزانية والمصروف الفعلي"
              description="مقارنة الميزانية بالمصروف للأشهر الكاملة ذات الميزانية المحفوظة."
              currency={currency}
              second="الفعلي"
              empty="لا توجد ميزانية محفوظة لشهر كامل ضمن الفترة. اختر شهراً كاملاً وأضف ميزانية لعرض المقارنة."
              rows={report.budgetVsActual.map((r) => ({
                label: r.month,
                value: r.budget,
                second: r.actual,
              }))}
            />
          </div>
          <details className="report-panel report-extra">
            <summary>المقارنة والتفاصيل الإضافية</summary>
            <div className="report-extra-stats">
              <p>
                معدل الادخار{" "}
                <strong>
                  {report.savingsRate === null
                    ? "غير متاح"
                    : report.savingsRate + "%"}
                </strong>
              </p>
              <p>
                متوسط الإنفاق اليومي{" "}
                <strong dir="ltr">
                  {formatAmount(report.averageDailySpending)} {currency}
                </strong>
              </p>
              <p>
                أعلى مصروف{" "}
                <strong dir="ltr">
                  {report.highestExpense
                    ? formatAmount(report.highestExpense.amount) +
                      " " +
                      currency +
                      " · " +
                      report.highestExpense.date
                    : "لا يوجد"}
                </strong>
              </p>
            </div>
            <h2>مقارنة بالفترة السابقة</h2>
            <p>
              <bdi dir="ltr">
                {report.previous.from} — {report.previous.to}
              </bdi>
            </p>
            <div className="report-comparison">
              {[
                [
                  "الدخل",
                  report.income,
                  report.previous.income,
                  report.changes.income,
                ],
                [
                  "المصروفات",
                  report.expenses,
                  report.previous.expenses,
                  report.changes.expenses,
                ],
                ["الصافي", report.net, report.previous.net, report.changes.net],
              ].map(([label, current, previous, change]) => (
                <div key={label ?? ""}>
                  <strong>{label}</strong>
                  <span>
                    التغير: {change === null ? "غير متاح" : change + "%"}
                  </span>
                  <span>
                    الحالية:{" "}
                    <bdi>
                      {formatAmount(current ?? "")} {currency}
                    </bdi>
                  </span>
                  <span>
                    السابقة:{" "}
                    <bdi>
                      {formatAmount(previous ?? "")} {currency}
                    </bdi>
                  </span>
                </div>
              ))}
            </div>
          </details>
          <p>
            تُعرض الميزانية للأشهر الكاملة فقط. المبالغ لكل عملة مستقلة
            والتحويلات مستبعدة.
          </p>
        </>
      )}
    </div>
  );
}
