import type { ClientSession } from "mongoose";
import { Account, Ledger } from "../../models/finance.js";
import { User } from "../../models/user.js";
import type { Currency } from "../../utils/money.js";
import { missing, write } from "./common.js";

// All callers use an owner-serialized transaction.
export async function ensureDefault(
  userId: string,
  currency: Currency,
  session: ClientSession,
) {
  const found = await Account.findOne({
    userId,
    currency,
    isDefault: true,
  }).session(session);
  if (found) return found;
  const account = new Account({
    userId,
    currency,
    name: "الحساب الرئيسي",
    type: "cash",
    openingBalance: 0n,
    color: "#314ef2",
    isDefault: true,
  });
  await account.save({ session });
  return account;
}

export async function migrateDefaults(userId: string) {
  // Page navigation should not advance the owner's finance revision.
  const owner = await User.findById(userId).select("preferredCurrency").lean();
  if (!owner) throw missing();
  const [main, unlinked] = await Promise.all([
    Account.exists({
      userId,
      currency: owner.preferredCurrency,
      isDefault: true,
    }),
    Ledger.exists({
      userId,
      accountId: null,
      type: { $in: ["income", "expense"] },
    }),
  ]);
  if (main && !unlinked) return;
  return write(userId, async (session) => {
    const user = await User.findById(userId)
      .select("preferredCurrency")
      .session(session)
      .lean();
    if (!user) throw missing();
    await ensureDefault(userId, user.preferredCurrency, session);
    const currencies = await Ledger.distinct("currency", {
      userId,
      type: { $in: ["income", "expense"] },
      accountId: null,
    }).session(session);
    for (const currency of currencies) {
      const account = await ensureDefault(
        userId,
        currency as Currency,
        session,
      );
      await Ledger.updateMany(
        {
          userId,
          currency,
          type: { $in: ["income", "expense"] },
          accountId: null,
        },
        { $set: { accountId: account._id }, $inc: { __v: 1 } },
        { session, timestamps: false },
      );
    }
  });
}
