import type { ClientSession } from "mongoose";
import type { z } from "zod";
import { User } from "../../models/user.js";
import { Category } from "../../models/category.js";
import { Ledger } from "../../models/finance.js";
import { Budget } from "../../models/budget.js";
import * as v from "../../validators/finance.js";
import { missing, invalid, revision, stale, write } from "./common.js";
const defaults = [
  ["expense", "طعام", "#bd4716", "🍽"],
  ["expense", "مواصلات", "#294cd4", "🚆"],
  ["expense", "سكن", "#6656aa", "⌂"],
  ["expense", "صحة", "#167a61", "✚"],
  ["expense", "تسوّق", "#ae4075", "◆"],
  ["expense", "فواتير", "#70532b", "▤"],
  ["expense", "أخرى", "#59606e", "●"],
  ["income", "راتب", "#137657", "◈"],
  ["income", "عمل حر", "#3758bc", "✎"],
  ["income", "أعمال", "#7746a0", "▦"],
  ["income", "هدية", "#ab425b", "✧"],
  ["income", "عائد استثمار", "#946111", "↗"],
  ["income", "أخرى", "#586579", "●"],
] as const;
export async function initCategories(userId: string) {
  if (await User.exists({ _id: userId, categoriesInitialized: true })) return;
  await write(userId, async (tx) => {
    const claimed = await User.updateOne(
      { _id: userId, categoriesInitialized: { $ne: true } },
      { $set: { categoriesInitialized: true } },
      { session: tx },
    );
    if (!claimed.modifiedCount) return;
    await Category.bulkWrite(
      defaults.map(([type, nameArabic, color, icon], sortOrder) => ({
        updateOne: {
          filter: { userId, type, nameArabic },
          update: {
            $setOnInsert: {
              userId,
              type,
              nameArabic,
              color,
              icon,
              sortOrder,
              isDefault: true,
              isArchived: false,
              __v: 0,
            },
          },
          upsert: true,
        },
      })),
      { session: tx },
    );
  });
}
export async function categories(userId: string) {
  return Category.find({ userId })
    .select("-userId")
    .sort({ type: 1, sortOrder: 1, _id: 1 })
    .lean();
}
async function owned(userId: string, id: string, tx: ClientSession) {
  const row = await Category.findOne({ _id: id, userId }).session(tx);
  if (!row) throw missing();
  return row;
}
export function newCategory(userId: string, data: z.infer<typeof v.category>) {
  return write(userId, async (tx) => {
    const last = await Category.findOne({ userId, type: data.type })
      .sort({ sortOrder: -1 })
      .session(tx);
    const row = new Category({
      ...data,
      userId,
      sortOrder: (last?.sortOrder ?? -1) + 1,
    });
    await row.save({ session: tx });
    return { id: row.id };
  });
}
export function updateCategory(
  userId: string,
  id: string,
  data: z.infer<typeof v.categoryEdit>,
) {
  return write(userId, async (tx) => {
    const row = await owned(userId, id, tx);
    revision(row.__v, data.version);
    if (row.isDefault) throw invalid("يمكن تعديل التصنيفات المخصصة فقط.");
    const { version, ...changes } = data;
    void version;
    row.set(changes);
    await row.save({ session: tx });
  });
}
export function removeCategory(userId: string, id: string, version: number) {
  return write(userId, async (tx) => {
    const row = await owned(userId, id, tx);
    revision(row.__v, version);
    if (row.isDefault) throw invalid("هذا تصنيف أساسي.");
    if (
      (await Ledger.exists({ userId, categoryId: id }).session(tx)) ||
      (await Budget.exists({ userId, categoryId: id }).session(tx))
    ) {
      row.isArchived = true;
      await row.save({ session: tx });
      return { archived: true };
    }
    await row.deleteOne({ session: tx });
    return { archived: false };
  });
}
export function reorderCategories(
  userId: string,
  items: z.infer<typeof v.selected>,
) {
  return write(userId, async (tx) => {
    const ordered = await Category.find({ userId })
      .select("type sortOrder __v")
      .sort({ sortOrder: 1, _id: 1 })
      .session(tx)
      .lean();
    const byId = new Map(ordered.map((row) => [String(row._id), row]));
    const selected = items.map((item) => {
      const row = byId.get(item.id);
      if (!row) throw missing();
      revision(row.__v, item.version);
      return row;
    });
    const type = selected[0]!.type;
    if (selected.some((row) => row.type !== type))
      throw invalid("اختر تصنيفات من النوع نفسه.");
    // Replace just the selected slots, then normalize any tied legacy sort orders.
    const slots = new Set(items.map((item) => item.id));
    const changes = [];
    let next = 0;
    const group = ordered.filter((row) => row.type === type);
    for (const [position, existing] of group.entries()) {
      const row = slots.has(String(existing._id))
        ? selected[next++]!
        : existing;
      if (row.sortOrder !== position) {
        changes.push({
          updateOne: {
            filter: { _id: row._id, userId, __v: row.__v },
            update: { $set: { sortOrder: position }, $inc: { __v: 1 } },
          },
        });
      }
    }
    if (!changes.length) return;
    const result = await Category.bulkWrite(changes, { session: tx });
    if (result.matchedCount !== changes.length) throw stale();
  });
}
