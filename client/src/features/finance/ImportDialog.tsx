import { useRef, useState } from "react";
import { finance, type Actions } from "./data";
import { friendlyError } from "../../services/auth";
import { Modal } from "./Common";

const fields: Record<string, string> = {
  type: "النوع",
  amount: "المبلغ",
  currency: "العملة",
  date: "التاريخ",
  categoryId: "معرّف التصنيف",
  accountId: "معرّف الحساب",
  source: "مصدر الدخل",
  note: "الملاحظة",
  fromAccountId: "من حساب",
  toAccountId: "إلى حساب",
};
type Row = { row: number; status: string; message?: string; data?: unknown };
type Preview = {
  headers: string[];
  rows: Row[];
  summary: { valid: number; duplicate: number; error: number };
};
type Result = {
  imported: number;
  skipped: number;
  errors: number;
  rows: Row[];
};
// Parse the first CSV record, including quoted commas and escaped quotes.
export function csvHeaders(csv: string): string[] {
  const result: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = csv.charCodeAt(0) === 0xfeff ? 1 : 0; i < csv.length; i++) {
    const ch = csv[i];
    if (ch === '"') {
      if (quoted && csv[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (ch === "," && !quoted) {
      result.push(field);
      field = "";
    } else if ((ch === "\n" || ch === "\r") && !quoted) break;
    else field += ch;
  }
  result.push(field);
  return result;
}
export function ImportDialog({
  close,
  busy,
  run,
  data,
}: Actions & { close: () => void }) {
  const [csv, setCsv] = useState("");
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const attempt = useRef({ body: "", key: "" });
  const headers = csv ? csvHeaders(csv) : [];
  const body = { csv, mapping };
  const invalidate = () => {
    setPreview(null);
    setResult(null);
    setError("");
  };
  return (
    <Modal title="استيراد CSV" close={close} busy={busy || loading}>
      <p>
        اختر ملفاً برؤوس أعمدة، ثم طابق الأعمدة وراجع النتائج قبل الاستيراد.
        المبالغ نصوص عشرية والتواريخ بصيغة YYYY-MM-DD.
      </p>
      <a
        href={
          "data:text/csv;charset=utf-8," +
          encodeURIComponent(
            "\ufefftype,amount,currency,date,categoryId,accountId,source,note,fromAccountId,toAccountId\nexpense,12.50,USD,2026-01-01,category-id,account-id,,مثال,,\n",
          )
        }
        download="transactions-sample.csv"
      >
        تنزيل ملف نموذجي
      </a>
      <details>
        <summary>معرّفات التصنيفات والحسابات</summary>
        <ul>
          {data.categories
            .filter((c) => !c.isArchived)
            .map((c) => (
              <li key={c._id}>
                {c.nameArabic} ({c.type}): <bdi>{c._id}</bdi>
              </li>
            ))}
        </ul>
        <ul>
          {data.accounts.items
            .filter((a) => !a.isArchived)
            .map((a) => (
              <li key={a.id}>
                {a.name} ({a.currency}): <bdi>{a.id}</bdi>
              </li>
            ))}
        </ul>
      </details>
      <label>
        ملف CSV
        <input
          type="file"
          accept=".csv,text/csv"
          disabled={busy || loading}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            invalidate();
            if (!file) {
              setCsv("");
              return;
            }
            try {
              const text = await file.text();
              setCsv(text);
              const h = csvHeaders(text);
              const next: Record<string, number> = {};
              Object.keys(fields).forEach((f) => {
                const i = h.findIndex((v) => v.trim() === f);
                if (i >= 0) next[f] = i;
              });
              setMapping(next);
            } catch {
              setError("تعذّرت قراءة الملف.");
            }
          }}
        />
      </label>
      {!!headers.length && (
        <fieldset disabled={busy || loading}>
          <legend>مطابقة الأعمدة</legend>
          <div className="import-mapping">
            {Object.entries(fields).map(([field, label]) => (
              <label key={field}>
                {label}
                <select
                  value={mapping[field] ?? ""}
                  onChange={(e) => {
                    const next = { ...mapping };
                    if (e.target.value === "") delete next[field];
                    else next[field] = Number(e.target.value);
                    setMapping(next);
                    invalidate();
                  }}
                >
                  <option value="">غير مستخدم</option>
                  {headers.map((h, i) => (
                    <option key={i} value={i}>
                      {h || `عمود ${i + 1}`}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="tools">
        <button
          type="button"
          disabled={!csv || busy || loading}
          onClick={async () => {
            setLoading(true);
            setError("");
            setPreview(null);
            setResult(null);
            try {
              setPreview(
                await finance<Preview>("/imports/preview", "POST", body),
              );
            } catch (e) {
              setError(friendlyError(e));
            } finally {
              setLoading(false);
            }
          }}
        >
          معاينة الاستيراد
        </button>
        {preview && (
          <button
            type="button"
            disabled={busy || loading || !preview.summary.valid}
            onClick={async () => {
              const json = JSON.stringify(body);
              if (attempt.current.body !== json)
                attempt.current = { body: json, key: crypto.randomUUID() };
              await run(async () => {
                const value = await finance<Result>(
                  "/imports",
                  "POST",
                  body,
                  attempt.current.key,
                );
                setResult(value);
                setPreview(null);
              }, "اكتمل الاستيراد.");
            }}
          >
            استيراد الصفوف الصالحة
          </button>
        )}
      </div>
      {loading && <p role="status">جارٍ فحص الملف…</p>}
      {preview && (
        <>
          <p role="status">
            صالح: {preview.summary.valid} · مكرر: {preview.summary.duplicate} ·
            أخطاء: {preview.summary.error}
          </p>
          <Rows rows={preview.rows} />
        </>
      )}
      {result && (
        <>
          <p role="status">
            تم استيراد {result.imported} · تم تخطي {result.skipped} · أخطاء{" "}
            {result.errors}
          </p>
          <Rows rows={result.rows} />
        </>
      )}
    </Modal>
  );
}
function Rows({ rows }: { rows: Row[] }) {
  return (
    <div className="table-wrap">
      <table>
        <caption>نتائج صفوف الاستيراد</caption>
        <thead>
          <tr>
            <th>الصف</th>
            <th>الحالة</th>
            <th>التفاصيل</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td>{r.row}</td>
              <td>
                {(
                  {
                    valid: "صالح",
                    duplicate: "مكرر",
                    error: "خطأ",
                    imported: "تم الاستيراد",
                    skipped: "تم التخطي",
                  } as Record<string, string>
                )[r.status] ?? r.status}
              </td>
              <td>
                {r.message ??
                  (r.data
                    ? Object.entries(r.data as Record<string, unknown>)
                        .filter(([, value]) => value !== null && value !== "")
                        .map(
                          ([key, value]) =>
                            `${fields[key] ?? key}: ${String(value)}`,
                        )
                        .join(" · ")
                    : "—")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
