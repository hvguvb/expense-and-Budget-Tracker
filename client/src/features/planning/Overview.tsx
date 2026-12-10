import { Money, Tag } from "../finance/Common";
import type { Category } from "../finance/data";
import type { Summary } from "./data";
export function Overview({
  report: r,
  categories,
  add,
}: {
  report: Summary;
  categories: Category[];
  add: () => void;
}) {
  const money = (amount: string) => (
    <Money amount={amount} currency={r.currency} />
  );
  const top = categories.find((c) => c._id === r.highest?.categoryId);
  return (
    <>
      <div className="overview-grid">
        <section className="balance-panel">
          <div className="card-art" aria-hidden="true">
            <div />
            <i />
          </div>
          <h2>{r.current ? "الرصيد الحالي" : "رصيد نهاية الشهر"}</h2>
          <div className="big-money">{money(r.balance)}</div>
          <p>
            إجمالي الدخل ناقص المصروفات حتى <bdi>{r.end}</bdi>
          </p>
          <button onClick={add}>+ إضافة معاملة</button>
        </section>
        <section className="plan-panel income-panel">
          <h2>دخل الشهر</h2>
          <div className="big-money">{money(r.income)}</div>
          <div className="pair">
            <span>الراتب</span>
            {money(r.salary)}
          </div>
          <div className="pair">
            <span>دخل إضافي</span>
            {money(r.additional)}
          </div>
        </section>
      </div>
      <section className="metrics" aria-label="مصروفات الشهر والادخار">
        <div>
          <h3>{r.current ? "مصروفات اليوم" : "مصروفات آخر يوم"}</h3>
          {money(r.day)}
        </div>
        <div>
          <h3>{r.current ? "مصروفات الأسبوع" : "مصروفات آخر أسبوع"}</h3>
          {money(r.week)}
          <small>
            من <bdi>{r.weekStart}</bdi>
          </small>
        </div>
        <div>
          <h3>مصروفات الشهر</h3>
          {money(r.expenses)}
          <small>
            {r.change === null ? (
              "لا توجد مصروفات سابقة للمقارنة"
            ) : (
              <>
                <bdi>{r.change}٪</bdi> مقارنة بالشهر السابق
              </>
            )}
          </small>
        </div>
        <div>
          <h3>صافي الادخار</h3>
          {money(r.savings)}
          <small>
            {r.savingsRate === null ? (
              "لا يوجد دخل لحساب النسبة"
            ) : (
              <>
                <bdi>{r.savingsRate}٪</bdi> من الدخل
              </>
            )}
          </small>
        </div>
      </section>
      <section className="plan-panel insights">
        <h2>نظرة على الإنفاق</h2>
        {r.highest ? (
          <div className="pair">
            <span>
              الأعلى إنفاقاً <Tag c={top} />
            </span>
            {money(r.highest.amount)}
          </div>
        ) : (
          <p>لا توجد مصروفات لهذا الشهر.</p>
        )}
        {r.insights.map((text) => (
          <p key={text}>{text}</p>
        ))}
        {r.change !== null && (
          <p>
            إنفاق الشهر الماضي حتى <bdi>{r.comparisonEnd}</bdi> كان{" "}
            {money(r.previousExpenses)}.
          </p>
        )}
        <small>هذه تقديرات تنظيمية وليست نصيحة مالية متخصصة.</small>
      </section>
    </>
  );
}
