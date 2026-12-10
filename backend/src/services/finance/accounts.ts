import mongoose from "mongoose";
import type { z } from "zod";
import { Account, Ledger } from "../../models/finance.js";
import * as v from "../../validators/finance.js";
import { formatMinorUnits, type Currency } from "../../utils/money.js";
import { minor, missing, oid, revision, write } from "./common.js";
export function opening(value: string, currency: Currency) {
  return value.startsWith("-")
    ? -minor(value.slice(1), currency)
    : minor(value, currency);
}
export function createAccount(userId: string, data: z.infer<typeof v.account>) {
  return write(userId, async (tx) => {
    const row = new Account({
      ...data,
      userId,
      openingBalance: opening(data.openingBalance, data.currency),
    });
    await row.save({ session: tx });
    return { id: row.id };
  });
}
export function editAccount(
  userId: string,
  id: string,
  data: z.infer<typeof v.accountEdit>,
) {
  return write(userId, async (tx) => {
    const row = await Account.findOne({
      _id: id,
      userId,
      isDeleted: { $ne: true },
    }).session(tx);
    if (!row) throw missing();
    revision(row.__v, data.version);
    row.set({
      name: data.name,
      type: data.type,
      color: data.color,
      isArchived: data.isArchived,
      openingBalance: opening(data.openingBalance, row.currency),
    });
    await row.save({ session: tx });
  });
}
export function removeAccount(userId: string, id: string, version: number) {
  return write(userId, async (tx) => {
    const row = await Account.findOne({
      _id: id,
      userId,
      isDeleted: { $ne: true },
    }).session(tx);
    if (!row) throw missing();
    revision(row.__v, version);
    const used = await Ledger.exists({
      userId,
      $or: [{ accountId: id }, { fromAccountId: id }, { toAccountId: id }],
    }).session(tx);
    if (used) {
      row.isArchived = true;
      row.isDeleted = true;
      await row.save({ session: tx });
      return { deleted: true };
    }
    await row.deleteOne({ session: tx });
    return { deleted: true };
  });
}
export function balances(userId: string) {
  return mongoose.connection.transaction(
    async (session) => {
      const accounts = await Account.find({ userId, isDeleted: { $ne: true } })
        .sort({ isArchived: 1, name: 1, _id: 1 })
        .session(session)
        .setOptions({ useBigInt64: true })
        .lean();
      const amount = { $toDecimal: "$amount" };
      const debit = { $multiply: [amount, -1] };
      const changes = await Ledger.aggregate<{
        _id: { account: string | null; currency: Currency };
        value: string;
      }>([
        { $match: { userId: oid(userId) } },
        {
          $project: {
            currency: 1,
            legs: {
              $cond: [
                { $eq: ["$type", "transfer"] },
                [
                  { account: "$fromAccountId", value: debit },
                  { account: "$toAccountId", value: amount },
                ],
                [
                  {
                    account: "$accountId",
                    value: {
                      $cond: [{ $eq: ["$type", "expense"] }, debit, amount],
                    },
                  },
                ],
              ],
            },
          },
        },
        { $unwind: "$legs" },
        {
          $group: {
            _id: {
              account: { $toString: "$legs.account" },
              currency: "$currency",
            },
            sum: { $sum: "$legs.value" },
          },
        },
        { $project: { value: { $toString: "$sum" } } },
      ]).session(session);
      const deltas = new Map(
        changes.map((r) => [
          r._id.account + ":" + r._id.currency,
          BigInt(r.value),
        ]),
      );
      const totals = new Map<Currency, bigint>();
      const items = accounts.map((a) => {
        const currency = a.currency,
          id = String(a._id);
        const balance =
          BigInt(a.openingBalance) + (deltas.get(id + ":" + currency) ?? 0n);
        totals.set(currency, (totals.get(currency) ?? 0n) + balance);
        return {
          id,
          name: a.name,
          color: a.color,
          currency,
          type: a.type,
          isArchived: a.isArchived,
          hasTransactions: deltas.has(id + ":" + currency),
          version: a.__v,
          openingBalance: formatMinorUnits(a.openingBalance, currency),
          balance: formatMinorUnits(balance, currency),
        };
      });
      const unassigned = changes
        .filter((r) => !r._id.account)
        .map((r) => {
          const currency = r._id.currency;
          totals.set(currency, (totals.get(currency) ?? 0n) + BigInt(r.value));
          return {
            currency,
            balance: formatMinorUnits(BigInt(r.value), currency),
          };
        });
      return {
        items,
        unassigned,
        totals: Array.from(totals, ([currency, n]) => ({
          currency,
          balance: formatMinorUnits(n, currency),
        })),
      };
    },
    { readConcern: { level: "snapshot" } },
  );
}
