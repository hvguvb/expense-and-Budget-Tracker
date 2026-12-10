import type { ClientSession } from "mongoose";
import { Ledger } from "../../models/finance.js";
import { formatMinorUnits, type Currency } from "../../utils/money.js";
import { oid } from "../finance/common.js";

export async function currencyBalances(
  userId: string,
  end: string,
  session: ClientSession,
) {
  const rows = await Ledger.aggregate<{
    _id: Currency;
    income: string;
    expenses: string;
  }>([
    {
      $match: {
        userId: oid(userId),
        date: { $lte: end },
        type: { $in: ["income", "expense"] },
      },
    },
    {
      $group: {
        _id: "$currency",
        income: {
          $sum: {
            $cond: [{ $eq: ["$type", "income"] }, { $toDecimal: "$amount" }, 0],
          },
        },
        expenses: {
          $sum: {
            $cond: [
              { $eq: ["$type", "expense"] },
              { $toDecimal: "$amount" },
              0,
            ],
          },
        },
      },
    },
    { $sort: { _id: 1 } },
    {
      $project: {
        income: { $toString: "$income" },
        expenses: { $toString: "$expenses" },
      },
    },
  ]).session(session);
  return rows.map((row) => ({
    currency: row._id,
    balance: formatMinorUnits(
      BigInt(row.income) - BigInt(row.expenses),
      row._id,
    ),
  }));
}
