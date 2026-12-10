import { randomUUID } from "node:crypto";
import type { ClientSession } from "mongoose";
import { Budget, BudgetPlan } from "../../models/budget.js";
import { Category } from "../../models/category.js";
import type { PlanInput } from "../../validators/planning.js";
import type { Currency } from "../../utils/money.js";
import { invalid, minor, missing, stale, write } from "../finance/common.js";
import { monthWindow, todayIn } from "./period.js";

export async function loadPlans(
  userId: string,
  currency: Currency,
  month: string,
  previous: string,
  session: ClientSession,
) {
  const plans = await BudgetPlan.find({
    userId,
    currency,
    month: { $lte: month },
  })
    .sort({ month: -1 })
    .limit(2)
    .session(session)
    .lean();
  const rows = await Budget.find({
    userId,
    currency,
    month: { $in: plans.map((p) => p.month) },
  })
    .sort({ categoryId: 1 })
    .session(session)
    .setOptions({ useBigInt64: true })
    .lean();
  function forMonth(key: string) {
    const plan = plans.find((p) => p.month <= key);
    if (!plan || (plan.mode === "fixed" && plan.month !== key)) return null;
    return { ...plan, items: rows.filter((r) => r.month === plan.month) };
  }
  return { current: forMonth(month), prior: forMonth(previous) };
}
export type Plan = Awaited<ReturnType<typeof loadPlans>>["current"];
export function validateShares(items: { percent: number }[]) {
  const total = items.reduce((sum, item) => sum + item.percent, 0);
  if (total !== 100)
    throw invalid("مجموع النسب " + total + "٪. يجب أن يكون المجموع 100٪.");
}

export async function storePlan(
  userId: string,
  input: PlanInput,
  session: ClientSession,
) {
  const { currency, month, mode, items, carryForward } = input;
  const { previous } = monthWindow(month, todayIn(input.timezone));
  const { current } = await loadPlans(
    userId,
    currency,
    month,
    previous,
    session,
  );
  if ((current?.revision ?? null) !== input.revision) throw stale();
  const ids = items.map((i) => i.categoryId);
  if (new Set(ids).size !== ids.length)
    throw invalid("اختر كل تصنيف مرة واحدة.");
  if (input.mode === "percentage") validateShares(input.items);
  const categories = await Category.countDocuments({
    userId,
    _id: { $in: ids },
    type: "expense",
    isArchived: false,
  }).session(session);
  if (categories !== ids.length) throw missing();
  const filter = { userId, currency, month };
  const rows = items.map((item) => {
    const amount = "amount" in item ? minor(item.amount, currency) : 0n;
    if ("amount" in item && amount === 0n)
      throw invalid("أدخل مبلغاً أكبر من صفر أو اترك الخانة فارغة.");
    return {
      ...filter,
      categoryId: item.categoryId,
      amount,
      percent: "percent" in item ? item.percent : 0,
      alertPercent: item.alertPercent,
    };
  });
  await BudgetPlan.updateOne(
    filter,
    { $set: { mode, carryForward, revision: randomUUID() } },
    { upsert: true, session },
  );
  await Budget.deleteMany(filter, { session });
  await Budget.insertMany(rows, { session });
}
export function savePlan(userId: string, input: PlanInput) {
  return write(userId, (session) => storePlan(userId, input, session));
}

// Distribute residual minor units to the largest fractional shares in stable category order.
export function allocations(plan: Plan, income: bigint) {
  const amounts = new Map<string, bigint>();
  if (!plan) return amounts;
  const shares = plan.items.map((row) => {
    const product = income * BigInt(row.percent);
    const id = String(row.categoryId);
    amounts.set(id, plan.mode === "fixed" ? row.amount : product / 100n);
    return { id, remainder: Number(product % 100n) };
  });
  if (plan.mode === "percentage") {
    let left =
      income - Array.from(amounts.values()).reduce((a, b) => a + b, 0n);
    shares.sort((a, b) => b.remainder - a.remainder);
    for (const { id } of shares) {
      if (left <= 0n) break;
      amounts.set(id, amounts.get(id)! + 1n);
      left--;
    }
  }
  return amounts;
}
