import { useState } from "react";
import { Choices, Money, Modal } from "./Common";
import {
  accountTypes,
  currencies,
  finance,
  type Actions,
  type Account,
} from "./data";
import { EntryEditor } from "./EntryEditor";
import { transferCurrencies } from "./transferOptions";
export function AccountsPage(props: Actions) {
  const { data, busy, run } = props;
  const [edit, setEdit] = useState<Account | "new" | null>(null),
    [transfer, setTransfer] = useState(false);
  const row = typeof edit === "object" ? edit : null;
  return (
    <>
      <div className="page-title">
        <h1>الحسابات</h1>
        <button onClick={() => setEdit("new")}>+ إضافة حساب</button>
      </div>
      <p>
        تشمل الأرصدة الرصيد الافتتاحي والمعاملات حتى اليوم. تبقى معاملات
        الحسابات المحذوفة في السجل، ولا تدخل أرصدتها في إجمالي الحسابات.
      </p>
      {data.accounts.totals.length > 0 && (
        <section className="totals">
          <h2>إجمالي الرصيد حسب العملة</h2>
          {data.accounts.totals.map((t) => (
            <Money key={t.currency} amount={t.balance} currency={t.currency} />
          ))}
        </section>
      )}
      {data.accounts.items.length === 0 && (
        <p className="empty">لم تضف حساباً بعد. أضف حسابك الأول لتتبّع رصيده.</p>
      )}
      <div className="card-grid">
        {data.accounts.items.map((a) => (
          <article
            key={a.id}
            className="finance-card"
            style={{ borderTopColor: a.color }}
          >
            <small>
              {accountTypes[a.type]}
              {a.isDefault ? " · الحساب الرئيسي لهذه العملة" : ""}
              {a.isArchived ? " · مؤرشف" : ""}
            </small>
            <h2>{a.name}</h2>
            <Money amount={a.balance} currency={a.currency} />
            <div className="tools">
              <button className="quiet" onClick={() => setEdit(a)}>
                تعديل الحساب
              </button>
              <a href={"/transactions?accountId=" + a.id}>المعاملات</a>
              {!a.isDefault && !a.isArchived && (
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        finance("/accounts/" + a.id + "/default", "PUT", {
                          version: a.version,
                        }),
                      "تم تغيير الحساب الرئيسي للمعاملات الجديدة. بقيت الأرصدة السابقة في حساباتها.",
                    )
                  }
                >
                  تعيين كحساب رئيسي
                </button>
              )}
              <button
                className="quiet"
                disabled={busy || a.isDefault}
                title={a.isDefault ? "عيّن حساباً رئيسياً آخر أولاً" : undefined}
                onClick={() => {
                  const message = a.hasTransactions
                    ? "حذف الحساب «" +
                      a.name +
                      "» من قائمة الحسابات وإجمالي أرصدتها؟ سيبقى سجل الدخل والمصروفات والتحويلات محفوظاً."
                    : "حذف الحساب «" + a.name + "» نهائياً مع رصيده الافتتاحي؟";
                  if (confirm(message))
                    void run(
                      () =>
                        finance("/accounts/" + a.id, "DELETE", {
                          version: a.version,
                        }),
                      "تم حذف الحساب.",
                    );
                }}
              >
                حذف الحساب
              </button>
            </div>
          </article>
        ))}
      </div>
      {transferCurrencies(data.accounts.items).length > 0 ? (
        <button onClick={() => setTransfer(true)}>تحويل بين حسابين</button>
      ) : (
        <p>
          يتطلب التحويل حسابين نشطين بالعملة نفسها. أضف حساباً آخر بعملة حسابك
          الرئيسي.
        </p>
      )}
      {transfer && (
        <EntryEditor
          {...props}
          kind="transfer"
          close={() => setTransfer(false)}
        />
      )}
      {edit && (
        <Modal
          title={row ? "تعديل الحساب" : "إضافة حساب"}
          close={() => setEdit(null)}
          busy={busy}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const f = Object.fromEntries(new FormData(e.currentTarget));
              const body = row
                ? {
                    ...f,
                    version: row.version,
                    isArchived: f.isArchived === "on",
                  }
                : f;
              if (
                row &&
                !row.isArchived &&
                f.isArchived === "on" &&
                !confirm("أرشفة هذا الحساب؟")
              )
                return;
              if (
                await run(
                  () =>
                    finance(
                      "/accounts" + (row ? "/" + row.id : ""),
                      row ? "PUT" : "POST",
                      body,
                    ),
                  "تم حفظ الحساب.",
                )
              )
                setEdit(null);
            }}
          >
            <label>
              اسم الحساب
              <input
                name="name"
                required
                maxLength={80}
                defaultValue={row?.name}
              />
            </label>
            <label>
              نوع الحساب
              <select name="type" defaultValue={row?.type ?? "cash"}>
                <Choices options={accountTypes} />
              </select>
            </label>
            <div className="two">
              <label>
                الرصيد الافتتاحي
                <input
                  name="openingBalance"
                  dir="ltr"
                  inputMode="decimal"
                  required
                  defaultValue={row?.openingBalance ?? "0"}
                />
              </label>
              <label>
                العملة
                <select
                  name="currency"
                  disabled={!!row}
                  defaultValue={row?.currency ?? data.currency}
                >
                  {currencies.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              لون الحساب
              <input
                name="color"
                type="color"
                defaultValue={row?.color ?? "#314ef2"}
              />
            </label>
            {row && !row.isDefault && (
              <label className="check">
                <input
                  type="checkbox"
                  name="isArchived"
                  defaultChecked={row.isArchived}
                />{" "}
                حساب مؤرشف
              </label>
            )}
            <button disabled={busy}>حفظ الحساب</button>
          </form>
        </Modal>
      )}
    </>
  );
}
