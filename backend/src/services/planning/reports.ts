import { User } from "../../models/user.js";
import mongoose from "mongoose";
import type { z } from "zod";
import { Account, Ledger } from "../../models/finance.js";
import { Category } from "../../models/category.js";
import { Budget, BudgetPlan } from "../../models/budget.js";
import { formatMinorUnits } from "../../utils/money.js";
import type { reportPeriod } from "../../validators/planning.js";
import { oid } from "../finance/common.js";
import { percent, rounded } from "./period.js";
import { allocations } from "./plans.js";

const dayMs = 86400000;
const dateOf = (n: number) => new Date(n).toISOString().slice(0, 10);
const timeOf = (s: string) => Date.parse(s + "T00:00:00Z");
type Group = {
  _id: {
    date: string;
    type: "income" | "expense";
    category: string | null;
    account: string | null;
    source: string | null;
  };
  amount: string;
};

export async function reports(
  userId: string,
  query: z.infer<typeof reportPeriod>,
) {
  const { from, to, currency } = query;
  const user = await User.findById(userId).select("firstDayOfWeek").lean();
  const weekEndDay = ((user?.firstDayOfWeek ?? 6) + 6) % 7;
  const start = timeOf(from),
    end = timeOf(to);
  const days = Math.round((end - start) / dayMs) + 1;
  const previous = {
    from: dateOf(start - days * dayMs),
    to: dateOf(start - dayMs),
  };
  const money = (value: bigint) => formatMinorUnits(value, currency);
  const priorMonth = dateOf(timeOf(from.slice(0, 7) + "-01") - dayMs).slice(
    0,
    7,
  );
  const scanFrom = [previous.from, priorMonth + "-01"].sort()[0];
  return mongoose.connection.transaction(
    async (session) => {
      const rows = await Ledger.aggregate<Group>([
        {
          $match: {
            userId: oid(userId),
            currency,
            type: { $in: ["income", "expense"] },
            date: { $gte: scanFrom, $lte: to },
          },
        },
        {
          $group: {
            _id: {
              date: "$date",
              type: "$type",
              category: { $toString: "$categoryId" },
              account: { $toString: "$accountId" },
              source: "$source",
            },
            amount: { $sum: { $toDecimal: "$amount" } },
          },
        },
        { $project: { amount: { $toString: "$amount" } } },
      ]).session(session);
      const plans = await BudgetPlan.find({
        userId,
        currency,
        month: { $lte: to.slice(0, 7) },
      })
        .sort({ month: -1 })
        .session(session)
        .lean();
      const planRows = await Budget.find({
        userId,
        currency,
        month: { $in: plans.map((p) => p.month) },
      })
        .sort({ categoryId: 1 })
        .session(session)
        .setOptions({ useBigInt64: true })
        .lean();
      const planFor = (month: string) => {
        const plan = plans.find((p) => p.month <= month);
        if (!plan || (plan.mode === "fixed" && plan.month !== month))
          return null;
        return {
          ...plan,
          items: planRows.filter((row) => row.month === plan.month),
        };
      };
      const categories = await Category.find({ userId })
        .select("nameArabic color")
        .session(session)
        .lean();
      const accounts = await Account.find({ userId })
        .select("name isDeleted")
        .session(session)
        .lean();
      const highest = await Ledger.findOne({
        userId,
        currency,
        type: "expense",
        date: { $gte: from, $lte: to },
      })
        .sort({ amount: -1, date: 1, _id: 1 })
        .session(session)
        .setOptions({ useBigInt64: true })
        .lean();
      const categoryNames = new Map(
        categories.map((c) => [String(c._id), c.nameArabic]),
      );
      const categoryColors = new Map(
        categories.map((c) => [String(c._id), c.color]),
      );
      const accountNames = new Map(
        accounts.map((a) => [
          String(a._id),
          a.isDeleted ? "حساب محذوف" : a.name,
        ]),
      );
      let income = 0n,
        expenses = 0n,
        priorIncome = 0n,
        priorExpenses = 0n;
      const cats = new Map<string, bigint>(),
        accts = new Map<string, bigint>(),
        sources = new Map<string, bigint>(),
        daily = new Map<string, bigint>();
      const dailyCategories = new Map<string, Map<string, bigint>>();
      const months = new Map<string, { income: bigint; expenses: bigint }>();
      const budgetMonths = new Map<
        string,
        { income: bigint; spending: Map<string, bigint> }
      >();
      const add = (map: Map<string, bigint>, key: string, value: bigint) =>
        map.set(key, (map.get(key) ?? 0n) + value);
      for (const row of rows) {
        const n = BigInt(row.amount),
          { date, type, category, account, source } = row._id;
        const budgetMonth = date.slice(0, 7);
        const budgetValues = budgetMonths.get(budgetMonth) ?? {
          income: 0n,
          spending: new Map<string, bigint>(),
        };
        if (type === "income") budgetValues.income += n;
        else add(budgetValues.spending, category ?? "", n);
        budgetMonths.set(budgetMonth, budgetValues);
        if (date < from) {
          if (date >= previous.from) {
            if (type === "income") priorIncome += n;
            else priorExpenses += n;
          }
          continue;
        }
        const month = date.slice(0, 7),
          m = months.get(month) ?? { income: 0n, expenses: 0n };
        if (type === "income") {
          income += n;
          m.income += n;
          add(sources, source ?? "other", n);
        } else {
          expenses += n;
          m.expenses += n;
          add(cats, category ?? "", n);
          add(accts, account ?? "", n);
          add(daily, date, n);
          const values = dailyCategories.get(date) ?? new Map<string, bigint>();
          add(values, category ?? "", n);
          dailyCategories.set(date, values);
        }
        months.set(month, m);
      }
      const weeklySpending: {
        from: string;
        to: string;
        amount: string;
        categories: { categoryId: string; amount: string }[];
      }[] = [];
      let cursor = start;
      while (cursor <= end) {
        const weekday = new Date(cursor).getUTCDay();
        const weekEnd = Math.min(
          end,
          cursor + ((weekEndDay - weekday + 7) % 7) * dayMs,
        );
        let amount = 0n;
        const byCategory = new Map<string, bigint>();
        for (let d = cursor; d <= weekEnd; d += dayMs) {
          const date = dateOf(d);
          amount += daily.get(date) ?? 0n;
          for (const [id, value] of dailyCategories.get(date) ?? [])
            add(byCategory, id, value);
        }
        weeklySpending.push({
          from: dateOf(cursor),
          to: dateOf(weekEnd),
          amount: money(amount),
          categories: [...byCategory].map(([categoryId, value]) => ({
            categoryId,
            amount: money(value),
          })),
        });
        cursor = weekEnd + dayMs;
      }
      const monthly: { month: string; income: string; expenses: string }[] = [];
      const budgetVsActual: {
        month: string;
        budget: string;
        actual: string;
      }[] = [];
      let currentMonth = from.slice(0, 7);
      while (currentMonth <= to.slice(0, 7)) {
        const first = currentMonth + "-01";
        const next = new Date(timeOf(first));
        next.setUTCMonth(next.getUTCMonth() + 1);
        const last = dateOf(next.getTime() - dayMs);
        const totals = months.get(currentMonth) ?? { income: 0n, expenses: 0n };
        monthly.push({
          month: currentMonth,
          income: money(totals.income),
          expenses: money(totals.expenses),
        });
        if (first >= from && last <= to) {
          const previousMonth = dateOf(timeOf(first) - dayMs).slice(0, 7);
          const currentPlan = planFor(currentMonth),
            previousPlan = planFor(previousMonth);
          const base = allocations(
            currentPlan,
            budgetMonths.get(currentMonth)?.income ?? 0n,
          );
          const priorBase = allocations(
            previousPlan,
            budgetMonths.get(previousMonth)?.income ?? 0n,
          );
          let budget = [...base.values()].reduce((a, b) => a + b, 0n);
          let hasBudget = base.size > 0;
          if (previousPlan?.carryForward)
            for (const [id, value] of priorBase) {
              const unused =
                value -
                (budgetMonths.get(previousMonth)?.spending.get(id) ?? 0n);
              if (unused > 0n) {
                budget += unused;
                hasBudget = true;
              }
            }
          if (hasBudget)
            budgetVsActual.push({
              month: currentMonth,
              budget: money(budget),
              actual: money(totals.expenses),
            });
        }
        currentMonth = dateOf(next.getTime()).slice(0, 7);
      }
      let running = 0n;
      const dailySpending: { date: string; amount: string }[] = [],
        cumulativeSpending: { date: string; amount: string }[] = [];
      for (let d = start; d <= end; d += dayMs) {
        const date = dateOf(d),
          amount = daily.get(date) ?? 0n;
        dailySpending.push({ date, amount: money(amount) });
        cumulativeSpending.push({ date, amount: money((running += amount)) });
      }
      return {
        from,
        to,
        currency,
        previous: {
          ...previous,
          income: money(priorIncome),
          expenses: money(priorExpenses),
          net: money(priorIncome - priorExpenses),
        },
        changes: {
          income: percent(income - priorIncome, priorIncome),
          expenses: percent(expenses - priorExpenses, priorExpenses),
          net: percent(
            income - expenses - (priorIncome - priorExpenses),
            priorIncome >= priorExpenses
              ? priorIncome - priorExpenses
              : priorExpenses - priorIncome,
          ),
        },
        income: money(income),
        expenses: money(expenses),
        net: money(income - expenses),
        savingsRate: percent(income - expenses, income),
        averageDailySpending: money(rounded(expenses, BigInt(days))),
        highestExpense: highest
          ? {
              id: String(highest._id),
              date: highest.date,
              amount: money(highest.amount),
              categoryId: highest.categoryId
                ? String(highest.categoryId)
                : null,
              accountId: highest.accountId ? String(highest.accountId) : null,
              note: highest.note,
            }
          : null,
        categorySpending: [...cats]
          .sort((a, b) =>
            a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] > b[1] ? -1 : 1,
          )
          .map(([categoryId, amount]) => ({
            categoryId,
            name: categoryNames.get(categoryId) ?? "تصنيف محذوف",
            color: categoryColors.get(categoryId) ?? "#808080",
            amount: money(amount),
          })),
        accountSpending: [...accts].map(([accountId, amount]) => ({
          accountId,
          name: accountNames.get(accountId) ?? "حساب محذوف",
          amount: money(amount),
        })),
        incomeSources: [...sources].map(([source, amount]) => ({
          source,
          amount: money(amount),
        })),
        dailySpending,
        weeklySpending,
        monthly,
        cumulativeSpending,
        budgetVsActual,
      };
    },
    { readConcern: { level: "snapshot" } },
  );
}
