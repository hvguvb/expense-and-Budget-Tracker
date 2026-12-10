import { type Data, currencies, types } from "./data";
import { CategoryOptions, Choices } from "./Common";
export type Filter = {
  q: string;
  type: string;
  categoryId: string;
  accountId: string;
  currency: string;
  from: string;
  to: string;
  min: string;
  max: string;
  sort: string;
  direction: string;
};
export function initialFilters(): Filter {
  const url = new URLSearchParams(location.search);
  return {
    q: "",
    type: "",
    categoryId: url.get("categoryId") ?? "",
    accountId: url.get("accountId") ?? "",
    currency: "",
    from: "",
    to: "",
    min: "",
    max: "",
    sort: "date",
    direction: "desc",
  };
}
export function HistoryFilters({
  data,
  filter: f,
  change,
  scope,
}: {
  data: Data;
  filter: Filter;
  change: (f: Filter) => void;
  scope: string;
}) {
  const put = (key: keyof Filter, value: string) => {
    const next = { ...f, [key]: value };
    if (key === "type") next.categoryId = "";
    if ((next.min || next.max || next.sort === "amount") && !next.currency)
      next.currency = data.currency;
    change(next);
  };
  return (
    <div className="filters">
      <div className="filter-main">
        <label>
          البحث
          <input
            type="search"
            placeholder="ابحث بالملاحظة أو مصدر الدخل"
            value={f.q}
            onChange={(e) => put("q", e.target.value)}
          />
        </label>
        {!scope && (
          <label>
            نوع المعاملة
            <select
              value={f.type}
              onChange={(e) => put("type", e.target.value)}
            >
              <option value="">الكل</option>
              <Choices options={types} />
            </select>
          </label>
        )}
      </div>
      <details>
        <summary>التصفية والترتيب</summary>
        <div className="filter-grid">
          <label>
            التصنيف
            <select
              value={f.categoryId}
              onChange={(e) => put("categoryId", e.target.value)}
            >
              <option value="">الكل</option>
              <CategoryOptions
                list={data.categories.filter(
                  (c) => !(scope || f.type) || c.type === (scope || f.type),
                )}
              />
            </select>
          </label>
          <label>
            الحساب
            <select
              value={f.accountId}
              onChange={(e) => put("accountId", e.target.value)}
            >
              <option value="">الكل</option>
              {data.accounts.items.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.currency}
                </option>
              ))}
            </select>
          </label>
          <label>
            من تاريخ
            <input
              type="date"
              value={f.from}
              onChange={(e) => put("from", e.target.value)}
            />
          </label>
          <label>
            إلى تاريخ
            <input
              type="date"
              value={f.to}
              onChange={(e) => put("to", e.target.value)}
            />
          </label>
          <label>
            العملة
            <select
              value={f.currency}
              onChange={(e) => put("currency", e.target.value)}
            >
              <option value="">كل العملات</option>
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            أقل مبلغ
            <input
              dir="ltr"
              inputMode="decimal"
              value={f.min}
              onChange={(e) => put("min", e.target.value)}
            />
          </label>
          <label>
            أعلى مبلغ
            <input
              dir="ltr"
              inputMode="decimal"
              value={f.max}
              onChange={(e) => put("max", e.target.value)}
            />
          </label>
          <label>
            ترتيب حسب
            <select
              value={f.sort}
              onChange={(e) => put("sort", e.target.value)}
            >
              <option value="date">التاريخ</option>
              <option value="amount">المبلغ</option>
            </select>
          </label>
          <label>
            الاتجاه
            <select
              value={f.direction}
              onChange={(e) => put("direction", e.target.value)}
            >
              <option value="desc">تنازلي</option>
              <option value="asc">تصاعدي</option>
            </select>
          </label>
        </div>
      </details>
    </div>
  );
}
