import mongoose, { Types, type ClientSession } from "mongoose";
import { User } from "../../models/user.js";
import { AuthError } from "../../utils/authError.js";
import { toMinorUnits, type Currency } from "../../utils/money.js";
export const oid = (id: string) => new Types.ObjectId(id);
export const missing = () => new AuthError(404, "السجل غير موجود.");
export const stale = () =>
  new AuthError(409, "تغيّر السجل. حدّث الصفحة قبل المحاولة مجدداً.");
export const invalid = (message: string) => new AuthError(400, message);
export function minor(value: string, currency: Currency) {
  try {
    return toMinorUnits(value, currency);
  } catch {
    throw invalid("المبلغ خارج النطاق المسموح.");
  }
}
export async function write<T>(
  userId: string,
  operation: (tx: ClientSession) => Promise<T>,
) {
  return mongoose.connection.transaction(async (tx) => {
    // Serialize reference checks with edits, archiving and deletion for this owner.
    const user = await User.updateOne(
      { _id: userId, deletionRequestedAt: null },
      { $inc: { financeRevision: 1 } },
      { session: tx },
    );
    if (!user.matchedCount) throw missing();
    return operation(tx);
  });
}
export function revision(actual: number, expected: number) {
  if (actual !== expected) throw stale();
}
