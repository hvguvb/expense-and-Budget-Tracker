import { formatMinorUnits, type Currency } from "../../utils/money.js";
import { allocations, type Plan } from "./plans.js";
import { percent, rounded, type Window } from "./period.js";
import type { Totals } from "./totals.js";

export function progress(
  current: Plan,
  prior: Plan,
  totals: Totals,
  window: Window,
  currency: Currency,
) {
  const base = allocations(current, totals.income);
  const past = allocations(prior, totals.previousIncome);
  const money = (v: bigint) => formatMinorUnits(v, currency);
  const currentRows = new Map(
    current?.items.map((row) => [String(row.categoryId), row]),
  );
  const priorRows = new Map(
    prior?.items.map((row) => [String(row.categoryId), row]),
  );
  const ids = new Set([
    ...base.keys(),
    ...(prior?.carryForward ? past.keys() : []),
  ]);
  let total = 0n;
  const items = [];
  for (const categoryId of ids) {
    const row = currentRows.get(categoryId);
    const unused =
      (past.get(categoryId) ?? 0n) -
      (totals.priorSpending.get(categoryId) ?? 0n);
    const carry = prior?.carryForward && unused > 0n ? unused : 0n;
    if (!row && !carry) continue;
    const allocation = base.get(categoryId) ?? 0n;
    const limit = allocation + carry;
    const spent = totals.spending.get(categoryId) ?? 0n;
    const projected = rounded(
      spent * BigInt(window.days),
      BigInt(window.elapsed),
    );
    const threshold =
      row?.alertPercent ?? priorRows.get(categoryId)?.alertPercent ?? 80;
    const warnings: string[] = [];
    if (spent > limit) warnings.push("تجاوزت الميزانية");
    else if (limit > 0n && spent === limit)
      warnings.push("استُخدمت الميزانية بالكامل (100٪)");
    else if (limit > 0n && spent * 100n >= limit * BigInt(threshold))
      warnings.push("بلغ الإنفاق " + threshold + "٪ أو أكثر");
    if (
      window.current &&
      window.elapsed < window.days &&
      projected > limit &&
      spent < limit
    )
      warnings.push("يُقدّر أن يتجاوز الإنفاق الميزانية بنهاية الشهر");
    total += limit;
    items.push({
      categoryId,
      alertPercent: threshold,
      percent: row?.percent ?? 0,
      allocation: money(allocation),
      amount: money(limit),
      spent: money(spent),
      remaining: money(limit - spent),
      projected: money(projected),
      used: percent(spent, limit),
      carry: money(carry),
      warnings,
      hasCarry: carry > 0n,
      configured: !!row,
    });
  }
  return {
    revision: current?.revision ?? null,
    mode: current?.mode ?? "percentage",
    carryForward: current?.carryForward ?? false,
    inherited: !!current && current.month !== window.month,
    items,
    total: money(total),
    remaining: items.length ? money(total - totals.expenses) : null,
  };
}
