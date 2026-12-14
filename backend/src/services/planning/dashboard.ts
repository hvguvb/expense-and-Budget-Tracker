import { User } from "../../models/user.js";
import mongoose from "mongoose";
import type { z } from "zod";
import { Category } from "../../models/category.js";
import { Ledger } from "../../models/finance.js";
import { formatMinorUnits } from "../../utils/money.js";
import type { period } from "../../validators/planning.js";
import { monthWindow, percent, todayIn } from "./period.js";
import { loadPlans } from "./plans.js";
import { progress } from "./progress.js";
import { summarize } from "./totals.js";
import { currencyBalances } from "./currencies.js";

export async function dashboard(userId: string, query: z.infer<typeof period>) {
  const { currency, month, timezone } = query;
  const user = await User.findById(userId)
    .select("firstDayOfWeek budgetPreferences")
    .lean();
  const window = monthWindow(
    month,
    todayIn(timezone),
    user?.firstDayOfWeek ?? 6,
  );
  const money = (n: bigint) => formatMinorUnits(n, currency);
  return mongoose.connection.transaction(
    async (session) => {
      const totals = await summarize(userId, currency, window, session);
      const balances = await currencyBalances(userId, window.end, session);
      const { current, prior } = await loadPlans(
        userId,
        currency,
        month,
        window.previous,
        session,
      );
      const budget = progress(current, prior, totals, window, currency);
      if (!current)
        budget.carryForward = user?.budgetPreferences?.carryForward ?? false;
      const cats = await Category.find({ userId, type: "expense" })
        .select("nameArabic")
        .session(session)
        .lean();
      const names = new Map(cats.map((c) => [String(c._id), c.nameArabic]));
      const demo = !!(await Ledger.exists({ userId, isDemo: true }).session(
        session,
      ));
      const empty = !(await Ledger.exists({
        userId,
        type: { $in: ["expense", "income"] },
      }).session(session));
      const { balance, income, salary, expenses, previousExpenses, day, week } =
        totals;
      const savings = income - expenses;
      const change = percent(expenses - previousExpenses, previousExpenses);
      const insights: string[] = [];
      if (change !== null && expenses !== previousExpenses) {
        const direction = expenses > previousExpenses ? "ارتفع" : "انخفض";
        insights.push(
          direction +
            " الإنفاق بنسبة " +
            change.replace("-", "") +
            "٪ مقارنة بالفترة المقابلة من الشهر الماضي.",
        );
      }
      let highest = 0n,
        topId: string | null = null;
      for (const [id, value] of totals.spending) {
        if (value > highest) {
          highest = value;
          topId = id;
        }
        const priorAmount = totals.comparison.get(id) ?? 0n;
        if (priorAmount > 0n && value >= priorAmount * 2n && names.has(id))
          insights.push(
            "بلغ الإنفاق على " +
              names.get(id) +
              " ضعف الفترة المقابلة من الشهر الماضي أو أكثر.",
          );
      }
      if (expenses > income)
        insights.push(
          "تجاوزت مصروفات الشهر دخلك بمقدار " +
            money(expenses - income) +
            " " +
            currency +
            ".",
        );
      return {
        month,
        currency,
        balances,
        end: window.end,
        current: window.current,
        weekStart: window.weekStart,
        comparisonEnd: window.comparisonEnd,
        balance: money(balance),
        income: money(income),
        salary: money(salary),
        additional: money(income - salary),
        expenses: money(expenses),
        day: money(day),
        week: money(week),
        savings: money(savings),
        savingsRate: percent(savings, income),
        previousExpenses: money(previousExpenses),
        change,
        highest: topId ? { categoryId: topId, amount: money(highest) } : null,
        hasActivity: !!(income || expenses),
        empty,
        demo,
        budget,
        insights,
      };
    },
    { readConcern: { level: "snapshot" } },
  );
}
