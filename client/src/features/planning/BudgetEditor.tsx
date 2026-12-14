import { carryForwardDefault } from "../settings/preferences";
import { useState } from "react";
import { Modal } from "../finance/Common";
import { finance, type Actions } from "../finance/data";
import { AllocationFields } from "./AllocationFields";
import {
  expenseCategories,
  initialDraft,
  planItems,
  timezone,
  type Mode,
  type Summary,
} from "./data";

export function BudgetEditor({
  data,
  run,
  busy,
  report,
  close,
}: Actions & { report: Summary; close: () => void }) {
  const { currency, month, budget } = report;
  const [mode, setMode] = useState<Mode>(budget.mode);
  const [carry, setCarry] = useState(
    budget.revision ? budget.carryForward : carryForwardDefault,
  );
  const [categories] = useState(() => expenseCategories(data.categories));
  const [revision] = useState(budget.revision);
  const [draft, setDraft] = useState(() => initialDraft(categories, budget));
  const [error, setError] = useState("");
  return (
    <Modal title={"ميزانية " + month} busy={busy} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          const items = planItems(mode, draft);
          if (!items.length) {
            setError("حدّد تصنيفاً واحداً على الأقل.");
            return;
          }
          const body = {
            month,
            currency,
            timezone: timezone(),
            mode,
            carryForward: carry,
            items,
            revision,
          };
          if (
            await run(() => finance("/budgets", "PUT", body), "حُفظت الميزانية.")
          )
            close();
        }}
      >
        <label>
          طريقة التوزيع
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
          >
            <option value="percentage">نسب تلقائية من الدخل</option>
            <option value="fixed">مبالغ ثابتة لهذا الشهر</option>
          </select>
        </label>
        <p>
          {mode === "percentage"
            ? "وزّع 100٪ من إجمالي الدخل. تسري النسب من هذا الشهر حتى تحفظ خطة جديدة."
            : "اترك الخانة فارغة للتصنيفات التي لا تريد تحديد ميزانية لها."}
        </p>
        <AllocationFields
          {...{ categories, draft, currency, mode }}
          change={setDraft}
          thresholds
        />
        <label className="check">
          <input
            type="checkbox"
            checked={carry}
            onChange={(e) => setCarry(e.target.checked)}
          />
          ترحيل المتبقي من المبلغ الأساسي إلى الشهر التالي فقط
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>حفظ الميزانية</button>
      </form>
    </Modal>
  );
}
