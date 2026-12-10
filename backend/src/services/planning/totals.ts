import type { ClientSession } from "mongoose";
import { Ledger } from "../../models/finance.js";
import { oid } from "../finance/common.js";
import type { Currency } from "../../utils/money.js";
import type { Window } from "./period.js";

type Group = {
  _id: { type: "expense" | "income"; category: string | null; salary: boolean };
  total: string;
  month: string;
  previous: string;
  comparison: string;
  day: string;
  week: string;
};
export async function summarize(
  userId: string,
  currency: Currency,
  period: Window,
  session: ClientSession,
) {
  const value = { $toDecimal: "$amount" };
  const sum = (from: string, to = period.end) => ({
    $sum: {
      $cond: [
        { $and: [{ $gte: ["$date", from] }, { $lte: ["$date", to] }] },
        value,
        0,
      ],
    },
  });
  const groups = await Ledger.aggregate<Group>([
    {
      $match: {
        userId: oid(userId),
        currency,
        type: { $in: ["income", "expense"] },
        date: { $lte: period.end },
      },
    },
    {
      $group: {
        _id: {
          type: "$type",
          category: { $toString: "$categoryId" },
          salary: { $eq: ["$source", "salary"] },
        },
        total: { $sum: value },
        month: sum(period.first),
        previous: sum(period.previous + "-01", period.previousLast),
        comparison: sum(period.previous + "-01", period.comparisonEnd),
        day: sum(period.end),
        week: sum(period.weekStart),
      },
    },
    {
      $project: {
        total: { $toString: "$total" },
        month: { $toString: "$month" },
        previous: { $toString: "$previous" },
        comparison: { $toString: "$comparison" },
        day: { $toString: "$day" },
        week: { $toString: "$week" },
      },
    },
  ]).session(session);
  const result = {
    balance: 0n,
    income: 0n,
    salary: 0n,
    expenses: 0n,
    previousIncome: 0n,
    previousExpenses: 0n,
    day: 0n,
    week: 0n,
    spending: new Map<string, bigint>(),
    priorSpending: new Map<string, bigint>(),
    comparison: new Map<string, bigint>(),
  };
  for (const row of groups) {
    const amount = BigInt(row.month);
    if (row._id.type === "income") {
      result.balance += BigInt(row.total);
      result.income += amount;
      result.previousIncome += BigInt(row.previous);
      if (row._id.salary) result.salary += amount;
    } else {
      result.balance -= BigInt(row.total);
      result.expenses += amount;
      result.day += BigInt(row.day);
      result.week += BigInt(row.week);
      result.previousExpenses += BigInt(row.comparison);
      const id = String(row._id.category);
      result.spending.set(id, amount);
      result.priorSpending.set(id, BigInt(row.previous));
      result.comparison.set(id, BigInt(row.comparison));
    }
  }
  return result;
}
export type Totals = Awaited<ReturnType<typeof summarize>>;
