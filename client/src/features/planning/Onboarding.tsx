import { useRef, useState } from "react";
import { Choices } from "../finance/Common";
import { friendlyError } from "../../services/auth";
import {
  accountTypes,
  currencies,
  finance,
  sources,
  type Actions,
} from "../finance/data";
import { AllocationFields } from "./AllocationFields";
import { expenseCategories, initialDraft, planItems, timezone } from "./data";

const steps = ["اختر عملتك", "سجّل دخلك", "وزّع ميزانيتك", "خصّص حسابك الرئيسي"];
export function Onboarding({ data, busy, run }: Actions) {
  const categories = expenseCategories(data.categories);
  const [step, go] = useState(0);
  const [currency, setCurrency] = useState(data.currency);
  const [amount, setAmount] = useState(""),
    [source, setSource] = useState("salary");
  const [draft, setDraft] = useState(() => initialDraft(categories));
  const [usePlan, setPlan] = useState(true);
  const [name, setName] = useState("الحساب الرئيسي"),
    [type, setType] = useState("cash"),
    [opening, setOpening] = useState("0");
  const key = useRef(crypto.randomUUID());
  const [createGoal, setCreateGoal] = useState(false);
  const [checking, setChecking] = useState(false),
    [error, setError] = useState("");
  const pending = busy || checking;
  const done = data.onboarding === "completed";
  async function finish(skipAccount: boolean, skipAll = false) {
    const body = {
      currency,
      timezone: timezone(),
      ...(!skipAll && amount.trim()
        ? { income: { amount: amount.trim(), source } }
        : {}),
      ...(!skipAll && usePlan ? { items: planItems("percentage", draft) } : {}),
      ...(!skipAll && !skipAccount
        ? { account: { name, type, openingBalance: opening.trim() } }
        : {}),
    };
    const saved = await run(() =>
      finance("/onboarding", "POST", body, key.current),
    );
    if (saved)
      location.replace(!skipAll && createGoal ? "/goals?new=1" : "/dashboard");
  }
  if (done) return <a href="/dashboard">الانتقال إلى لوحة التحكم</a>;
  return (
    <section className="setup">
      <div className="setup-head">
        <span>إعداد الدفتر</span>
        <bdi>
          {step + 1} / {steps.length}
        </bdi>
      </div>
      <progress aria-label="تقدم الإعداد" value={step + 1} max={steps.length} />
      <h1>{steps[step]}</h1>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (pending) return;
          if (step === 3) {
            void finish(false);
            return;
          }
          if (step === 1 || step === 2) {
            setChecking(true);
            setError("");
            try {
              await finance(
                "/onboarding/validate",
                "POST",
                step === 1
                  ? { currency, income: { source, amount: amount.trim() } }
                  : { items: planItems("percentage", draft) },
              );
            } catch (err) {
              setError(friendlyError(err));
              return;
            } finally {
              setChecking(false);
            }
          }
          if (step === 2) setPlan(true);
          go(step + 1);
        }}
      >
        {step === 0 && (
          <>
            <p>
              ستظهر ملخصاتك بهذه العملة. يمكنك عرض كل عملة على حدة من لوحة
              التحكم.
            </p>
            <label>
              العملة المفضلة
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                {currencies.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          </>
        )}
        {step === 1 && (
          <>
            <p>
              أدخل مبلغاً استلمته هذا الشهر. سيُسجّل مرة واحدة بتاريخ اليوم، ويمكنك
              إضافة مصادر أخرى لاحقاً.
            </p>
            <label>
              مصدر الدخل
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                <Choices options={sources} />
              </select>
            </label>
            <label>
              الدخل الشهري ({currency})
              <input
                dir="ltr"
                inputMode="decimal"
                maxLength={40}
                placeholder="0"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
          </>
        )}
        {step === 2 && (
          <>
            <p>
              وزّع 100٪ من دخل الشهر على التصنيفات. يمكنك تعديل النسب أو اختيار
              مبالغ ثابتة لاحقاً.
            </p>
            <AllocationFields
              {...{ draft, categories, currency }}
              mode="percentage"
              change={setDraft}
            />
          </>
        )}
        {step === 3 && (
          <>
            <p>
              يُخصّص حساب رئيسي للعملة المختارة. أدخل الرصيد قبل الدخل الذي سجّلته
              في الخطوة السابقة لتجنّب احتسابه مرتين.
            </p>
            <label>
              اسم الحساب
              <input
                required
                maxLength={80}
                placeholder="مثلاً، محفظتي"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              نوع الحساب
              <select value={type} onChange={(e) => setType(e.target.value)}>
                <Choices options={accountTypes} />
              </select>
            </label>
            <label>
              الرصيد الافتتاحي ({currency})
              <input
                dir="ltr"
                required
                inputMode="decimal"
                maxLength={40}
                value={opening}
                onChange={(e) => setOpening(e.target.value)}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={createGoal}
                onChange={(e) => setCreateGoal(e.target.checked)}
              />{" "}
              إعداد هدف ادخار بعد فتح الدفتر (اختياري)
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="tools">
          <button disabled={pending}>
            {step === 3 ? "حفظ وفتح الدفتر" : "متابعة"}
          </button>
          {step > 0 && (
            <button
              type="button"
              className="quiet"
              disabled={pending}
              onClick={() => {
                setError("");
                go(step - 1);
              }}
            >
              رجوع
            </button>
          )}
          <button
            type="button"
            className="text-action"
            disabled={pending}
            onClick={() => {
              setError("");
              if (!step) {
                void finish(true, true);
                return;
              }
              if (step === 3) {
                void finish(true);
                return;
              }
              if (step === 1) setAmount("");
              if (step === 2) setPlan(false);
              go(step + 1);
            }}
          >
            {step === 0
              ? "تخطّي الإعداد"
              : step === 3
                ? "استخدام الحساب الرئيسي"
                : "تخطّي الخطوة"}
          </button>
        </div>
      </form>
    </section>
  );
}
