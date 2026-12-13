import { useEffect, useRef, useState } from "react";
import { friendlyError } from "../../services/auth";
import { Choices, Modal, Money } from "../finance/Common";
import { currencies, day, finance, type Actions } from "../finance/data";
import { timezone } from "../planning/data";
import "./goals.css";

type Goal = {
  id: string;
  name: string;
  targetAmount: string;
  currentAmount: string;
  remaining: string;
  progress: string | number | null;
  requiredMonthly: string | null;
  requiredDaily: string | null;
  currency: string;
  targetDate: string | null;
  color: string;
  icon: string;
  accountId: string;
  status: "active" | "paused" | "completed";
  version: number;
};
type Debt = {
  id: string;
  type: "I_owe" | "owed_to_me";
  personOrCompany: string;
  originalAmount: string;
  paidAmount: string;
  remainingAmount: string;
  currency: string;
  dueDate: string | null;
  note: string;
  status: "active" | "completed" | "overdue";
  version: number;
};
type Contribution = {
  id: string;
  amount: string;
  date: string;
  direction: "deposit" | "withdraw";
  accountId: string;
  note: string;
  transactionId: string;
};
type Payment = { id: string; amount: string; date: string; note: string };
function minorUnits(value: string, currency: string): bigint | null {
  if (!/^\d+(?:\.\d+)?$/.test(value) || value.length > 40) return null;
  const [whole, fraction = ""] = value.split(".");
  const scale = currency === "SYP" ? 0 : 2;
  return (
    BigInt(whole! + fraction.padEnd(scale, "0").slice(0, scale)) +
    ((fraction[scale] ?? "0") >= "5" ? 1n : 0n)
  );
}
function useList<T>(path: string, revision: number) {
  const [items, setItems] = useState<T[] | null>(null),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    setError("");
    finance<{ items: T[] }>(path)
      .then((r) => {
        if (live) setItems(r.items);
      })
      .catch((e) => {
        if (live) setError(friendlyError(e));
      });
    return () => {
      live = false;
    };
  }, [path, revision, retry]);
  return { items, error, retry: () => setRetry((r) => r + 1) };
}
function useAttempt() {
  const attempt = useRef({ body: "", key: "" });
  return (body: unknown) => {
    const json = JSON.stringify(body);
    if (attempt.current.body !== json)
      attempt.current = { body: json, key: crypto.randomUUID() };
    return attempt.current.key;
  };
}
function Message({ error, retry }: { error: string; retry: () => void }) {
  return (
    <p role="alert">
      {error}{" "}
      <button className="quiet" onClick={retry}>
        إعادة المحاولة
      </button>
    </p>
  );
}
function GoalEditor({
  data,
  busy,
  run,
  goal,
  close,
}: Actions & { goal: Goal | null; close: () => void }) {
  const key = useAttempt();
  const [currency, setCurrency] = useState(goal?.currency ?? data.currency);
  const accounts = data.accounts.items.filter(
    (a) => !a.isArchived && a.type === "savings" && a.currency === currency,
  );
  return (
    <Modal
      title={goal ? "تعديل هدف الادخار" : "هدف ادخار جديد"}
      close={close}
      busy={busy}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          const body = {
            name: String(f.name),
            targetAmount: String(f.targetAmount),
            targetDate: f.targetDate || null,
            color: String(f.color),
            icon: String(f.icon),
          };
          if (
            await run(
              () =>
                goal
                  ? finance(`/goals/${goal.id}`, "PUT", {
                      version: goal.version,
                      data: body,
                    })
                  : finance(
                      "/goals",
                      "POST",
                      { ...body, currency, accountId: f.accountId },
                      key({ ...body, currency, accountId: f.accountId }),
                    ),
              "تم حفظ هدف الادخار.",
            )
          )
            close();
        }}
      >
        <label>
          اسم الهدف
          <input
            name="name"
            required
            maxLength={80}
            defaultValue={goal?.name}
          />
        </label>
        <div className="two">
          <label>
            المبلغ المستهدف
            <input
              name="targetAmount"
              required
              inputMode="decimal"
              dir="ltr"
              defaultValue={goal?.targetAmount}
            />
          </label>
          <label>
            العملة
            <select
              value={currency}
              disabled={!!goal}
              onChange={(e) => setCurrency(e.target.value)}
            >
              <Choices
                options={Object.fromEntries(currencies.map((c) => [c, c]))}
              />
            </select>
          </label>
        </div>
        {!goal && (
          <label>
            حساب الادخار
            <select name="accountId" required key={currency} defaultValue="">
              <option value="" disabled>
                اختر حساب ادخار نشطاً
              </option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {!goal && !accounts.length && (
          <p className="goal-hint">
            أضف حساباً من نوع ادخار بهذه العملة من{" "}
            <a href="/accounts">الحسابات</a> أولاً.
          </p>
        )}
        <label>
          التاريخ المستهدف (اختياري)
          <input
            name="targetDate"
            type="date"
            defaultValue={goal?.targetDate ?? ""}
          />
        </label>
        <div className="two">
          <label>
            اللون
            <input
              type="color"
              name="color"
              defaultValue={goal?.color ?? "#39775b"}
            />
          </label>
          <label>
            الرمز
            <input
              name="icon"
              required
              maxLength={40}
              defaultValue={goal?.icon ?? "★"}
            />
          </label>
        </div>
        <button disabled={busy || (!goal && !accounts.length)}>
          حفظ الهدف
        </button>
      </form>
    </Modal>
  );
}
function Contribute({
  data,
  busy,
  run,
  goal,
  close,
}: Actions & { goal: Goal; close: () => void }) {
  const [direction, setDirection] = useState<"deposit" | "withdraw">("deposit");
  const key = useAttempt();
  const accounts = data.accounts.items.filter(
    (a) =>
      !a.isArchived && a.currency === goal.currency && a.id !== goal.accountId,
  );
  return (
    <Modal title="تحويل إلى هدف الادخار أو منه" close={close} busy={busy}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          const body = {
            amount: String(f.amount),
            date: String(f.date),
            accountId: String(f.accountId),
            note: String(f.note || ""),
            direction,
            timezone: timezone(),
          };
          if (
            await run(
              () =>
                finance(
                  `/goals/${goal.id}/contributions`,
                  "POST",
                  body,
                  key(body),
                ),
              "تم تسجيل التحويل للهدف.",
            )
          )
            close();
        }}
      >
        <p className="goal-hint">
          حساب الهدف:{" "}
          {data.accounts.items.find((a) => a.id === goal.accountId)?.name ??
            "غير متاح"}
        </p>
        <p className="goal-hint">
          الإيداع والسحب تحويل بين حسابين بالعملة نفسها، ولا يُسجّل كمصروف أو دخل.
        </p>
        <label>
          نوع التحويل
          <select
            value={direction}
            onChange={(e) =>
              setDirection(e.target.value as "deposit" | "withdraw")
            }
          >
            <option value="deposit">إيداع في الهدف</option>
            <option value="withdraw">سحب من الهدف</option>
          </select>
        </label>
        <label>
          {direction === "deposit" ? "من حساب" : "إلى حساب"}
          <select name="accountId" defaultValue="" required>
            <option value="" disabled>
              اختر الحساب
            </option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {a.currency}
              </option>
            ))}
          </select>
        </label>
        {!accounts.length && (
          <p className="goal-hint">
            أضف حساباً نشطاً آخر بالعملة نفسها من{" "}
            <a href="/accounts">صفحة الحسابات</a> لتنفيذ التحويل.
          </p>
        )}
        <label>
          المبلغ
          <input name="amount" required inputMode="decimal" dir="ltr" />
        </label>
        <label>
          التاريخ
          <input
            type="date"
            name="date"
            required
            max={day()}
            defaultValue={day()}
          />
        </label>
        <label>
          ملاحظة (اختياري)
          <textarea name="note" maxLength={500} />
        </label>
        <button disabled={busy || !accounts.length}>تسجيل التحويل</button>
      </form>
    </Modal>
  );
}
function History({
  kind,
  id,
  currency,
  close,
}: {
  kind: "goals" | "debts";
  id: string;
  currency: string;
  close: () => void;
}) {
  const { items, error, retry } = useList<Contribution | Payment>(
    `/${kind}/${id}/${kind === "goals" ? "contributions" : "payments"}`,
    0,
  );
  return (
    <Modal
      title={kind === "goals" ? "سجل مساهمات الهدف" : "سجل دفعات الدين"}
      close={close}
    >
      <div className="goal-history">
        {error ? (
          <Message error={error} retry={retry} />
        ) : !items ? (
          <p role="status">جارٍ تحميل السجل…</p>
        ) : !items.length ? (
          <p>لا توجد عمليات مسجلة بعد.</p>
        ) : (
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <div>
                  <bdi>{item.date}</bdi>
                  <small>
                    {"direction" in item
                      ? item.direction === "deposit"
                        ? "إيداع"
                        : "سحب"
                      : "دفعة"}
                    {item.note ? " · " + item.note : ""}
                  </small>
                </div>
                <Money amount={item.amount} currency={currency} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
export function GoalsPage(props: Actions & { revision: number }) {
  const { data, busy, run, revision } = props;
  const { items, error, retry } = useList<Goal>(
    "/goals?" + new URLSearchParams({ timezone: timezone() }),
    revision,
  );
  const [editor, setEditor] = useState<Goal | "new" | null>(() =>
      new URLSearchParams(location.search).get("new") === "1" ? "new" : null,
    ),
    [contribute, setContribute] = useState<Goal | null>(null),
    [history, setHistory] = useState<Goal | null>(null);
  return (
    <div className="financial-goals">
      <div className="page-title goal-title">
        <div>
          <p className="goal-eyebrow">خطوة بخطوة</p>
          <h1>أهداف الادخار</h1>
          <p>خطّط لهدفك وتابع التحويلات المخصصة له.</p>
        </div>
        <button onClick={() => setEditor("new")}>إضافة هدف</button>
      </div>
      <p className="goal-intro">
        تُحفظ المساهمات كتحويلات بين الحسابات، ولا تُحتسب ضمن المصروفات.
      </p>
      {error ? (
        <Message error={error} retry={retry} />
      ) : !items ? (
        <p role="status">جارٍ تحميل الأهداف…</p>
      ) : !items.length ? (
        <p className="goal-empty">لا توجد أهداف بعد. أضف هدفاً لتبدأ الادخار.</p>
      ) : (
        <div className="goal-grid">
          {items.map((goal) => (
            <article className="goal-card" key={goal.id}>
              <div className="goal-card-top">
                <span
                  className="goal-icon"
                  style={{ backgroundColor: goal.color }}
                  aria-hidden="true"
                >
                  {goal.icon}
                </span>
                <span className="goal-state">
                  {goal.status === "active"
                    ? "نشط"
                    : goal.status === "paused"
                      ? "متوقف مؤقتاً"
                      : "مكتمل"}
                </span>
              </div>
              <h2>{goal.name}</h2>
              <p className="goal-amount">
                <Money amount={goal.currentAmount} currency={goal.currency} />
                <span> من </span>
                <Money amount={goal.targetAmount} currency={goal.currency} />
              </p>
              <progress
                aria-label={`تقدم ${goal.name}`}
                value={Math.min(100, Math.max(0, Number(goal.progress)))}
                max="100"
              />
              <div className="goal-progress">
                <span>
                  {goal.progress === null ? "غير متاح" : goal.progress + "%"}
                </span>
                <span>
                  المتبقي{" "}
                  <Money amount={goal.remaining} currency={goal.currency} />
                </span>
              </div>
              <div className="goal-meta">
                <span>
                  حساب الادخار{" "}
                  <strong>
                    {data.accounts.items.find((a) => a.id === goal.accountId)
                      ?.name ?? "غير متاح"}
                    {data.accounts.items.find((a) => a.id === goal.accountId)
                      ?.isArchived
                      ? " (مؤرشف)"
                      : ""}
                  </strong>
                </span>
                <span>
                  التاريخ المستهدف{" "}
                  <strong>
                    <bdi>{goal.targetDate ?? "غير محدد"}</bdi>
                  </strong>
                </span>
                <span>
                  المطلوب شهرياً{" "}
                  <strong>
                    {goal.requiredMonthly === null ? (
                      "غير متاح"
                    ) : (
                      <Money
                        amount={goal.requiredMonthly}
                        currency={goal.currency}
                      />
                    )}
                  </strong>
                </span>
              </div>
              <div className="goal-actions">
                <button className="quiet" onClick={() => setHistory(goal)}>
                  السجل
                </button>
                <button className="quiet" onClick={() => setEditor(goal)}>
                  تعديل
                </button>
                <button
                  className="quiet"
                  disabled={busy || goal.status === "paused"}
                  onClick={() => setContribute(goal)}
                >
                  إيداع أو سحب
                </button>
                {goal.status !== "completed" && (
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() => {
                      const status =
                        goal.status === "paused" ? "active" : "paused";
                      void run(
                        () =>
                          finance(`/goals/${goal.id}/status`, "POST", {
                            version: goal.version,
                            status,
                          }),
                        status === "active"
                          ? "استؤنف الهدف."
                          : "أُوقف الهدف مؤقتاً.",
                      );
                    }}
                  >
                    {goal.status === "paused" ? "استئناف" : "إيقاف مؤقت"}
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {editor && (
        <GoalEditor
          {...props}
          goal={editor === "new" ? null : editor}
          close={() => setEditor(null)}
        />
      )}{" "}
      {contribute && (
        <Contribute
          {...props}
          goal={contribute}
          close={() => setContribute(null)}
        />
      )}{" "}
      {history && (
        <History
          kind="goals"
          id={history.id}
          currency={history.currency}
          close={() => setHistory(null)}
        />
      )}
    </div>
  );
}
function DebtEditor({
  data,
  busy,
  run,
  debt,
  close,
}: Actions & { debt: Debt | null; close: () => void }) {
  const key = useAttempt();
  const [currency, setCurrency] = useState(debt?.currency ?? data.currency);
  return (
    <Modal title={debt ? "تعديل الدين" : "إضافة دين"} close={close} busy={busy}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          const body = {
            type: String(f.type),
            personOrCompany: String(f.personOrCompany),
            originalAmount: String(f.originalAmount),
            dueDate: f.dueDate || null,
            note: String(f.note || ""),
          };
          if (
            await run(
              () =>
                debt
                  ? finance(`/debts/${debt.id}`, "PUT", {
                      version: debt.version,
                      data: body,
                    })
                  : finance(
                      "/debts",
                      "POST",
                      { ...body, currency },
                      key({ ...body, currency }),
                    ),
              "تم حفظ الدين.",
            )
          )
            close();
        }}
      >
        <p className="goal-hint">
          هذا السجل لمتابعة الدين فقط؛ لا ينشئ معاملة مالية ولا يغيّر أرصدة
          الحسابات.
        </p>
        <label>
          نوع الدين
          <select name="type" defaultValue={debt?.type ?? "I_owe"}>
            <option value="I_owe">عليّ دين</option>
            <option value="owed_to_me">لي دين</option>
          </select>
        </label>
        <label>
          الشخص أو الجهة
          <input
            name="personOrCompany"
            required
            maxLength={80}
            defaultValue={debt?.personOrCompany}
          />
        </label>
        <div className="two">
          <label>
            المبلغ الأصلي
            <input
              name="originalAmount"
              required
              inputMode="decimal"
              dir="ltr"
              defaultValue={debt?.originalAmount}
            />
          </label>
          <label>
            العملة
            <select
              value={currency}
              disabled={!!debt}
              onChange={(e) => setCurrency(e.target.value)}
            >
              <Choices
                options={Object.fromEntries(currencies.map((c) => [c, c]))}
              />
            </select>
          </label>
        </div>
        <label>
          تاريخ الاستحقاق (اختياري)
          <input
            type="date"
            name="dueDate"
            defaultValue={debt?.dueDate ?? ""}
          />
        </label>
        <label>
          ملاحظة (اختياري)
          <textarea name="note" maxLength={500} defaultValue={debt?.note} />
        </label>
        <button disabled={busy}>حفظ الدين</button>
      </form>
    </Modal>
  );
}
function PayDebt({
  busy,
  run,
  debt,
  close,
}: Pick<Actions, "busy" | "run"> & { debt: Debt; close: () => void }) {
  const key = useAttempt();
  return (
    <Modal title="تسجيل دفعة" close={close} busy={busy}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          const amount = String(f.amount);
          let confirmOverpayment = false;
          const entered = minorUnits(amount, debt.currency);
          const remaining = minorUnits(debt.remainingAmount, debt.currency);
          if (entered !== null && remaining !== null && entered > remaining) {
            if (!confirm("المبلغ أكبر من المتبقي. هل تريد تسجيل دفعة زائدة؟"))
              return;
            confirmOverpayment = true;
          }
          const body = {
            amount,
            date: String(f.date),
            note: String(f.note || ""),
            confirmOverpayment,
            version: debt.version,
            timezone: timezone(),
          };
          if (
            await run(
              () =>
                finance(`/debts/${debt.id}/payments`, "POST", body, key(body)),
              "سُجّلت الدفعة في سجل الدين فقط؛ لم تتغير أرصدة الحسابات.",
            )
          )
            close();
        }}
      >
        <p className="goal-hint">
          تُضاف هذه الدفعة إلى سجل الدين فقط. لا تنشئ معاملة مالية ولا تغيّر أرصدة
          الحسابات.
        </p>
        <p>
          المتبقي{" "}
          <Money amount={debt.remainingAmount} currency={debt.currency} />
        </p>
        <label>
          مبلغ الدفعة
          <input name="amount" inputMode="decimal" dir="ltr" required />
        </label>
        <label>
          التاريخ
          <input
            name="date"
            type="date"
            required
            max={day()}
            defaultValue={day()}
          />
        </label>
        <label>
          ملاحظة (اختياري)
          <textarea name="note" maxLength={500} />
        </label>
        <button disabled={busy}>تسجيل الدفعة</button>
      </form>
    </Modal>
  );
}
export function DebtsPage(props: Actions & { revision: number }) {
  const { busy, run, revision } = props;
  const { items, error, retry } = useList<Debt>(
    "/debts?" + new URLSearchParams({ timezone: timezone() }),
    revision,
  );
  const [filter, setFilter] = useState("all"),
    [editor, setEditor] = useState<Debt | "new" | null>(null),
    [payment, setPayment] = useState<Debt | null>(null),
    [history, setHistory] = useState<Debt | null>(null);
  const visible = items
    ?.filter(
      (d) =>
        filter === "all" ||
        (filter === "upcoming"
          ? d.status === "active" && !!d.dueDate
          : d.status === filter),
    )
    .sort((a, b) =>
      (a.dueDate ?? "9999-12-31").localeCompare(b.dueDate ?? "9999-12-31"),
    );
  return (
    <div className="financial-goals">
      <div className="page-title goal-title">
        <div>
          <p className="goal-eyebrow">متابعة واضحة</p>
          <h1>الديون والدفعات</h1>
          <p>تابع ما عليك وما لك وسجّل الدفعات في مكان واحد.</p>
        </div>
        <button onClick={() => setEditor("new")}>إضافة دين</button>
      </div>
      <p className="goal-intro">
        هذا السجل مستقل عن المعاملات وأرصدة الحسابات. تسجيل دفعة هنا لا يحرّك
        المال.
      </p>
      <label className="goal-filter">
        الحالة
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">الكل</option>
          <option value="active">نشطة</option>
          <option value="upcoming">القادمة حسب الاستحقاق</option>
          <option value="overdue">متأخرة</option>
          <option value="completed">مكتملة</option>
        </select>
      </label>
      {error ? (
        <Message error={error} retry={retry} />
      ) : !items ? (
        <p role="status">جارٍ تحميل الديون…</p>
      ) : !visible?.length ? (
        <p className="goal-empty">لا توجد ديون في هذه القائمة.</p>
      ) : (
        <div className="goal-grid">
          {visible.map((debt) => (
            <article className="goal-card" key={debt.id}>
              <div className="goal-card-top">
                <span>{debt.type === "I_owe" ? "عليّ دين" : "لي دين"}</span>
                <span className={`goal-state ${debt.status}`}>
                  {debt.status === "overdue"
                    ? "متأخر"
                    : debt.status === "completed"
                      ? "مكتمل"
                      : "نشط"}
                </span>
              </div>
              <h2>{debt.personOrCompany}</h2>
              <p className="goal-amount">
                المتبقي{" "}
                <Money amount={debt.remainingAmount} currency={debt.currency} />
              </p>
              <div className="goal-meta">
                <span>
                  المبلغ الأصلي{" "}
                  <strong>
                    <Money
                      amount={debt.originalAmount}
                      currency={debt.currency}
                    />
                  </strong>
                </span>
                <span>
                  المسدّد{" "}
                  <strong>
                    <Money amount={debt.paidAmount} currency={debt.currency} />
                  </strong>
                </span>
                <span>
                  الاستحقاق{" "}
                  <strong>
                    <bdi>{debt.dueDate ?? "غير محدد"}</bdi>
                  </strong>
                </span>
              </div>
              {debt.note && <p>{debt.note}</p>}
              <div className="goal-actions">
                <button className="quiet" onClick={() => setHistory(debt)}>
                  سجل الدفعات
                </button>
                <button className="quiet" onClick={() => setEditor(debt)}>
                  تعديل
                </button>
                <button
                  className="quiet"
                  disabled={busy || debt.status === "completed"}
                  onClick={() => setPayment(debt)}
                >
                  تسجيل دفعة
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
      {editor && (
        <DebtEditor
          {...props}
          debt={editor === "new" ? null : editor}
          close={() => setEditor(null)}
        />
      )}{" "}
      {payment && (
        <PayDebt
          busy={busy}
          run={run}
          debt={payment}
          close={() => setPayment(null)}
        />
      )}{" "}
      {history && (
        <History
          kind="debts"
          id={history.id}
          currency={history.currency}
          close={() => setHistory(null)}
        />
      )}
    </div>
  );
}
export function SavingsInsight({
  currency,
  revision,
}: {
  currency: string;
  revision: number;
}) {
  const { items } = useList<Goal>(
    "/goals?" + new URLSearchParams({ timezone: timezone() }),
    revision,
  );
  const goals =
    items?.filter(
      (g) =>
        g.status === "active" &&
        g.currency === currency &&
        g.requiredDaily != null &&
        !!g.targetDate &&
        g.targetDate >= day(),
    ) ?? [];
  if (!goals.length) return null;
  return (
    <section className="plan-panel savings-insight">
      <div className="pair">
        <div>
          <h2>خطوة يومية نحو أهدافك</h2>
          <small>تقدير حسب المبلغ المتبقي والتاريخ المستهدف.</small>
        </div>
        <a href="/goals">عرض الأهداف ←</a>
      </div>
      <ul>
        {goals.map((g) => (
          <li key={g.id}>
            <strong>{g.name}</strong>
            <span>
              <Money amount={g.requiredDaily!} currency={g.currency} /> يومياً
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
