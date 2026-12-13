import { useEffect, useRef, useState } from "react";
import { friendlyError } from "../../services/auth";
import { CategoryOptions, Choices, Modal, Money } from "../finance/Common";
import {
  currencies,
  day,
  finance,
  sources,
  type Actions,
  type Data,
} from "../finance/data";
import { timezone } from "../planning/data";
import "./recurring.css";

type Frequency = "daily" | "weekly" | "monthly" | "yearly";
type Rule = {
  id: string;
  type: "income" | "expense";
  amount: string;
  currency: string;
  categoryId: string;
  accountId: string | null;
  source: keyof typeof sources | null;
  note: string;
  frequency: Frequency;
  startDate: string;
  endDate: string | null;
  timezone: string;
  nextRunDate: string | null;
  status: "active" | "paused" | "cancelled" | "completed";
  blocked: string | null;
  version: number;
};
const frequencyLabels: Record<Frequency, string> = {
  daily: "يومياً",
  weekly: "أسبوعياً",
  monthly: "شهرياً",
  yearly: "سنوياً",
};
const stateLabels: Record<Rule["status"], string> = {
  active: "نشطة",
  paused: "متوقفة مؤقتاً",
  cancelled: "ملغاة",
  completed: "مكتملة",
};
function RuleEditor({
  data,
  busy,
  run,
  initial,
  close,
  refresh,
}: Actions & { initial: Rule | null; close: () => void; refresh: () => void }) {
  const [type, setType] = useState<Rule["type"]>(initial?.type ?? "expense");
  const [currency, setCurrency] = useState(initial?.currency ?? data.currency);
  const attempt = useRef({ body: "", key: "" });
  const [saveError, setSaveError] = useState(false);
  const [account, setAccount] = useState(() =>
    initial?.accountId &&
    data.accounts.items.some((a) => a.id === initial.accountId && !a.isArchived)
      ? initial.accountId
      : "",
  );
  const [startDate, setStartDate] = useState(initial?.startDate ?? day());
  const [category, setCategory] = useState(() =>
    initial &&
    data.categories.some((c) => c._id === initial.categoryId && !c.isArchived)
      ? initial.categoryId
      : "",
  );
  const [source, setSource] = useState<keyof typeof sources>(
    initial?.source ?? "salary",
  );
  const cats = data.categories.filter((c) => c.type === type && !c.isArchived);
  const selectedCategory =
    cats.find((c) => c._id === category) ?? (initial ? undefined : cats[0]);
  const accounts = data.accounts.items.filter(
    (a) => a.currency === currency && !a.isArchived,
  );
  return (
    <Modal
      title={initial ? "تعديل المعاملة المتكررة" : "إضافة معاملة متكررة"}
      close={close}
      busy={busy}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          const fields = Object.fromEntries(new FormData(event.currentTarget));
          const body = {
            type,
            currency,
            amount: String(fields.amount),
            categoryId: String(fields.categoryId),
            accountId: fields.accountId || null,
            note: String(fields.note || ""),
            frequency: String(fields.frequency),
            startDate: String(fields.startDate),
            endDate: fields.endDate || null,
            timezone: initial?.timezone ?? timezone(),
            ...(type === "income" ? { source } : {}),
          };
          const json = JSON.stringify(body);
          if (attempt.current.body !== json)
            attempt.current = { body: json, key: crypto.randomUUID() };
          setSaveError(false);
          if (
            await run(
              () =>
                initial
                  ? finance(`/recurring/${initial.id}`, "PUT", {
                      version: initial.version,
                      data: body,
                    })
                  : finance("/recurring", "POST", body, attempt.current.key),
              initial
                ? "تم تحديث المعاملة المتكررة."
                : "أُضيفت المعاملة المتكررة.",
            )
          )
            close();
          else {
            setSaveError(true);
            refresh();
          }
        }}
      >
        <p className="recurring-form-note">
          تُسجّل المعاملة تلقائياً عند حلول موعدها. تبقى المعاملات المسجلة سابقاً
          كما هي عند تعديل الجدول.
        </p>
        {initial && (
          <p className="recurring-form-note">
            التعديل يغيّر المواعيد المستقبلية فقط. المواعيد السابقة التي لم تُسجّل،
            بما فيها المواعيد المتعثرة، لن تُعاد معالجتها.
          </p>
        )}
        {saveError && (
          <p role="alert">
            تعذّر الحفظ. إذا تغيّر الجدول في نافذة أخرى، أغلق النموذج وأعد فتحه
            للحصول على أحدث نسخة.
          </p>
        )}
        <div className="two">
          <label>
            النوع
            <select
              value={type}
              onChange={(e) => {
                setType(e.target.value as Rule["type"]);
                setCategory("");
              }}
            >
              <option value="expense">مصروف</option>
              <option value="income">دخل</option>
            </select>
          </label>
          <label>
            التكرار
            <select
              name="frequency"
              defaultValue={initial?.frequency ?? "monthly"}
            >
              <Choices options={frequencyLabels} />
            </select>
          </label>
        </div>
        <div className="two">
          <label>
            المبلغ
            <input
              name="amount"
              dir="ltr"
              inputMode="decimal"
              required
              maxLength={40}
              defaultValue={initial?.amount}
              placeholder="0"
            />
          </label>
          <label>
            العملة
            <select
              value={currency}
              onChange={(e) => {
                setCurrency(e.target.value);
                setAccount("");
              }}
            >
              <Choices
                options={Object.fromEntries(currencies.map((c) => [c, c]))}
              />
            </select>
          </label>
        </div>
        <label>
          التصنيف
          <select
            name="categoryId"
            required
            value={selectedCategory?._id ?? ""}
            onChange={(e) => {
              setCategory(e.target.value);
              const selected = cats.find((c) => c._id === e.target.value);
              if (type === "income" && selected?.isDefault) {
                const match = Object.entries(sources).find(
                  ([, label]) => label === selected.nameArabic,
                );
                if (match) setSource(match[0] as keyof typeof sources);
              }
            }}
          >
            <option value="" disabled>
              اختر التصنيف
            </option>
            <CategoryOptions list={cats} />
          </select>
        </label>
        {type === "income" && (
          <label>
            مصدر الدخل
            <select
              value={source}
              onChange={(e) => {
                const next = e.target.value as keyof typeof sources;
                setSource(next);
                const match = cats.find(
                  (c) => c.isDefault && c.nameArabic === sources[next],
                );
                if (selectedCategory?.isDefault && match)
                  setCategory(match._id);
              }}
            >
              <Choices options={sources} />
            </select>
          </label>
        )}
        <label>
          الحساب
          <select
            key={currency}
            name="accountId"
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            required={!!initial}
          >
            <option value="" disabled={!!initial}>
              {initial ? "اختر حساباً نشطاً" : "الحساب الرئيسي للعملة"}
            </option>
            {accounts.map((a) => (
              <option value={a.id} key={a.id}>
                {a.name}
                {a.isArchived ? " (مؤرشف)" : ""} · {currency}
              </option>
            ))}
          </select>
        </label>
        <div className="two">
          <label>
            تاريخ البداية
            <input
              type="date"
              name="startDate"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </label>
          <label>
            تاريخ النهاية (اختياري)
            <input
              type="date"
              name="endDate"
              defaultValue={initial?.endDate ?? ""}
            />
          </label>
        </div>
        {!initial && startDate && startDate < day() && (
          <p className="recurring-blocked" role="status">
            تاريخ البداية في الماضي؛ ستُسجّل المعاملات المستحقة منذ هذا التاريخ
            تلقائياً عند المعالجة.
          </p>
        )}
        <label>
          ملاحظة (اختياري)
          <textarea
            name="note"
            maxLength={500}
            defaultValue={initial?.note ?? ""}
          />
        </label>
        <p className="recurring-form-note">
          يشمل تاريخ النهاية اليوم المحدد. في الأشهر الأقصر يُستخدم آخر يوم متاح،
          ثم يعود الجدول إلى يومه الأصلي.
        </p>
        <button disabled={busy} aria-busy={busy}>
          حفظ الجدول
        </button>
      </form>
    </Modal>
  );
}
export function RecurringPage({
  data,
  busy,
  run,
  revision,
}: Actions & { revision: number }) {
  const [items, setItems] = useState<Rule[] | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0),
    [editor, setEditor] = useState<Rule | "new" | null>(null);
  useEffect(() => {
    let live = true;
    setError("");
    finance<{ items: Rule[] }>("/recurring")
      .then((result) => {
        if (live) setItems(result.items);
      })
      .catch((e) => {
        if (live) setError(friendlyError(e));
      });
    return () => {
      live = false;
    };
  }, [revision, retry]);
  const action = (item: Rule, name: "pause" | "resume" | "cancel") => {
    const labels = { pause: "إيقاف مؤقت", resume: "استئناف", cancel: "إلغاء" };
    const questions = {
      pause: "إيقاف هذا الجدول مؤقتاً؟ لن تُسجّل مواعيده أثناء التوقف.",
      resume: "استئناف الجدول؟ لن تُسجّل المواعيد التي فاتت أثناء التوقف.",
      cancel: "إلغاء هذا الجدول؟ لن تُحذف المعاملات التي سُجّلت سابقاً.",
    };
    if (!confirm(questions[name])) return;
    void run(
      () =>
        finance(`/recurring/${item.id}/${name}`, "POST", {
          version: item.version,
        }),
      `تم ${labels[name]} الجدول.`,
    ).then((ok) => {
      if (!ok) setRetry((value) => value + 1);
    });
  };
  return (
    <div className="recurring">
      <div className="page-title recurring-title">
        <div>
          <p className="recurring-eyebrow">نظّم دفترك تلقائياً</p>
          <h1>المعاملات المتكررة</h1>
          <p>جدول دخلك ومصروفاتك المتكررة وتابع موعد تسجيلها القادم.</p>
        </div>
        <button onClick={() => setEditor("new")}>إضافة معاملة متكررة</button>
      </div>
      <div className="recurring-intro">
        <div>
          <strong>تسجيل في موعده</strong>
          <p>
            تُسجّل المعاملات المستحقة تلقائياً. يمكنك إيقاف الجدول مؤقتاً أو إلغاءه
            في أي وقت.
          </p>
        </div>
        <button
          className="quiet"
          disabled={busy}
          onClick={() =>
            void run(
              () => finance("/recurring/process", "POST", {}),
              "تم تسجيل المعاملات المستحقة المتاحة.",
            )
          }
        >
          تسجيل المستحقات الآن
        </button>
      </div>
      {error && (
        <p role="alert">
          {error}{" "}
          <button className="quiet" onClick={() => setRetry(retry + 1)}>
            إعادة المحاولة
          </button>
        </p>
      )}
      {!items && !error && <p role="status">جارٍ تحميل الجداول…</p>}
      {items && !items.length && (
        <div className="recurring-empty">
          <strong>لا توجد معاملات متكررة بعد</strong>
          <p>أضف راتباً أو فاتورة لتتابع موعدها القادم هنا.</p>
        </div>
      )}
      <div className="recurring-grid">
        {items?.map((item) => (
          <article className="recurring-card" key={item.id}>
            <div className="recurring-card-top">
              <span className={`recurring-status ${item.status}`}>
                {stateLabels[item.status]}
              </span>
              <span>
                {item.type === "income" ? "دخل" : "مصروف"} ·{" "}
                {frequencyLabels[item.frequency]}
              </span>
            </div>
            <h2>
              {item.note ||
                data.categories.find((c) => c._id === item.categoryId)
                  ?.nameArabic ||
                "معاملة متكررة"}
            </h2>
            <Money amount={item.amount} currency={item.currency} />
            <div className="recurring-meta">
              <span>
                التصنيف{" "}
                <strong>
                  {data.categories.find((c) => c._id === item.categoryId)
                    ?.nameArabic ?? "غير متاح"}
                </strong>
              </span>
              <span>
                الحساب{" "}
                <strong>
                  {data.accounts.items.find((a) => a.id === item.accountId)
                    ?.name ?? (item.accountId ? "غير متاح" : "الرئيسي")}
                </strong>
              </span>
              <span>
                الموعد القادم{" "}
                <strong>
                  <bdi>
                    {item.status === "active" ? (item.nextRunDate ?? "—") : "—"}
                  </bdi>
                </strong>
              </span>
              <span>
                ينتهي في{" "}
                <strong>
                  <bdi>{item.endDate ?? "بدون نهاية"}</bdi>
                </strong>
              </span>
            </div>
            {item.blocked && (
              <p className="recurring-blocked" role="status">
                تعذّر التسجيل. تحقق من الحساب والتصنيف ثم عدّل الجدول.
              </p>
            )}
            {(item.status === "active" || item.status === "paused") && (
              <div className="recurring-actions">
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() => setEditor(item)}
                >
                  تعديل
                </button>
                {item.status === "active" ? (
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() => action(item, "pause")}
                  >
                    إيقاف مؤقت
                  </button>
                ) : (
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() => action(item, "resume")}
                  >
                    استئناف
                  </button>
                )}
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() => action(item, "cancel")}
                >
                  إلغاء الجدول
                </button>
              </div>
            )}
          </article>
        ))}
      </div>
      {editor && (
        <RuleEditor
          data={data}
          busy={busy}
          run={run}
          initial={editor === "new" ? null : editor}
          close={() => setEditor(null)}
          refresh={() => setRetry((value) => value + 1)}
        />
      )}
    </div>
  );
}
export function UpcomingPayments({
  data,
  currency,
  revision,
}: {
  data: Data;
  currency: string;
  revision: number;
}) {
  const [items, setItems] = useState<Rule[] | null>(null),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setError("");
    finance<{ items: Rule[] }>(
      "/recurring/upcoming?" + new URLSearchParams({ timezone: timezone() }),
    )
      .then((r) => {
        if (live) setItems(r.items);
      })
      .catch((e) => {
        if (live) setError(friendlyError(e));
      });
    return () => {
      live = false;
    };
  }, [revision]);
  const visible = items
    ?.filter((item) => item.currency === currency)
    .sort((a, b) => (a.nextRunDate ?? "").localeCompare(b.nextRunDate ?? ""));
  return (
    <section className="plan-panel upcoming" aria-label="المعاملات القادمة">
      <div className="pair">
        <div>
          <h2>المعاملات القادمة</h2>
          <small>خلال 30 يوماً · {currency}</small>
        </div>
        <a href="/recurring">إدارة الجداول ←</a>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !items ? (
        <p role="status">جارٍ تحميل المواعيد…</p>
      ) : !visible?.length ? (
        <p className="upcoming-empty">لا توجد معاملات قادمة بهذه العملة.</p>
      ) : (
        <ul>
          {visible.map((item) => (
            <li key={item.id}>
              <div>
                <strong>
                  {item.note ||
                    data.categories.find((c) => c._id === item.categoryId)
                      ?.nameArabic ||
                    "معاملة متكررة"}
                </strong>
                <small>
                  {item.type === "income" ? "دخل" : "مصروف"} ·{" "}
                  {frequencyLabels[item.frequency]}
                </small>
                {item.blocked && (
                  <small className="upcoming-blocked">
                    تعذّر التسجيل؛ راجع الجدول.
                  </small>
                )}
              </div>
              <div>
                <Money amount={item.amount} currency={item.currency} />
                <small>
                  <bdi>{item.nextRunDate}</bdi>
                </small>
              </div>
            </li>
          ))}
        </ul>
      )}
      <small>المواعيد القادمة لا تُضاف إلى الرصيد قبل تسجيلها.</small>
    </section>
  );
}
