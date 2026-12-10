import { useRef, useState } from "react";
import { Choices, CategoryOptions, Modal } from "./Common";
import {
  finance,
  types,
  sources,
  currencies,
  day,
  type Actions,
  type Kind,
  type Entry,
} from "./data";
export function EntryEditor({
  data,
  run,
  busy,
  initial,
  kind,
  close,
}: { initial?: Entry | undefined; kind: Kind; close: () => void } & Actions) {
  const [type, setType] = useState<Kind>(initial?.type ?? kind),
    [currency, setCurrency] = useState(initial?.currency ?? data.currency),
    [cat, setCat] = useState(initial?.categoryId ?? "");
  const available = data.accounts.items.filter(
    (a) =>
      a.currency === currency &&
      (!a.isArchived ||
        [
          initial?.accountId,
          initial?.fromAccountId,
          initial?.toAccountId,
        ].includes(a.id)),
  );
  const cats = data.categories.filter(
    (c) => c.type === type && (!c.isArchived || c._id === initial?.categoryId),
  );
  const active = cats.find((c) => c._id === cat) ?? cats[0];
  const attempt = useRef({ body: "", key: "" });
  const [formError, setFormError] = useState("");
  const accountOptions = available.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name}
    </option>
  ));
  return (
    <Modal
      title={initial ? "تعديل المعاملة" : "إضافة معاملة"}
      close={close}
      busy={busy}
    >
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          setFormError("");
          const fields = Object.fromEntries(new FormData(event.currentTarget));
          const body = {
            ...fields,
            type,
            currency,
            ...(type !== "transfer"
              ? { accountId: fields.accountId || null }
              : {}),
          };
          if (
            type === "transfer" &&
            fields.fromAccountId === fields.toAccountId
          ) {
            setFormError("اختر حسابين مختلفين.");
            return;
          }
          const json = JSON.stringify(body);
          if (attempt.current.body !== json)
            attempt.current = { body: json, key: crypto.randomUUID() };
          if (
            await run(
              () =>
                initial
                  ? finance("/transactions/" + initial.id, "PUT", {
                      version: initial.version,
                      data: body,
                    })
                  : finance("/transactions", "POST", body, attempt.current.key),
              "تم حفظ المعاملة.",
            )
          )
            close();
        }}
      >
        <label>
          نوع المعاملة
          <select
            value={type}
            disabled={!!initial}
            onChange={(e) => {
              setType(e.target.value as Kind);
              setCat("");
            }}
          >
            <Choices options={types} />
          </select>
        </label>
        <div className="two">
          <label>
            المبلغ
            <input
              name="amount"
              dir="ltr"
              inputMode="decimal"
              placeholder="0"
              required
              maxLength={40}
              defaultValue={initial?.amount}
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
        </div>
        <label>
          التاريخ
          <input
            type="date"
            name="date"
            required
            defaultValue={initial?.date ?? day()}
          />
        </label>
        {type === "transfer" ? (
          <div className="two" key={currency}>
            <label>
              من حساب
              <select
                name="fromAccountId"
                required
                defaultValue={initial?.fromAccountId ?? ""}
              >
                <option value="">اختر الحساب</option>
                {accountOptions}
              </select>
            </label>
            <label>
              إلى حساب
              <select
                name="toAccountId"
                required
                defaultValue={initial?.toAccountId ?? ""}
              >
                <option value="">اختر الحساب</option>
                {accountOptions}
              </select>
            </label>
          </div>
        ) : (
          <>
            <label>
              التصنيف
              <select
                name="categoryId"
                value={active?._id ?? ""}
                style={{
                  borderInlineStart: "6px solid " + (active?.color ?? "#111"),
                }}
                onChange={(e) => setCat(e.target.value)}
                required
              >
                <CategoryOptions list={cats} />
              </select>
            </label>
            {type === "income" && (
              <label>
                مصدر الدخل
                <select
                  name="source"
                  defaultValue={initial?.source ?? "salary"}
                  onChange={(e) => {
                    const label =
                      sources[e.target.value as keyof typeof sources];
                    const matching = cats.find(
                      (c) => c.isDefault && c.nameArabic === label,
                    );
                    if (active?.isDefault && matching) setCat(matching._id);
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
                defaultValue={initial?.accountId ?? ""}
              >
                <option value="">بلا حساب</option>
                {accountOptions}
              </select>
            </label>
          </>
        )}
        <label>
          ملاحظة (اختياري)
          <textarea name="note" maxLength={500} defaultValue={initial?.note} />
        </label>
        {formError && <p role="alert">{formError}</p>}
        {type === "transfer" && available.length < 2 && (
          <p>
            أضف حسابين بالعملة نفسها من <a href="/accounts">صفحة الحسابات</a>.
          </p>
        )}
        <button
          disabled={busy || (type === "transfer" && available.length < 2)}
        >
          حفظ المعاملة
        </button>
      </form>
    </Modal>
  );
}
