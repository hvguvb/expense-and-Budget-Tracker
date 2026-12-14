import { createHash } from "node:crypto";
import type { ClientSession, HydratedDocument } from "mongoose";
import {
  Account,
  Ledger,
  Income,
  Expense,
  Transfer,
  CreationRequest,
  type LedgerFields,
  type Kind,
} from "../../models/finance.js";
import { Category } from "../../models/category.js";
import { GoalContribution } from "../../models/goals.js";
import type { Entry, selected } from "../../validators/finance.js";
import type { z } from "zod";
import { formatMinorUnits } from "../../utils/money.js";
import { AuthError } from "../../utils/authError.js";
import { invalid, minor, missing, revision, write } from "./common.js";
import { removeReceipt } from "./receiptFiles.js";
import { ensureDefault } from "./defaults.js";
type Row = HydratedDocument<LedgerFields>;
export function display(row: LedgerFields & { _id: unknown; __v: number }) {
  return {
    id: String(row._id),
    type: row.type,
    amount: formatMinorUnits(BigInt(row.amount), row.currency),
    currency: row.currency,
    date: row.date,
    note: row.note,
    categoryId: row.categoryId ? String(row.categoryId) : null,
    accountId: row.accountId ? String(row.accountId) : null,
    fromAccountId: row.fromAccountId ? String(row.fromAccountId) : null,
    toAccountId: row.toAccountId ? String(row.toAccountId) : null,
    source: row.source,
    isRecurring: row.isRecurring,
    isDemo: Boolean(row.isDemo),
    recurrenceRule: row.recurrenceRule,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    version: row.__v,
    receipt: row.receipt
      ? {
          filename: row.receipt.filename,
          mime: row.receipt.mime,
          size: row.receipt.size,
          url: `/api/v1/receipts/${String(row._id)}`,
        }
      : null,
  };
}
async function owned(
  userId: string,
  id: string,
  type?: Kind,
  tx?: ClientSession,
) {
  const row = await Ledger.findOne({
    _id: id,
    userId,
    ...(type ? { type } : {}),
  }).session(tx ?? null);
  if (!row) throw missing();
  return row;
}
export async function detail(userId: string, id: string, type?: Kind) {
  return display(await owned(userId, id, type));
}
async function usableCategory(
  userId: string,
  id: string,
  type: Kind,
  tx: ClientSession,
  original?: Row,
) {
  if (type === "transfer") throw invalid("التحويل بلا تصنيف.");
  const c = await Category.findOne({ _id: id, userId, type }).session(tx);
  if (!c) throw missing();
  if (c.isArchived && String(original?.categoryId) !== id)
    throw invalid("التصنيف مؤرشف.");
}
export async function fields(
  userId: string,
  data: Entry,
  tx: ClientSession,
  original?: Row,
) {
  const amount = minor(data.amount, data.currency);
  if (data.type !== "transfer" && !data.accountId) {
    const account = await ensureDefault(userId, data.currency, tx);
    data = { ...data, accountId: String(account._id) };
  }
  if (amount <= 0n) throw invalid("أدخل مبلغاً أكبر من صفر.");
  if (data.type === "transfer" && data.fromAccountId === data.toAccountId)
    throw invalid("اختر حسابين مختلفين للتحويل.");
  const ids =
    data.type === "transfer"
      ? [data.fromAccountId, data.toAccountId]
      : data.accountId
        ? [data.accountId]
        : [];
  if (ids.length) {
    const accounts = await Account.find({
      userId,
      _id: { $in: ids },
    }).session(tx);
    if (accounts.length !== ids.length) throw missing();
    const oldIds = [
      original?.accountId,
      original?.fromAccountId,
      original?.toAccountId,
    ].map(String);
    if (accounts.some((a) => a.isDeleted && !oldIds.includes(a.id)))
      throw missing();
    if (
      accounts.some(
        (a) =>
          a.currency !== data.currency ||
          (a.isArchived && !oldIds.includes(a.id)),
      )
    )
      throw invalid("تحقق من عملة الحساب ومن أنه غير مؤرشف.");
  }
  if (data.type !== "transfer")
    await usableCategory(userId, data.categoryId, data.type, tx, original);
  return { ...data, amount };
}
function asInput(row: Row): Entry {
  const base = {
    amount: formatMinorUnits(row.amount, row.currency),
    currency: row.currency,
    date: row.date,
    note: row.note,
  };
  if (row.type === "transfer")
    return {
      ...base,
      type: "transfer",
      fromAccountId: String(row.fromAccountId),
      toAccountId: String(row.toAccountId),
    };
  const refs = {
    accountId: row.accountId ? String(row.accountId) : null,
    categoryId: String(row.categoryId),
  };
  return row.type === "income"
    ? {
        ...base,
        ...refs,
        type: "income",
        source: row.source as Extract<Entry, { type: "income" }>["source"],
      }
    : { ...base, ...refs, type: "expense" };
}
export function createEntry(
  userId: string,
  input: Entry | { duplicate: string },
  key: string,
) {
  return write(userId, async (tx) => {
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(input))
      .digest("hex");
    const prior = await CreationRequest.findOne({ userId, key }).session(tx);
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        throw new AuthError(409, "استُخدم مفتاح الطلب لعملية مختلفة.");
      const original = await Ledger.findOne({
        _id: prior.transactionId,
        userId,
      }).session(tx);
      if (!original) throw new AuthError(410, "حُذفت المعاملة السابقة.");
      return display(original);
    }
    const copied =
      "duplicate" in input
        ? await owned(userId, input.duplicate, undefined, tx)
        : null;
    const data = "duplicate" in input ? asInput(copied!) : input;
    const model = { income: Income, expense: Expense, transfer: Transfer }[
      data.type
    ];
    const row = new model({
      ...(await fields(userId, data, tx)),
      userId,
      isDemo: copied?.isDemo ?? false,
    });
    await row.save({ session: tx });
    await new CreationRequest({
      userId,
      key,
      fingerprint,
      transactionId: row._id,
    }).save({ session: tx });
    return display(row);
  });
}
export function editEntry(
  userId: string,
  id: string,
  data: Entry,
  version: number,
  type?: Kind,
) {
  return write(userId, async (tx) => {
    const row = await owned(userId, id, type, tx);
    revision(row.__v, version);
    if (
      await GoalContribution.exists({ userId, transactionId: row._id }).session(
        tx,
      )
    )
      throw invalid("تحويل الادخار مرتبط بهدف ولا يمكن تعديله.");
    if (row.type !== data.type) throw invalid("لا يمكن تغيير نوع العملية.");
    row.set(await fields(userId, data, tx, row));
    await row.save({ session: tx });
    return display(row);
  });
}
export async function deleteEntry(
  userId: string,
  id: string,
  version: number,
  type?: Kind,
) {
  const key = await write(userId, async (tx) => {
    const row = await owned(userId, id, type, tx);
    revision(row.__v, version);
    if (
      await GoalContribution.exists({ userId, transactionId: row._id }).session(
        tx,
      )
    )
      throw invalid("تحويل الادخار مرتبط بهدف ولا يمكن حذفه.");
    await row.deleteOne({ session: tx });
    return row.receipt?.key;
  });
  await removeReceipt(key);
}
export async function bulkEntries(
  userId: string,
  items: z.infer<typeof selected>,
  categoryId?: string,
) {
  const result = await write(userId, async (tx) => {
    const rows = await Ledger.find({
      userId,
      _id: { $in: items.map((x) => x.id) },
    }).session(tx);
    if (rows.length !== items.length) throw missing();
    if (
      await GoalContribution.exists({
        userId,
        transactionId: { $in: rows.map((row) => row._id) },
      }).session(tx)
    )
      throw invalid("تحويل الادخار مرتبط بهدف ولا يمكن تغييره.");
    const versions = new Map(items.map((x) => [x.id, x.version]));
    for (const row of rows) revision(row.__v, versions.get(row.id)!);
    if (categoryId) {
      const type = rows[0]!.type;
      if (type === "transfer" || rows.some((r) => r.type !== type))
        throw invalid("اختر معاملات دخل أو مصروف من النوع نفسه.");
      await usableCategory(userId, categoryId, type, tx);
      await Ledger.updateMany(
        { userId, _id: { $in: items.map((x) => x.id) } },
        { $set: { categoryId }, $inc: { __v: 1 } },
        { session: tx },
      );
    } else
      await Ledger.deleteMany(
        { userId, _id: { $in: items.map((x) => x.id) } },
        { session: tx },
      );
    return {
      count: rows.length,
      keys: categoryId ? [] : rows.map((row) => row.receipt?.key),
    };
  });
  await Promise.all(result.keys.map(removeReceipt));
  return { count: result.count };
}
