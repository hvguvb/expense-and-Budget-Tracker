import { ImportDialog } from "./ImportDialog";
import { downloadFinance } from "../../services/auth";
import { Receipt } from "./Receipt";
import { EntryTable } from "./EntryTable";
import { useState, useEffect, useRef } from "react";
import {
  HistoryFilters,
  initialFilters,
  type HistoryPeriod,
} from "./HistoryFilters";
import { Modal, CategoryOptions, Tag, Money } from "./Common";
import { EntryEditor } from "./EntryEditor";
import {
  finance,
  types,
  sources,
  entryAccounts,
  type Actions,
  type Page,
  type Entry,
  type Kind,
} from "./data";
import { friendlyError } from "../../services/auth";
export function HistoryPage(
  props: Actions & {
    scope: "" | Kind;
    revision: number;
    period?: HistoryPeriod;
    onSaved?: (entry: { currency: string; date: string }) => void;
  },
) {
  const { scope, data, revision, busy, run, period } = props;
  const [f, setF] = useState(() => {
      const defaults = initialFilters();
      return period
        ? { ...defaults, ...period, categoryId: "", accountId: "" }
        : defaults;
    }),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(1),
    [result, setResult] = useState<Page | null>(null),
    [error, setError] = useState(""),
    [checked, select] = useState<string[]>([]),
    [edit, setEdit] = useState<Entry | "new" | null>(null),
    [detail, setDetail] = useState<Entry | null>(null),
    [importing, setImporting] = useState(false),
    [bulk, setBulk] = useState<{
      items: { id: string; version: number }[];
      type: Kind;
    } | null>(null);
  const keys = useRef(new Map<string, string>());
  useEffect(() => {
    const timer = setTimeout(() => setQuery(f.q), 300);
    return () => clearTimeout(timer);
  }, [f.q]);
  const params = new URLSearchParams(
    Object.entries({
      ...f,
      ...period,
      type: scope || f.type,
      q: query,
      page: String(page),
    }).filter(([, v]) => !!v),
  ).toString();
  useEffect(() => {
    let live = true;
    setError("");
    setResult(null);
    select([]);
    finance<Page>("/transactions?" + params)
      .then((r) => {
        if (live) {
          if (r.page > 1 && r.page > r.totalPages)
            setPage(Math.max(1, r.totalPages));
          else setResult(r);
        }
      })
      .catch((e) => {
        if (live) setError(friendlyError(e));
      });
    return () => {
      live = false;
    };
  }, [params, revision]);
  const rows = result?.items.filter((r) => checked.includes(r.id)) ?? [];
  const bulkItems = rows.map(({ id, version }) => ({ id, version }));
  const bulkType = rows[0]?.type;
  async function duplicate(row: Entry) {
    const key = keys.current.get(row.id) ?? crypto.randomUUID();
    keys.current.set(row.id, key);
    if (
      await run(
        () =>
          finance("/transactions/" + row.id + "/duplicate", "POST", {}, key),
        "تم نسخ المعاملة.",
      )
    ) {
      keys.current.delete(row.id);
      setDetail(null);
    }
  }
  const title =
    scope === "income"
      ? "الدخل"
      : scope === "transfer"
        ? "التحويلات"
        : "سجل المعاملات";
  return (
    <>
      <div className="page-title">
        {period ? (
          <h2>
            {title} · {period.currency}
          </h2>
        ) : (
          <h1>{title}</h1>
        )}
        {!period && (
          <button onClick={() => setEdit("new")}>
            {scope === "income"
              ? "+ إضافة دخل"
              : scope === "transfer"
                ? "+ إضافة تحويل"
                : "+ إضافة معاملة"}
          </button>
        )}
      </div>
      {!period && (
        <div className="tools">
          {!scope && (
            <button className="quiet" onClick={() => setImporting(true)}>
              استيراد CSV
            </button>
          )}
          <button
            className="quiet"
            disabled={query !== f.q}
            onClick={async () => {
              try {
                const exportParams = new URLSearchParams(params);
                exportParams.delete("page");
                await downloadFinance(
                  "/exports/transactions?" + exportParams,
                  "transactions.csv",
                );
              } catch (e) {
                setError(friendlyError(e));
              }
            }}
          >
            تصدير المعاملات المصفّاة CSV
          </button>
          {!scope && (
            <button
              className="quiet"
              onClick={async () => {
                try {
                  await downloadFinance(
                    "/exports/personal",
                    "personal-data.json",
                  );
                } catch (e) {
                  setError(friendlyError(e));
                }
              }}
            >
              تصدير بياناتي الشخصية JSON
            </button>
          )}
        </div>
      )}
      {importing && (
        <ImportDialog
          data={data}
          busy={busy}
          run={run}
          close={() => setImporting(false)}
        />
      )}
      <HistoryFilters
        data={data}
        scope={scope}
        period={period}
        filter={f}
        change={(value) => {
          setPage(1);
          setF(value);
        }}
      />
      {error && <p role="alert">{error}</p>}
      {!result && !error && <p role="status">جارٍ تحميل المعاملات…</p>}
      {!!rows.length && (
        <div className="tools selection">
          <strong>المحدد: {rows.length}</strong>
          <button
            className="quiet"
            disabled={
              busy ||
              bulkType === "transfer" ||
              rows.some((r) => r.type !== bulkType)
            }
            onClick={() => {
              if (bulkType) setBulk({ items: bulkItems, type: bulkType });
            }}
          >
            تغيير التصنيف
          </button>
          <button
            className="quiet"
            disabled={busy}
            onClick={() => {
              if (confirm("حذف المعاملات المحددة نهائياً؟"))
                void run(
                  () =>
                    finance("/transactions/bulk", "POST", {
                      action: "delete",
                      items: bulkItems,
                    }),
                  "تم الحذف.",
                );
            }}
          >
            حذف المحدد
          </button>
        </div>
      )}
      {result &&
        (result.items.length === 0 ? (
          <div className="empty">
            <h2>
              {Object.values({ ...f, sort: "", direction: "" }).some(Boolean)
                ? "لا توجد معاملات تطابق البحث."
                : "لا توجد معاملات مسجّلة بعد."}
            </h2>
            <button className="quiet" onClick={() => setEdit("new")}>
              إضافة معاملة
            </button>
          </div>
        ) : (
          <>
            <EntryTable
              title={title}
              items={result.items}
              checked={checked}
              select={select}
              data={data}
              open={async (id) => {
                try {
                  setDetail(await finance<Entry>("/transactions/" + id));
                } catch (e) {
                  setError(friendlyError(e));
                }
              }}
            />
            <div className="pager">
              <button
                className="quiet"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                السابق
              </button>
              <span>
                {page} / {result.totalPages} · {result.totalItems} معاملة
              </span>
              <button
                className="quiet"
                disabled={page >= result.totalPages}
                onClick={() => setPage(page + 1)}
              >
                التالي
              </button>
            </div>
          </>
        ))}
      {edit && (
        <EntryEditor
          {...props}
          initial={edit === "new" ? undefined : edit}
          kind={scope || "expense"}
          {...(period ? { defaultDate: period.to } : {})}
          {...(props.onSaved ? { onSaved: props.onSaved } : {})}
          close={() => setEdit(null)}
        />
      )}
      {detail && (
        <Modal
          title="تفاصيل المعاملة"
          close={() => setDetail(null)}
          busy={busy}
        >
          <dl>
            {detail.isDemo && (
              <>
                <dt>البيانات</dt>
                <dd>تجريبية</dd>
              </>
            )}
            <dt>النوع</dt>
            <dd>{types[detail.type]}</dd>
            <dt>المبلغ</dt>
            <dd>
              <Money amount={detail.amount} currency={detail.currency} />
            </dd>
            <dt>التاريخ</dt>
            <dd>{detail.date}</dd>
            <dt>الحساب</dt>
            <dd>{entryAccounts(detail, data.accounts.items)}</dd>
            {detail.categoryId && (
              <>
                <dt>التصنيف</dt>
                <dd>
                  <Tag
                    c={data.categories.find((c) => c._id === detail.categoryId)}
                  />
                </dd>
              </>
            )}
            {detail.source && (
              <>
                <dt>مصدر الدخل</dt>
                <dd>{sources[detail.source]}</dd>
              </>
            )}
            <dt>الملاحظة</dt>
            <dd>{detail.note || "بلا ملاحظة"}</dd>
          </dl>
          {detail.type === "expense" && (
            <Receipt entry={detail} busy={busy} run={run} updated={setDetail} />
          )}
          <div className="tools">
            <button
              disabled={busy}
              onClick={() => {
                setEdit(detail);
                setDetail(null);
              }}
            >
              تعديل
            </button>
            <button
              className="quiet"
              disabled={busy}
              onClick={() => duplicate(detail)}
            >
              نسخ المعاملة
            </button>
            <button
              className="quiet"
              disabled={busy}
              onClick={async () => {
                if (
                  confirm("حذف هذه المعاملة نهائياً؟") &&
                  (await run(
                    () =>
                      finance("/transactions/" + detail.id, "DELETE", {
                        version: detail.version,
                      }),
                    "تم حذف المعاملة.",
                  ))
                )
                  setDetail(null);
              }}
            >
              حذف المعاملة
            </button>
          </div>
        </Modal>
      )}
      {bulk && (
        <Modal title="تغيير التصنيف" close={() => setBulk(null)} busy={busy}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const id = new FormData(e.currentTarget).get("categoryId");
              if (
                confirm("تغيير تصنيف المعاملات المحددة؟") &&
                (await run(() =>
                  finance("/transactions/bulk", "POST", {
                    action: "categorize",
                    items: bulk.items,
                    categoryId: id,
                  }),
                ))
              )
                setBulk(null);
            }}
          >
            <label>
              التصنيف الجديد
              <select name="categoryId" required>
                <CategoryOptions
                  list={data.categories.filter(
                    (c) => c.type === bulk.type && !c.isArchived,
                  )}
                />
              </select>
            </label>
            <button disabled={busy}>حفظ التصنيف</button>
          </form>
        </Modal>
      )}
    </>
  );
}
