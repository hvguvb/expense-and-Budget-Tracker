import mongoose, { Schema, model } from "mongoose";
import { unlink, readFile } from "node:fs/promises";
import path from "node:path";
import { User } from "../models/user.js";
import { Session } from "../models/session.js";
import { ActionToken } from "../models/actionToken.js";
import { Account, Ledger, CreationRequest } from "../models/finance.js";
import { Category } from "../models/category.js";
import { Budget, BudgetPlan } from "../models/budget.js";
import {
  Debt,
  DebtPayment,
  SavingsGoal,
  GoalContribution,
  GoalDebtRequest,
} from "../models/goals.js";
import {
  RecurringRule,
  RecurringOccurrence,
  RecurringRequest,
} from "../models/recurring.js";
import { ImportRequest } from "../models/imports.js";
import { Notification } from "../models/notification.js";
import { receiptFolder, safeReceiptKey } from "./finance/receiptFiles.js";
import { matchesPassword } from "../utils/authCrypto.js";
import { AuthError } from "../utils/authError.js";

const cleanupSchema = new Schema(
  { _id: { type: String, required: true } },
  { timestamps: true },
);
const Cleanup = model("PrivacyReceiptCleanup", cleanupSchema);
const owned = {
  accounts: Account,
  transactions: Ledger,
  categories: Category,
  budgets: Budget,
  budgetPlans: BudgetPlan,
  debts: Debt,
  debtPayments: DebtPayment,
  savingsGoals: SavingsGoal,
  goalContributions: GoalContribution,
  recurringRules: RecurringRule,
  notifications: Notification,
} as unknown as Record<string, mongoose.Model<Record<string, unknown>>>;
const internal = [
  CreationRequest,
  GoalDebtRequest,
  RecurringRequest,
  ImportRequest,
  Session,
  ActionToken,
] as unknown as mongoose.Model<Record<string, unknown>>[];
const invalidCredentials = () =>
  new AuthError(401, "تعذّر التحقق من بيانات الحساب.");

const json = (value: unknown) =>
  JSON.stringify(value, (_key, item) =>
    typeof item === "bigint" ? item.toString() : item,
  );
export async function* exportAccount(owner: string) {
  const user = await User.findById(owner)
    .setOptions({ useBigInt64: true })
    .lean();
  if (!user || user.deletionRequestedAt) throw invalidCredentials();
  const profile = {
    name: user.name,
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt,
    preferredCurrency: user.preferredCurrency,
    firstDayOfWeek: user.firstDayOfWeek,
    theme: user.theme,
    timezone: user.timezone,
    notificationPreferences: user.notificationPreferences,
    budgetPreferences: user.budgetPreferences,
    monthlySalary: String(user.monthlySalary),
    monthlySalaryCurrency: user.monthlySalaryCurrency ?? user.preferredCurrency,
    onboarding: user.onboarding,
  };
  yield `{"exportedAt":${json(new Date())},"data":{"profile":${json(profile)}`;
  for (const [name, collection] of Object.entries(owned)) {
    yield `,${json(name)}:[`;
    let first = true;
    for await (const row of collection
      .find({ userId: owner })
      .setOptions({ useBigInt64: true })
      .lean()
      .cursor()) {
      if (
        name === "transactions" &&
        row.receipt &&
        typeof row.receipt === "object"
      ) {
        const { key, ...metadata } = row.receipt as {
          key: string;
          filename: string;
          mime: string;
          size: number;
        };
        let contentBase64: string | null = null;
        if (safeReceiptKey.test(key)) {
          try {
            contentBase64 = (
              await readFile(path.join(receiptFolder(), key))
            ).toString("base64");
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          }
        }
        row.receipt = {
          ...metadata,
          contentBase64,
          missing: contentBase64 === null,
        };
      }
      yield (first ? "" : ",") + json(row);
      first = false;
    }
    yield "]";
  }
  yield ',"recurringOccurrences":[';
  let first = true;
  // Iterate rules instead of collecting an unbounded list of IDs.
  for await (const rule of RecurringRule.find({ userId: owner })
    .select("_id")
    .lean()
    .cursor()) {
    for await (const occurrence of RecurringOccurrence.find({
      ruleId: rule._id,
    })
      .lean()
      .cursor()) {
      yield (first ? "" : ",") + json(occurrence);
      first = false;
    }
  }
  yield "]}}";
}

export async function requestDeletion(
  owner: string,
  sid: string,
  password: string,
  recoverable: boolean,
) {
  const user = await User.findById(owner).select("+passwordHash");
  const hash =
    typeof user?.passwordHash === "string" ? user.passwordHash : undefined;
  if (
    !user ||
    !hash ||
    user.deletionRequestedAt ||
    !(await matchesPassword(password, hash))
  )
    throw new AuthError(403, "تعذّر التحقق من كلمة المرور.");
  const due = new Date(Date.now() + (recoverable ? 7 * 24 * 60 * 60_000 : 0));
  await mongoose.connection.transaction(async (tx) => {
    const activeSession = await Session.updateOne(
      {
        _id: sid,
        userId: owner,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      },
      { $set: { lastUsedAt: new Date() } },
      { session: tx },
    );
    if (!activeSession.matchedCount) throw invalidCredentials();
    const updated = await User.updateOne(
      { _id: owner, passwordHash: hash, deletionRequestedAt: null },
      {
        $set: { deletionRequestedAt: new Date(), deletionDueAt: due },
        $inc: { financeRevision: 1 },
      },
      { session: tx },
    );
    if (!updated.matchedCount) throw invalidCredentials();
    await Session.deleteMany({ userId: owner }, { session: tx });
    await ActionToken.deleteMany({ userId: owner }, { session: tx });
  });
  let cleanupPending = false;
  if (!recoverable) {
    try {
      cleanupPending = await purgeAccount(owner);
    } catch {
      cleanupPending = true;
      console.error("Privacy purge failed; will retry");
    }
  }
  return { deletionDueAt: due, recoverable, cleanupPending };
}
export async function restoreAccount(email: string, password: string) {
  const user = await User.findOne({ email }).select("+passwordHash +lockUntil");
  const hash =
    typeof user?.passwordHash === "string" ? user.passwordHash : undefined;
  const ok = await matchesPassword(password, hash);
  if (
    user &&
    hash &&
    !ok &&
    user.deletionRequestedAt &&
    !(user.lockUntil && user.lockUntil > new Date())
  ) {
    await User.updateOne(
      {
        _id: user._id,
        passwordHash: hash,
        deletionRequestedAt: { $ne: null },
        $or: [{ lockUntil: null }, { lockUntil: { $lte: new Date() } }],
      },
      [
        {
          $set: {
            failedLogins: { $add: [{ $ifNull: ["$failedLogins", 0] }, 1] },
          },
        },
        {
          $set: {
            lockUntil: {
              $cond: [
                { $gte: ["$failedLogins", 5] },
                new Date(Date.now() + 15 * 60_000),
                null,
              ],
            },
            failedLogins: {
              $cond: [{ $gte: ["$failedLogins", 5] }, 0, "$failedLogins"],
            },
          },
        },
      ],
      { updatePipeline: true },
    );
  }
  if (
    !user ||
    !hash ||
    !ok ||
    !user.deletionRequestedAt ||
    !user.deletionDueAt ||
    user.deletionDueAt <= new Date() ||
    (user.lockUntil && user.lockUntil > new Date())
  )
    throw invalidCredentials();
  const result = await User.updateOne(
    {
      _id: user._id,
      passwordHash: hash,
      deletionRequestedAt: user.deletionRequestedAt,
      deletionDueAt: { $gt: new Date() },
      $or: [{ lockUntil: null }, { lockUntil: { $lte: new Date() } }],
    },
    {
      $set: {
        deletionRequestedAt: null,
        deletionDueAt: null,
        failedLogins: 0,
        lockUntil: null,
      },
      $inc: { financeRevision: 1 },
    },
  );
  if (!result.matchedCount) throw invalidCredentials();
}
export async function purgeAccount(owner: string) {
  let keys: string[] = [];
  await mongoose.connection.transaction(async (tx) => {
    // This conditional write serializes purge with restore and all finance writes.
    const lock = await User.updateOne(
      {
        _id: owner,
        deletionDueAt: { $lte: new Date() },
        deletionRequestedAt: { $ne: null },
      },
      { $inc: { financeRevision: 1 } },
      { session: tx },
    );
    if (!lock.matchedCount) return;
    const rows = await Ledger.find({ userId: owner, receipt: { $ne: null } })
      .select("receipt.key")
      .session(tx)
      .lean();
    keys = rows.flatMap((row) =>
      row.receipt?.key && safeReceiptKey.test(row.receipt.key)
        ? [row.receipt.key]
        : [],
    );
    for (const row of rows)
      if (row.receipt?.key && safeReceiptKey.test(row.receipt.key))
        await Cleanup.updateOne(
          { _id: row.receipt.key },
          { $setOnInsert: { _id: row.receipt.key } },
          { upsert: true, session: tx },
        );
    const rules = await RecurringRule.find({ userId: owner })
      .select("_id")
      .session(tx)
      .lean();
    await RecurringOccurrence.deleteMany(
      { ruleId: { $in: rules.map((r) => r._id) } },
      { session: tx },
    );
    for (const collection of Object.values(owned))
      await collection.deleteMany({ userId: owner }, { session: tx });
    for (const collection of internal)
      await collection.deleteMany({ userId: owner }, { session: tx });
    await User.deleteOne({ _id: owner }, { session: tx });
  });
  await retryReceiptCleanup();
  return (await Cleanup.countDocuments({ _id: { $in: keys } })) > 0;
}
export async function retryReceiptCleanup() {
  for (const item of await Cleanup.find().lean()) {
    if (!safeReceiptKey.test(item._id)) continue;
    try {
      await unlink(path.join(receiptFolder(), item._id));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error("Privacy receipt cleanup failed; will retry");
        continue;
      }
    }
    await Cleanup.deleteOne({ _id: item._id });
  }
}
export async function purgeDueAccounts() {
  const users = await User.find({
    deletionRequestedAt: { $ne: null },
    deletionDueAt: { $lte: new Date() },
  })
    .select("_id")
    .lean();
  for (const user of users) {
    try {
      await purgeAccount(String(user._id));
    } catch {
      console.error("Privacy account purge failed; will retry");
    }
  }
  await retryReceiptCleanup();
}
