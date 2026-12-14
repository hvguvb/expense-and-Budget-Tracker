import { Router } from "express";
import { z } from "zod";
import { User } from "../models/user.js";
import { Account } from "../models/finance.js";
import { Notification } from "../models/notification.js";
import { Debt, SavingsGoal } from "../models/goals.js";
import { RecurringRule } from "../models/recurring.js";
import { BudgetPlan } from "../models/budget.js";
import { supportedCurrencies } from "../utils/money.js";
import { timezone } from "../validators/planning.js";
import { id } from "../validators/finance.js";
import { invalid, missing } from "../services/finance/common.js";
import { write } from "../services/finance/common.js";
import { Category } from "../models/category.js";
import { dashboard } from "../services/planning/dashboard.js";
import { todayIn } from "../services/planning/period.js";

const prefs = z
  .strictObject({
    budget: z.boolean(),
    debt: z.boolean(),
    recurring: z.boolean(),
    savings: z.boolean(),
  })
  .partial();
const input = z.strictObject({
  name: z.string().trim().min(1).max(100).optional(),
  preferredCurrency: z.enum(supportedCurrencies).optional(),
  firstDayOfWeek: z.number().int().min(0).max(6).optional(),
  defaultAccountId: id.nullable().optional(),
  theme: z.enum(["light", "dark", "system"]).optional(),
  timezone: timezone.removeDefault().nullable().optional(),
  notifications: prefs.optional(),
  budget: z.strictObject({ carryForward: z.boolean().optional() }).optional(),
});
const defaults = { budget: true, debt: true, recurring: true, savings: true };
async function settings(owner: string) {
  const u = await User.findById(owner).lean();
  if (!u) throw missing();
  const account = await Account.findOne({
    userId: owner,
    currency: u.preferredCurrency,
    isDefault: true,
    isArchived: false,
    isDeleted: false,
  }).lean();
  return {
    name: u.name,
    email: u.email,
    emailVerified: !!u.emailVerifiedAt,
    preferredCurrency: u.preferredCurrency,
    firstDayOfWeek: u.firstDayOfWeek ?? 6,
    defaultAccountId: account ? String(account._id) : null,
    theme: u.theme ?? "system",
    timezone: u.timezone ?? null,
    notifications: { ...defaults, ...u.notificationPreferences },
    budget: { carryForward: u.budgetPreferences?.carryForward ?? false },
  };
}
export const settingsRoutes = Router();
settingsRoutes.get("/settings", async (_req, res) =>
  res.json(await settings(res.locals.owner)),
);
settingsRoutes.patch("/settings", async (req, res) => {
  const data = input.parse(req.body),
    owner = res.locals.owner;
  await write(owner, async (session) => {
    const user = await User.findById(owner).session(session);
    if (!user) throw missing();
    if (data.defaultAccountId) {
      const account = await Account.findOne({
        _id: data.defaultAccountId,
        userId: owner,
        currency: (data.preferredCurrency ??
          user.preferredCurrency) as (typeof supportedCurrencies)[number],
        isArchived: false,
        isDeleted: false,
      }).session(session);
      if (!account) throw invalid("الحساب الافتراضي غير صالح.");
      await Account.updateMany(
        {
          userId: owner,
          currency: account.currency,
          isDefault: true,
          _id: { $ne: account._id },
        },
        { $set: { isDefault: false }, $inc: { __v: 1 } },
        { session },
      );
      if (!account.isDefault) {
        account.isDefault = true;
        await account.save({ session });
      }
    }
    if (
      data.preferredCurrency &&
      data.preferredCurrency !== user.preferredCurrency &&
      !user.monthlySalaryCurrency
    )
      user.monthlySalaryCurrency = user.preferredCurrency;
    if (data.name !== undefined) user.name = data.name;
    if (data.preferredCurrency !== undefined)
      user.preferredCurrency = data.preferredCurrency;
    if (data.firstDayOfWeek !== undefined)
      user.firstDayOfWeek = data.firstDayOfWeek;
    if (data.theme !== undefined) user.theme = data.theme;
    if (data.timezone !== undefined) user.timezone = data.timezone;
    if (data.notifications)
      for (const [key, value] of Object.entries(data.notifications))
        user.set(`notificationPreferences.${key}`, value);
    if (data.budget?.carryForward !== undefined)
      user.set("budgetPreferences.carryForward", data.budget.carryForward);
    await user.save({ session });
  });
  res.json(await settings(owner));
});
async function list(owner: string) {
  const rows = await Notification.find({ userId: owner })
    .sort({ createdAt: -1, _id: -1 })
    .lean();
  const unreadCount = await Notification.countDocuments({
    userId: owner,
    read: false,
  });
  return {
    notifications: rows.map((n) => ({
      id: String(n._id),
      type: n.type,
      title: n.title,
      message: n.message,
      read: n.read,
      createdAt: n.createdAt,
    })),
    unreadCount,
  };
}
settingsRoutes.get("/notifications", async (_req, res) =>
  res.json(await list(res.locals.owner)),
);
settingsRoutes.post("/notifications/sync", async (req, res) => {
  const requested = z
    .strictObject({ timezone: timezone.removeDefault().optional() })
    .parse(req.body ?? {});
  const owner = res.locals.owner,
    user = await settings(owner),
    effectiveTimezone = user.timezone ?? requested.timezone ?? "UTC",
    today = todayIn(effectiveTimezone),
    month = today.slice(0, 7);
  const untilDate = new Date(today + "T00:00:00Z");
  untilDate.setUTCDate(untilDate.getUTCDate() + 7);
  const until = untilDate.toISOString().slice(0, 10);
  const events: {
    eventKey: string;
    type: string;
    title: string;
    message: string;
  }[] = [];
  const add = (
    eventKey: string,
    type: string,
    title: string,
    message: string,
  ) => events.push({ eventKey, type, title, message });
  if (user.notifications.budget) {
    const currencies = await BudgetPlan.distinct("currency", {
      userId: owner,
      month: { $lte: month },
    });
    for (const currency of currencies) {
      const result = await dashboard(owner, {
        currency,
        month,
        timezone: effectiveTimezone,
      });
      const categories = await Category.find({
        userId: owner,
        _id: { $in: result.budget.items.map((item) => item.categoryId) },
      }).lean();
      const names = new Map(
        categories.map((category) => [
          String(category._id),
          category.nameArabic,
        ]),
      );
      for (const item of result.budget.items) {
        const units = (amount: string) => BigInt(amount.replace(".", ""));
        const limit = units(item.amount),
          spent = units(item.spent);
        if (limit > 0n && spent * 100n >= limit * 80n)
          add(
            `budget:80:${currency}:${month}:${item.categoryId}`,
            "budget",
            "تنبيه الميزانية",
            `بلغ الإنفاق 80٪ من ميزانية الفئة ${names.get(item.categoryId) ?? item.categoryId} (${currency}، ${month}).`,
          );
        if (spent > limit)
          add(
            `budget:exceeded:${currency}:${month}:${item.categoryId}`,
            "budget",
            "تجاوز الميزانية",
            `تجاوز الإنفاق ميزانية الفئة ${names.get(item.categoryId) ?? item.categoryId} (${currency}، ${month}).`,
          );
      }
    }
  }
  if (user.notifications.debt)
    for (const d of await Debt.find({
      userId: owner,
      dueDate: { $gte: today, $lte: until },
    }).lean())
      if (d.paidAmount < d.originalAmount)
        add(
          `debt:${d._id}:${d.dueDate}`,
          "debt",
          "موعد دين قريب",
          `${d.personOrCompany}: ${d.dueDate}`,
        );
  if (user.notifications.recurring)
    for (const r of await RecurringRule.find({
      userId: owner,
      type: "expense",
      status: "active",
      blocked: null,
      nextRunDate: { $gte: today, $lte: until },
    }).lean())
      add(
        `recurring:${r._id}:${r.nextRunDate}`,
        "recurring",
        "مصروف متكرر قريب",
        `${r.note || "مصروف متكرر"}: ${r.nextRunDate}`,
      );
  if (user.notifications.savings)
    for (const g of await SavingsGoal.find({
      userId: owner,
      status: "active",
      targetDate: { $gte: today, $lte: until },
    }).lean())
      if (g.currentAmount < g.targetAmount)
        add(
          `savings:${g._id}:${g.targetDate}`,
          "savings",
          "موعد هدف ادخار قريب",
          `${g.name}: ${g.targetDate}`,
        );
  if (events.length)
    await write(owner, async (session) =>
      Notification.bulkWrite(
        events.map((event) => ({
          updateOne: {
            filter: { userId: owner, eventKey: event.eventKey },
            update: { $setOnInsert: { ...event, userId: owner } },
            upsert: true,
          },
        })),
        { ordered: false, session },
      ),
    );
  res.json(await list(owner));
});
settingsRoutes.patch("/notifications/:id", async (req, res) => {
  const notificationId = id.parse(req.params.id),
    { read } = z.strictObject({ read: z.boolean() }).parse(req.body);
  const n = await Notification.findOneAndUpdate(
    { _id: notificationId, userId: res.locals.owner },
    { $set: { read } },
    { new: true },
  );
  if (!n) throw missing();
  res.json(await list(res.locals.owner));
});
