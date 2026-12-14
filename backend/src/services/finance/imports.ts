import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import { ImportRequest } from "../../models/imports.js";
import { z } from "zod";
import {
  Account,
  Expense,
  Income,
  Ledger,
  Transfer,
} from "../../models/finance.js";
import { Category } from "../../models/category.js";
import { entry, type Entry } from "../../validators/finance.js";
import { AuthError } from "../../utils/authError.js";
import { minor, write } from "./common.js";
import { fields } from "./entries.js";

const names = [
  "type",
  "amount",
  "currency",
  "date",
  "categoryId",
  "accountId",
  "source",
  "note",
  "fromAccountId",
  "toAccountId",
] as const;
export const importBody = z.strictObject({
  csv: z.string().max(500000),
  mapping: z.record(z.string(), z.number().int().min(0).max(99)),
});
type Input = z.infer<typeof importBody>;
type ResultRow = {
  row: number;
  status: "valid" | "duplicate" | "error" | "imported";
  message?: string;
  data?: Entry;
};
function read(input: Input) {
  let rows: string[][];
  try {
    rows = parse(input.csv.replace(/^\uFEFF/, ""), {
      skip_empty_lines: true,
      relax_column_count: true,
      bom: true,
    });
  } catch {
    throw new AuthError(400, "تعذر قراءة ملف CSV.");
  }
  if (!rows.length || rows.length > 1001 || rows[0]!.length > 100)
    throw new AuthError(400, "يجب أن يحتوي الملف على عناوين وحتى 1000 صف.");
  if (
    Object.keys(input.mapping).some(
      (k) => !names.includes(k as (typeof names)[number]),
    ) ||
    Object.values(input.mapping).some((i) => i >= rows[0]!.length) ||
    new Set(Object.values(input.mapping)).size !==
      Object.values(input.mapping).length
  )
    throw new AuthError(400, "تحقق من تعيين الأعمدة.");
  return rows;
}
function dataFor(row: string[], mapping: Input["mapping"]): Entry {
  const obj: Record<string, string | null> = {};
  for (const name of names)
    if (mapping[name] !== undefined)
      obj[name] = (row[mapping[name]!] ?? "").trim();
  const base = {
    type: obj.type,
    amount: obj.amount,
    currency: obj.currency,
    date: obj.date,
    note: obj.note ?? "",
  };
  return entry.parse(
    obj.type === "transfer"
      ? {
          ...base,
          fromAccountId: obj.fromAccountId,
          toAccountId: obj.toAccountId,
        }
      : {
          ...base,
          categoryId: obj.categoryId,
          accountId: obj.accountId || null,
          ...(obj.type === "income" ? { source: obj.source } : {}),
        },
  );
}
async function validate(userId: string, data: Entry) {
  const amount = minor(data.amount, data.currency);
  if (amount <= 0n) throw new AuthError(400, "تحقق من بيانات الصف.");
  const ids =
    data.type === "transfer"
      ? [data.fromAccountId, data.toAccountId]
      : data.accountId
        ? [data.accountId]
        : [];
  if (new Set(ids).size !== ids.length)
    throw new AuthError(400, "تحقق من بيانات الصف.");
  const accounts = await Account.find({
    userId,
    _id: { $in: ids },
    currency: data.currency,
    isArchived: false,
    isDeleted: false,
  });
  if (accounts.length !== ids.length)
    throw new AuthError(400, "تحقق من بيانات الصف.");
  if (
    data.type !== "transfer" &&
    !(await Category.exists({
      _id: data.categoryId,
      userId,
      type: data.type,
      isArchived: false,
    }))
  )
    throw new AuthError(400, "تحقق من بيانات الصف.");
  return amount;
}
function identity(data: Entry, amount: bigint) {
  return {
    type: data.type,
    amount,
    currency: data.currency,
    date: data.date,
    note: data.note,
    ...(data.type === "transfer"
      ? { fromAccountId: data.fromAccountId, toAccountId: data.toAccountId }
      : {
          categoryId: data.categoryId,
          accountId: data.accountId,
          ...(data.type === "income" ? { source: data.source } : {}),
        }),
  };
}
export async function preview(userId: string, input: Input) {
  const parsed = read(input),
    rows: ResultRow[] = [],
    seen = new Set<string>();
  for (let i = 1; i < parsed.length; i++) {
    try {
      if (parsed[i]!.length > parsed[0]!.length) throw new Error();
      const data = dataFor(parsed[i]!, input.mapping),
        amount = await validate(userId, data);
      const defaultAccount =
        data.type !== "transfer" && !data.accountId
          ? await Account.findOne({
              userId,
              currency: data.currency,
              isDefault: true,
            })
          : null;
      const normalized =
        data.type !== "transfer" && defaultAccount
          ? { ...data, accountId: String(defaultAccount._id) }
          : data;
      const query = identity(normalized, amount),
        sig = JSON.stringify(query, (_k, v: unknown) =>
          typeof v === "bigint" ? String(v) : v,
        );
      const duplicate =
        seen.has(sig) || !!(await Ledger.exists({ userId, ...query }));
      seen.add(sig);
      rows.push({
        row: i + 1,
        status: duplicate ? "duplicate" : "valid",
        data,
      });
    } catch {
      rows.push({
        row: i + 1,
        status: "error",
        message: "تحقق من البيانات والحساب والتصنيف والعملة.",
      });
    }
  }
  return {
    headers: parsed[0]!,
    rows,
    summary: {
      valid: rows.filter((r) => r.status === "valid").length,
      duplicate: rows.filter((r) => r.status === "duplicate").length,
      error: rows.filter((r) => r.status === "error").length,
    },
  };
}
export async function submit(userId: string, input: Input, key: string) {
  const fingerprint = createHash("sha256")
    .update(JSON.stringify(input))
    .digest("hex");
  return write(userId, async (tx) => {
    const prior = await ImportRequest.findOne({ userId, key }).session(tx);
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        throw new AuthError(409, "استُخدم مفتاح الطلب لبيانات مختلفة.");
      return prior.result;
    }
    const parsed = read(input),
      rows: ResultRow[] = [],
      seen = new Set<string>();
    for (let i = 1; i < parsed.length; i++) {
      let data: Entry;
      try {
        if (parsed[i]!.length > parsed[0]!.length) throw new Error();
        data = dataFor(parsed[i]!, input.mapping);
      } catch {
        rows.push({
          row: i + 1,
          status: "error",
          message: "تحقق من بيانات الصف.",
        });
        continue;
      }
      try {
        await validate(userId, data);
        const values = await fields(userId, data, tx),
          query = identity(
            data.type !== "transfer"
              ? {
                  ...data,
                  accountId:
                    "accountId" in values && values.accountId
                      ? String(values.accountId)
                      : null,
                }
              : data,
            values.amount,
          ),
          sig = JSON.stringify(query, (_k, v: unknown) =>
            typeof v === "bigint" ? String(v) : v,
          );
        if (
          seen.has(sig) ||
          (await Ledger.exists({ userId, ...query }).session(tx))
        ) {
          rows.push({ row: i + 1, status: "duplicate" });
          continue;
        }
        seen.add(sig);
        const Model = { income: Income, expense: Expense, transfer: Transfer }[
          data.type
        ];
        await new Model({ ...values, userId }).save({ session: tx });
        rows.push({ row: i + 1, status: "imported" });
      } catch (err) {
        if (!(err instanceof AuthError) && !(err instanceof z.ZodError))
          throw err;
        rows.push({
          row: i + 1,
          status: "error",
          message: "تحقق من الحساب والتصنيف والعملة والمبلغ.",
        });
      }
    }
    const result = {
      imported: rows.filter((r) => r.status === "imported").length,
      skipped: rows.filter((r) => r.status === "duplicate").length,
      errors: rows.filter((r) => r.status === "error").length,
      rows,
    };
    await new ImportRequest({ userId, key, fingerprint, result }).save({
      session: tx,
    });
    return result;
  });
}
