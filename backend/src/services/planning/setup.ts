import { createHash } from "node:crypto";
import type { ClientSession } from "mongoose";
import { User } from "../../models/user.js";
import { Category } from "../../models/category.js";
import { Account, Income, Expense, Ledger } from "../../models/finance.js";
import { ReceiptCleanup } from "../../models/receiptCleanup.js";
import { safeReceiptKey } from "../finance/receiptFiles.js";
import { invalid, minor, missing, stale, write } from "../finance/common.js";
import { opening } from "../finance/accounts.js";
import { storePlan } from "./plans.js";
import { todayIn } from "./period.js";
import type { Setup } from "../../validators/planning.js";
import type { Currency } from "../../utils/money.js";
import { ensureDefault } from "../finance/defaults.js";

const labels = {
  salary: "راتب",
  freelance: "عمل حر",
  business: "أعمال",
  gift: "هدية",
  investment_return: "عائد استثمار",
  other: "أخرى",
};
export function setupIncome(value: string, currency: Currency) {
  const amount = minor(value, currency);
  if (!amount) throw invalid("أدخل دخلاً أكبر من صفر أو تخطّ هذه الخطوة.");
  return amount;
}
async function category(
  userId: string,
  type: "expense" | "income",
  nameArabic: string,
  session: ClientSession,
) {
  const row = await Category.findOne({
    userId,
    type,
    isDefault: true,
    isArchived: false,
    nameArabic,
  })
    .select("_id")
    .session(session)
    .lean();
  if (!row) throw missing();
  return row._id;
}
export function setup(userId: string, input: Setup, key: string) {
  const hash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return write(userId, async (session) => {
    const user = await User.findById(userId)
      .select("+setupKey +setupHash")
      .session(session);
    if (!user) throw missing();
    if (user.onboarding === "completed") {
      if (user.setupKey === key && user.setupHash === hash) return;
      throw stale();
    }
    const { currency, account, income, items, timezone } = input;
    const date = todayIn(timezone);
    const existing =
      account &&
      (await Account.exists({ userId, currency, isDefault: true }).session(
        session,
      ));
    let chosen = await ensureDefault(userId, currency, session);
    if (account) {
      const used = await Ledger.exists({
        userId,
        $or: [
          { accountId: chosen._id },
          { fromAccountId: chosen._id },
          { toAccountId: chosen._id },
        ],
      }).session(session);
      if (
        (!existing || user.onboarding === "pending") &&
        !used &&
        chosen.openingBalance === 0n
      ) {
        chosen.name = account.name;
        chosen.type = account.type;
        chosen.openingBalance = opening(account.openingBalance, currency);
        await chosen.save({ session });
      } else {
        chosen.isDefault = false;
        await chosen.save({ session });
        chosen = new Account({
          ...account,
          userId,
          currency,
          color: "#314ef2",
          openingBalance: opening(account.openingBalance, currency),
          isDefault: true,
        });
        await chosen.save({ session });
      }
    }
    const accountId = chosen._id;
    if (income) {
      const amount = setupIncome(income.amount, currency);
      const categoryId = await category(
        userId,
        "income",
        labels[income.source],
        session,
      );
      await new Income({
        userId,
        date,
        currency,
        accountId,
        categoryId,
        amount,
        source: income.source,
      }).save({ session });
      if (income.source === "salary") {
        user.monthlySalary = amount;
        user.monthlySalaryCurrency = currency;
      }
    }
    if (items)
      await storePlan(
        userId,
        {
          currency,
          month: date.slice(0, 7),
          timezone,
          revision: null,
          mode: "percentage",
          items,
          carryForward: false,
        },
        session,
      );
    user.onboarding = "completed";
    if (!user.monthlySalaryCurrency)
      user.monthlySalaryCurrency = user.preferredCurrency;
    user.preferredCurrency = currency;
    user.setupKey = key;
    user.setupHash = hash;
    await user.save({ session });
  });
}
export function startDemo(
  userId: string,
  currency: Currency,
  timezone: string,
) {
  return write(userId, async (session) => {
    if (
      await Ledger.exists({
        userId,
        type: { $in: ["income", "expense"] },
      }).session(session)
    )
      throw invalid("التجربة متاحة للدفتر الفارغ فقط.");
    const base = {
      userId,
      currency,
      date: todayIn(timezone),
      isDemo: true,
      note: "بيانات تجريبية",
      accountId: (await ensureDefault(userId, currency, session))._id,
    };
    const scale = currency === "SYP" ? 1000n : 1n;
    await new Income({
      ...base,
      amount: minor("1000", currency) * scale,
      source: "salary",
      categoryId: await category(userId, "income", "راتب", session),
    }).save({ session });
    const rows = await Category.find({
      userId,
      type: "expense",
      isDefault: true,
      nameArabic: { $in: ["طعام", "سكن", "مواصلات"] },
    })
      .session(session)
      .lean();
    const amounts = new Map([
      ["طعام", "210"],
      ["سكن", "300"],
      ["مواصلات", "55"],
    ]);
    await Expense.insertMany(
      rows.map((row) => ({
        ...base,
        categoryId: row._id,
        amount: minor(amounts.get(row.nameArabic)!, currency) * scale,
      })),
      { session },
    );
  });
}
export async function removeDemo(userId: string) {
  await write(userId, async (session) => {
    const rows = await Ledger.find({
      userId,
      isDemo: true,
      receipt: { $ne: null },
    })
      .select("receipt.key")
      .session(session)
      .lean();
    for (const row of rows) {
      const key = row.receipt?.key;
      if (key && safeReceiptKey.test(key))
        await ReceiptCleanup.updateOne(
          { _id: key },
          { $setOnInsert: { _id: key } },
          { upsert: true, session },
        );
    }
    await Ledger.deleteMany({ userId, isDemo: true }, { session });
  });
}
