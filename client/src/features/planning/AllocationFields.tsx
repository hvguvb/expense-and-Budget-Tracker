import type { Category } from "../finance/data";
import { Tag } from "../finance/Common";
import type { Draft, Mode } from "./data";
interface Props {
  categories: Category[];
  draft: Draft;
  change: (value: Draft) => void;
  mode: Mode;
  currency: string;
  thresholds?: boolean;
}
export function AllocationFields({
  categories,
  draft,
  mode,
  change,
  thresholds,
  currency,
}: Props) {
  const label = mode === "fixed" ? "المبلغ (" + currency + ")" : "النسبة ٪";
  return (
    <div className={"allocations" + (thresholds ? " with-thresholds" : "")}>
      <div className="allocation-line">
        <strong>التصنيف</strong>
        <strong>{label}</strong>
        {thresholds && <strong>التنبيه ٪</strong>}
      </div>
      {categories.map((c) => {
        const row = draft[c._id]!;
        const update = (key: keyof typeof row, value: string) =>
          change({ ...draft, [c._id]: { ...row, [key]: value } });
        return (
          <div className="allocation-line" key={c._id}>
            <Tag c={c} />
            <input
              aria-label={label + " " + c.nameArabic}
              placeholder="—"
              dir="ltr"
              type={mode === "percentage" ? "number" : "text"}
              min="0"
              max={mode === "percentage" ? 100 : undefined}
              maxLength={40}
              inputMode={mode === "percentage" ? "numeric" : "decimal"}
              value={row[mode]}
              onChange={(e) => update(mode, e.target.value)}
            />
            {thresholds && (
              <input
                aria-label={"نسبة التنبيه " + c.nameArabic}
                dir="ltr"
                type="number"
                min="1"
                max="100"
                required={!!row[mode]}
                value={row.threshold}
                onChange={(e) => update("threshold", e.target.value)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
