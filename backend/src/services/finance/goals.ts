import { createHash } from "node:crypto";
import type { ClientSession } from "mongoose";
import type { z } from "zod";
import { Account, Transfer } from "../../models/finance.js";
import {
  SavingsGoal,
  GoalContribution,
  Debt,
  DebtPayment,
  GoalDebtRequest,
} from "../../models/goals.js";
import * as v from "../../validators/goals.js";
import { formatMinorUnits, maxMinorUnits } from "../../utils/money.js";
import { AuthError } from "../../utils/authError.js";
import { fields } from "./entries.js";
import { invalid, minor, missing, revision, write } from "./common.js";
import { percent, todayIn } from "../planning/period.js";

type Goal = InstanceType<typeof SavingsGoal>;
type DebtRow = InstanceType<typeof Debt>;
const fmtGoal = (g: Goal, timezone = "UTC") => {
  const left =
    g.targetAmount > g.currentAmount ? g.targetAmount - g.currentAmount : 0n;
  let requiredMonthly: string | null = null;
  let requiredDaily: string | null = null;
  if (g.targetDate) {
    const today = todayIn(timezone),
      target = g.targetDate;
    const days = Math.max(
      1,
      Math.floor((Date.parse(target) - Date.parse(today)) / 86400000) + 1,
    );
    requiredDaily = formatMinorUnits(
      (left + BigInt(days) - 1n) / BigInt(days),
      g.currency,
    );
    const months = Math.max(
      1,
      (Number(target.slice(0, 4)) - Number(today.slice(0, 4))) * 12 +
        Number(target.slice(5, 7)) -
        Number(today.slice(5, 7)) +
        1,
    );
    requiredMonthly = formatMinorUnits(
      (left + BigInt(months) - 1n) / BigInt(months),
      g.currency,
    );
  }
  return {
    id: g.id,
    name: g.name,
    currency: g.currency,
    targetAmount: formatMinorUnits(g.targetAmount, g.currency),
    currentAmount: formatMinorUnits(g.currentAmount, g.currency),
    remaining: formatMinorUnits(left, g.currency),
    progress: percent(g.currentAmount, g.targetAmount),
    requiredMonthly,
    requiredDaily,
    targetDate: g.targetDate,
    color: g.color,
    icon: g.icon,
    accountId: String(g.accountId),
    status:
      g.status === "paused"
        ? "paused"
        : g.currentAmount >= g.targetAmount
          ? "completed"
          : "active",
    version: g.__v,
  };
};
const fmtDebt = (d: DebtRow, timezone = "UTC") => {
  const left =
    d.originalAmount > d.paidAmount ? d.originalAmount - d.paidAmount : 0n;
  return {
    id: d.id,
    type: d.type,
    personOrCompany: d.personOrCompany,
    originalAmount: formatMinorUnits(d.originalAmount, d.currency),
    paidAmount: formatMinorUnits(d.paidAmount, d.currency),
    remainingAmount: formatMinorUnits(left, d.currency),
    currency: d.currency,
    dueDate: d.dueDate,
    note: d.note,
    status: !left
      ? "completed"
      : d.dueDate && d.dueDate < todayIn(timezone)
        ? "overdue"
        : "active",
    version: d.__v,
  };
};
const positive = (amount: string, currency: Goal["currency"]) => {
  const n = minor(amount, currency);
  if (n <= 0n) throw invalid("أدخل مبلغاً أكبر من صفر.");
  return n;
};
async function goal(userId: string, id: string, tx?: ClientSession) {
  const row = await SavingsGoal.findOne({ _id: id, userId }).session(
    tx ?? null,
  );
  if (!row) throw missing();
  return row;
}
async function debt(userId: string, id: string, tx?: ClientSession) {
  const row = await Debt.findOne({ _id: id, userId }).session(tx ?? null);
  if (!row) throw missing();
  return row;
}
async function replay(
  userId: string,
  key: string,
  kind: string,
  data: unknown,
  tx: ClientSession,
) {
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ kind, data }))
    .digest("hex");
  const row = await GoalDebtRequest.findOne({ userId, key }).session(tx);
  if (row && (row.fingerprint !== fingerprint || row.kind !== kind))
    throw new AuthError(409, "استُخدم مفتاح الطلب لعملية مختلفة.");
  return { fingerprint, resourceId: row ? String(row.resourceId) : null };
}
async function saveRequest(
  userId: string,
  key: string,
  kind: string,
  fingerprint: string,
  resourceId: unknown,
  tx: ClientSession,
) {
  await new GoalDebtRequest({
    userId,
    key,
    kind,
    fingerprint,
    resourceId,
  }).save({ session: tx });
}
export async function goals(userId: string, timezone = "UTC") {
  return {
    items: (
      await SavingsGoal.find({ userId })
        .sort({ createdAt: -1 })
        .setOptions({ useBigInt64: true })
    ).map((row) => fmtGoal(row, timezone)),
  };
}
export function createGoal(
  userId: string,
  data: z.infer<typeof v.goalCreate>,
  key: string,
  timezone = "UTC",
) {
  return write(userId, async (tx) => {
    const req = await replay(userId, key, "createGoal", data, tx);
    if (req.resourceId)
      return fmtGoal(await goal(userId, req.resourceId, tx), timezone);
    const targetAmount = positive(data.targetAmount, data.currency);
    const account = await Account.findOne({
      _id: data.accountId,
      userId,
      currency: data.currency,
      type: "savings",
      isArchived: false,
      isDeleted: { $ne: true },
    }).session(tx);
    if (!account) throw missing();
    const row = new SavingsGoal({
      ...data,
      userId,
      targetAmount,
      currentAmount: 0n,
    });
    await row.save({ session: tx });
    await saveRequest(userId, key, "createGoal", req.fingerprint, row._id, tx);
    return fmtGoal(row, timezone);
  });
}
export function editGoal(
  userId: string,
  id: string,
  input: z.infer<typeof v.goalEdit>,
  timezone = "UTC",
) {
  return write(userId, async (tx) => {
    const row = await goal(userId, id, tx);
    revision(row.__v, input.version);
    row.set({
      ...input.data,
      targetAmount: positive(input.data.targetAmount, row.currency),
    });
    await row.save({ session: tx });
    return fmtGoal(row, timezone);
  });
}
export function setGoalStatus(
  userId: string,
  id: string,
  input: z.infer<typeof v.goalStatus>,
  timezone = "UTC",
) {
  return write(userId, async (tx) => {
    const row = await goal(userId, id, tx);
    revision(row.__v, input.version);
    row.status = input.status;
    await row.save({ session: tx });
    return fmtGoal(row, timezone);
  });
}
export async function contributions(userId: string, id: string) {
  const g = await goal(userId, id);
  const rows = await GoalContribution.find({ userId, goalId: id })
    .sort({ date: -1, _id: -1 })
    .setOptions({ useBigInt64: true });
  return {
    items: rows.map((r) => ({
      id: r.id,
      amount: formatMinorUnits(r.amount, g.currency),
      date: r.date,
      direction: r.direction,
      accountId: String(r.accountId),
      note: r.note,
      transactionId: String(r.transactionId),
    })),
  };
}
export function contribute(
  userId: string,
  id: string,
  data: z.infer<typeof v.contribution>,
  key: string,
) {
  return write(userId, async (tx) => {
    const req = await replay(userId, key, "contribution", { id, data }, tx);
    const row = await goal(userId, id, tx);
    if (req.resourceId) return fmtGoal(row, data.timezone);
    if (row.status !== "active") throw invalid("الهدف متوقف مؤقتاً.");
    if (data.date > todayIn(data.timezone))
      throw invalid("اختر تاريخ اليوم أو تاريخاً سابقاً.");
    const amount = positive(data.amount, row.currency);
    if (data.direction === "withdraw" && amount > row.currentAmount)
      throw invalid("المبلغ أكبر من المبلغ المدخر.");
    const current =
      row.currentAmount + (data.direction === "deposit" ? amount : -amount);
    if (current > maxMinorUnits) throw invalid("المبلغ خارج النطاق المسموح.");
    const entry = {
      type: "transfer" as const,
      currency: row.currency,
      date: data.date,
      amount: data.amount,
      note: data.note,
      fromAccountId:
        data.direction === "deposit" ? data.accountId : String(row.accountId),
      toAccountId:
        data.direction === "deposit" ? String(row.accountId) : data.accountId,
    };
    const transfer = new Transfer({
      ...(await fields(userId, entry, tx)),
      userId,
    });
    await transfer.save({ session: tx });
    const c = new GoalContribution({
      userId,
      goalId: row._id,
      amount,
      direction: data.direction,
      accountId: data.accountId,
      note: data.note,
      date: data.date,
      transactionId: transfer._id,
    });
    await c.save({ session: tx });
    row.currentAmount = current;
    await row.save({ session: tx });
    await saveRequest(userId, key, "contribution", req.fingerprint, c._id, tx);
    return fmtGoal(row, data.timezone);
  });
}
export async function debts(userId: string, timezone = "UTC") {
  return {
    items: (
      await Debt.find({ userId })
        .sort({ createdAt: -1 })
        .setOptions({ useBigInt64: true })
    ).map((row) => fmtDebt(row, timezone)),
  };
}
export function createDebt(
  userId: string,
  data: z.infer<typeof v.debtCreate>,
  key: string,
  timezone = "UTC",
) {
  return write(userId, async (tx) => {
    const req = await replay(userId, key, "createDebt", data, tx);
    if (req.resourceId)
      return fmtDebt(await debt(userId, req.resourceId, tx), timezone);
    const row = new Debt({
      ...data,
      userId,
      originalAmount: positive(data.originalAmount, data.currency),
      paidAmount: 0n,
    });
    await row.save({ session: tx });
    await saveRequest(userId, key, "createDebt", req.fingerprint, row._id, tx);
    return fmtDebt(row, timezone);
  });
}
export function editDebt(
  userId: string,
  id: string,
  input: z.infer<typeof v.debtEdit>,
  timezone = "UTC",
) {
  return write(userId, async (tx) => {
    const row = await debt(userId, id, tx);
    revision(row.__v, input.version);
    const originalAmount = positive(input.data.originalAmount, row.currency);
    if (row.paidAmount > 0n && row.type !== input.data.type)
      throw invalid("لا يمكن تغيير اتجاه الدين بعد تسجيل دفعات.");
    if (originalAmount < row.originalAmount && originalAmount < row.paidAmount)
      throw invalid("لا يمكن تخفيض أصل الدين إلى أقل من الدفعات.");
    row.set({ ...input.data, originalAmount });
    await row.save({ session: tx });
    return fmtDebt(row, timezone);
  });
}
export async function payments(userId: string, id: string) {
  const d = await debt(userId, id);
  const rows = await DebtPayment.find({ userId, debtId: id })
    .sort({ date: -1, _id: -1 })
    .setOptions({ useBigInt64: true });
  return {
    items: rows.map((r) => ({
      id: r.id,
      amount: formatMinorUnits(r.amount, d.currency),
      date: r.date,
      note: r.note,
    })),
  };
}
export function payDebt(
  userId: string,
  id: string,
  data: z.infer<typeof v.payment>,
  key: string,
) {
  return write(userId, async (tx) => {
    const req = await replay(userId, key, "payment", { id, data }, tx);
    const row = await debt(userId, id, tx);
    if (req.resourceId) return fmtDebt(row, data.timezone);
    if (data.version !== undefined) revision(row.__v, data.version);
    if (data.date > todayIn(data.timezone))
      throw invalid("اختر تاريخ اليوم أو تاريخاً سابقاً.");
    const amount = positive(data.amount, row.currency);
    const left =
      row.originalAmount > row.paidAmount
        ? row.originalAmount - row.paidAmount
        : 0n;
    if (amount > left && !data.confirmOverpayment)
      throw new AuthError(409, "المبلغ أكبر من المتبقي. أكد الدفعة الزائدة.");
    if (amount > left && data.version === undefined)
      throw new AuthError(409, "حدّث الدين قبل تأكيد الدفعة الزائدة.");
    if (row.paidAmount + amount > maxMinorUnits)
      throw invalid("المبلغ خارج النطاق المسموح.");
    const p = new DebtPayment({
      userId,
      debtId: row._id,
      amount,
      date: data.date,
      note: data.note,
    });
    await p.save({ session: tx });
    row.paidAmount += amount;
    await row.save({ session: tx });
    await saveRequest(userId, key, "payment", req.fingerprint, p._id, tx);
    return fmtDebt(row, data.timezone);
  });
}
