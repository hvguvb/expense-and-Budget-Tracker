import mongoose, { type PipelineStage } from "mongoose";
import { Ledger, type LedgerFields } from "../../models/finance.js";
import type { Filters } from "../../validators/finance.js";
import { display } from "./entries.js";
import { invalid, minor, oid } from "./common.js";
export async function history(userId: string, f: Filters) {
  const match: Record<string, unknown> = { userId: oid(userId) };
  if (f.type) match.type = f.type;
  if (f.currency) match.currency = f.currency;
  if (f.categoryId) match.categoryId = oid(f.categoryId);
  if (f.accountId)
    match.$or = ["accountId", "fromAccountId", "toAccountId"].map((k) => ({
      [k]: oid(f.accountId!),
    }));
  if (f.from || f.to)
    match.date = {
      ...(f.from ? { $gte: f.from } : {}),
      ...(f.to ? { $lte: f.to } : {}),
    };
  if (f.q) {
    const esc = f.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const rx = new RegExp(esc, "i");
    const labels: Record<string, string> = {
      salary: "راتب",
      freelance: "عمل حر",
      business: "أعمال",
      gift: "هدية",
      investment_return: "عائد استثمار",
      other: "أخرى",
    };
    match.$and = [
      {
        $or: [
          { note: rx },
          { source: rx },
          {
            source: {
              $in: Object.keys(labels).filter((k) => labels[k]!.includes(f.q!)),
            },
          },
        ],
      },
    ];
  }
  if (f.currency && (f.min || f.max)) {
    const low = f.min ? minor(f.min, f.currency) : null,
      high = f.max ? minor(f.max, f.currency) : null;
    if (low !== null && high !== null && low > high)
      throw invalid("الحد الأدنى أكبر من الحد الأقصى.");
    match.amount = {
      ...(low === null ? {} : { $gte: mongoose.mongo.Long.fromBigInt(low) }),
      ...(high === null ? {} : { $lte: mongoose.mongo.Long.fromBigInt(high) }),
    };
  }
  const sort = f.direction === "asc" ? 1 : -1;
  const pipeline: PipelineStage[] = [
    { $match: match },
    { $sort: { [f.sort]: sort, _id: sort } },
    {
      $facet: {
        items: [
          { $skip: (f.page - 1) * f.limit },
          { $limit: f.limit },
          { $set: { amount: { $toString: "$amount" } } },
        ],
        count: [{ $count: "total" }],
      },
    },
  ];
  const [result] = await Ledger.aggregate<{
    items: (LedgerFields & { _id: unknown; __v: number })[];
    count: { total: number }[];
  }>(pipeline).allowDiskUse(true);
  const totalItems = result?.count[0]?.total ?? 0;
  return {
    items: (result?.items ?? []).map(display),
    page: f.page,
    limit: f.limit,
    totalItems,
    totalPages: Math.ceil(totalItems / f.limit),
  };
}
