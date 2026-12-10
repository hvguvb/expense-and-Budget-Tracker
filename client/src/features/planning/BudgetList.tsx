import { Money, Tag } from "../finance/Common";
import type { Category } from "../finance/data";
import type { Summary } from "./data";

interface Props {
  report: Summary;
  categories: Category[];
  compact?: boolean;
}
export function BudgetList({ report, categories, compact = false }: Props) {
  const { budget, currency } = report;
  const byId = new Map(categories.map((c) => [c._id, c]));
  const money = (amount: string) => (
    <Money amount={amount} currency={currency} />
  );
  return (
    <div className={"budget-rows" + (compact ? " compact" : "")}>
      {budget.items.map((item) => {
        const c = byId.get(item.categoryId);
        const used = item.used === null ? "—" : item.used + "٪";
        return (
          <article className="budget-row" key={item.categoryId}>
            <div className="budget-label">
              <strong>
                <Tag c={c} />
                {c?.isArchived && " (مؤرشف)"}
              </strong>
              <span>
                <bdi>{used}</bdi>
              </span>
            </div>
            <div className="gauge" aria-hidden="true">
              <div
                style={{
                  width: item.used === null ? "0%" : item.used + "%",
                  background: c?.color,
                }}
              />
            </div>
            <div className="budget-facts">
              <span>المصروف {money(item.spent)}</span>
              <span>الميزانية {money(item.amount)}</span>
              {!compact && (
                <>
                  <span>المتبقي {money(item.remaining)}</span>
                  <span>
                    {report.current ? "تقدير نهاية الشهر" : "نهاية الشهر"}{" "}
                    {money(item.projected)}
                  </span>
                  {item.hasCarry && (
                    <span>من الشهر السابق {money(item.carry)}</span>
                  )}
                  {item.percent > 0 && <span>حصة الدخل {item.percent}٪</span>}
                </>
              )}
            </div>
            {!compact &&
              item.warnings.map((w) => (
                <p className="warning" key={w}>
                  {w}
                </p>
              ))}
          </article>
        );
      })}
    </div>
  );
}
export function Warnings({ report, categories }: Props) {
  const warnings = report.budget.items.filter((row) => row.warnings.length);
  if (!warnings.length) return null;
  return (
    <section aria-label="تنبيهات الميزانية" className="warning-grid">
      {warnings.map((row) => (
        <article key={row.categoryId} className="warning">
          <strong>
            <Tag c={categories.find((c) => c._id === row.categoryId)} />
          </strong>
          {row.warnings.map((text) => (
            <div key={text}>{text}</div>
          ))}
        </article>
      ))}
    </section>
  );
}
