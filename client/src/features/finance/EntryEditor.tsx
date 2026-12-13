import { useId, useRef, useState } from "react";
import { Choices, CategoryOptions, Modal } from "./Common";
import { transferCurrencies } from "./transferOptions";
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
  defaultDate,
  onSaved,
  kind,
  close,
}: {
  initial?: Entry | undefined;
  defaultDate?: string;
  onSaved?: (entry: { currency: string; date: string }) => void;
  kind: Kind;
  close: () => void;
} & Actions) {
  const eligibleCurrencies = transferCurrencies(data.accounts.items);
  const accountHint = useId();
  const [type, setType] = useState<Kind>(initial?.type ?? kind),
    [currency, setCurrency] = useState(
      initial?.currency ??
        (kind === "transfer" && !eligibleCurrencies.includes(data.currency)
          ? (eligibleCurrencies[0] ?? data.currency)
          : data.currency),
    ),
    [cat, setCat] = useState(initial?.categoryId ?? "");
  const [fromAccount, setFromAccount] = useState(initial?.fromAccountId ?? "");
  const [toAccount, setToAccount] = useState(initial?.toAccountId ?? "");
  const [source, setSource] = useState<keyof typeof sources>(
    initial?.source ?? "salary",
  );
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
  const defaultIncome =
    type === "income"
      ? cats.find((c) => c.isDefault && c.nameArabic === sources[source])
      : undefined;
  const active = cats.find((c) => c._id === cat) ?? defaultIncome ?? cats[0];
  const attempt = useRef({ body: "", key: "" });
  const [formError, setFormError] = useState("");
  const originalIds =
    initial && currency === initial.currency
      ? [initial.accountId, initial.fromAccountId, initial.toAccountId].filter(
          (id): id is string => !!id,
        )
      : [];
  const historical = Array.from(new Set(originalIds))
    .filter((id) => !available.some((a) => a.id === id))
    .map((id) => ({ id, name: "حساب محذوف (للسجل الحالي)" }));
  const accountChoices = [...available, ...historical];
  const defaultAccount = available.find((a) => a.isDefault);
  const accountOptions = accountChoices.map((a) => (
    <option key={a.id} value={a.id}>
      {a.name} · {currency}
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
          ) {
            onSaved?.({ currency, date: String(fields.date) });
            close();
          }
        }}
      >
        <label>
          نوع المعاملة
          <select
            value={type}
            disabled={!!initial}
            onChange={(e) => {
              const next = e.target.value as Kind;
              setType(next);
              if (next === "transfer" && !eligibleCurrencies.includes(currency))
                setCurrency(eligibleCurrencies[0] ?? currency);
              setCat("");
            }}
          >
            {Object.entries(types).map(([value, label]) => (
              <option
                key={value}
                value={value}
                disabled={
                  value === "transfer" && !initial && !eligibleCurrencies.length
                }
              >
                {label}
              </option>
            ))}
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
              onChange={(e) => {
                setCurrency(e.target.value);
                setFromAccount("");
                setToAccount("");
              }}
            >
              {currencies.map((c) => (
                <option
                  key={c}
                  disabled={
                    type === "transfer" &&
                    !initial &&
                    !eligibleCurrencies.includes(c)
                  }
                >
                  {c}
                </option>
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
            defaultValue={initial?.date ?? defaultDate ?? day()}
          />
        </label>
        {type === "transfer" ? (
          <div className="two" key={currency}>
            <label>
              من حساب
              <select
                name="fromAccountId"
                required
                value={fromAccount}
                onChange={(e) => {
                  setFromAccount(e.target.value);
                  if (toAccount === e.target.value) setToAccount("");
                }}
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
                value={toAccount}
                disabled={!fromAccount}
                onChange={(e) => setToAccount(e.target.value)}
              >
                <option value="">اختر الحساب</option>
                {accountChoices
                  .filter((a) => a.id !== fromAccount)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {currency}
                    </option>
                  ))}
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
                onChange={(e) => {
                  const selected = cats.find((c) => c._id === e.target.value);
                  setCat(e.target.value);
                  if (type === "income" && selected?.isDefault) {
                    const matching = Object.entries(sources).find(
                      ([, label]) => label === selected.nameArabic,
                    );
                    if (matching)
                      setSource(matching[0] as keyof typeof sources);
                  }
                }}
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
                  value={source}
                  onChange={(e) => {
                    setSource(e.target.value as keyof typeof sources);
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
                aria-describedby={accountHint}
                defaultValue={
                  initial && initial.currency === currency && initial.accountId
                    ? initial.accountId
                    : (defaultAccount?.id ?? "")
                }
              >
                {!defaultAccount && (
                  <option value="">الحساب الرئيسي (سيُنشأ عند الحفظ)</option>
                )}
                {accountOptions}
              </select>
            </label>
            <small id={accountHint}>
              تُربط المعاملة بالحساب الرئيسي للعملة ما لم تختر حساباً آخر.
            </small>
          </>
        )}
        <label>
          ملاحظة (اختياري)
          <textarea name="note" maxLength={500} defaultValue={initial?.note} />
        </label>
        {formError && <p role="alert">{formError}</p>}
        {type === "transfer" && accountChoices.length < 2 && (
          <p>
            أضف حسابين بالعملة نفسها من <a href="/accounts">صفحة الحسابات</a>.
          </p>
        )}
        <button
          aria-busy={busy}
          disabled={busy || (type === "transfer" && accountChoices.length < 2)}
        >
          حفظ المعاملة
        </button>
      </form>
    </Modal>
  );
}
