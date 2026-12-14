import { Money, Tag } from "./Common";
import { types, sources, entryAccounts, type Entry, type Data } from "./data";
interface Props {
  title: string;
  items: Entry[];
  checked: string[];
  select: (ids: string[]) => void;
  data: Data;
  open: (id: string) => void;
}
export function EntryTable({
  title,
  items,
  checked,
  select,
  data,
  open,
}: Props) {
  return (
    <div className="table-wrap">
      <table>
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>
              <input
                type="checkbox"
                aria-label="تحديد الصفحة"
                checked={checked.length === items.length}
                onChange={(e) =>
                  select(e.target.checked ? items.map((r) => r.id) : [])
                }
              />
            </th>
            <th>التاريخ</th>
            <th>المعاملة</th>
            <th>التصنيف</th>
            <th>الحساب</th>
            <th>المبلغ</th>
            <th>التفاصيل</th>
          </tr>
        </thead>
        <tbody>
          {items.map((r) => (
            <tr
              key={r.id}
              className={r.isRecurring ? "recurring-row" : undefined}
            >
              <td>
                <input
                  type="checkbox"
                  aria-label={"تحديد " + r.id}
                  checked={checked.includes(r.id)}
                  onChange={(e) =>
                    select(
                      e.target.checked
                        ? [...checked, r.id]
                        : checked.filter((x) => x !== r.id),
                    )
                  }
                />
              </td>
              <td>
                <bdi>{r.date}</bdi>
              </td>
              <td>
                <strong>
                  {r.isRecurring && r.type === "expense"
                    ? "مصاريف-"
                    : types[r.type]}
                </strong>
                {r.isRecurring && (
                  <mark className="recurring-label">متكررة</mark>
                )}
                {r.isDemo && <mark>تجريبي</mark>}
                <small>{r.note || (r.source ? sources[r.source] : "")}</small>
              </td>
              <td>
                <Tag c={data.categories.find((c) => c._id === r.categoryId)} />
              </td>
              <td>{entryAccounts(r, data.accounts.items)}</td>
              <td>
                <Money amount={r.amount} currency={r.currency} />
              </td>
              <td>
                <button className="quiet" onClick={() => open(r.id)}>
                  عرض
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
