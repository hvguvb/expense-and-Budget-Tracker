import { z } from "zod";
import { accountKinds, sources } from "../models/finance.js";
import { supportedCurrencies } from "../utils/money.js";
export const id = z
  .string()
  .length(24)
  .regex(/^[a-f0-9]{24}$/);
const text = z.string().trim().min(1).max(80);
const color = z.string().regex(/^#[a-f0-9]{6}$/i);
export const currency = z.enum(supportedCurrencies);
export const money = z
  .string()
  .max(40)
  .regex(/^\d+(?:\.\d+)?$/);
const date = z.iso.date().refine((v) => !v.startsWith("0000"));
export const kind = z.enum(["income", "expense", "transfer"]);
export const version = z.number().int().min(0);
export const key = z.uuid();
export const account = z.strictObject({
  name: text,
  type: z.enum(accountKinds),
  currency,
  openingBalance: z
    .string()
    .max(40)
    .regex(/^-?\d+(?:\.\d+)?$/),
  color,
});
export const accountEdit = account
  .omit({ currency: true })
  .extend({ version, isArchived: z.boolean() });
export const category = z.strictObject({
  nameArabic: text,
  type: z.enum(["expense", "income"]),
  color,
  icon: z.string().trim().min(1).max(40),
});
export const categoryEdit = category
  .omit({ type: true })
  .extend({ isArchived: z.boolean(), version });
export const item = z.strictObject({ id, version });
export const selected = z
  .array(item)
  .min(1)
  .max(100)
  .refine((a) => new Set(a.map((x) => x.id)).size === a.length);
export const reorder = z.strictObject({ items: selected });
export const bulk = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("delete"), items: selected }),
  z.strictObject({
    action: z.literal("categorize"),
    categoryId: id,
    items: selected,
  }),
]);
const base = {
  amount: money,
  currency,
  date,
  note: z.string().trim().max(500).default(""),
};
const attached = { accountId: id.nullable().default(null), categoryId: id };
export const entry = z.discriminatedUnion("type", [
  z.strictObject({
    ...base,
    ...attached,
    type: z.literal("income"),
    source: z.enum(sources),
  }),
  z.strictObject({ ...base, ...attached, type: z.literal("expense") }),
  z.strictObject({
    ...base,
    type: z.literal("transfer"),
    fromAccountId: id,
    toAccountId: id,
  }),
]);
export type Entry = z.infer<typeof entry>;
export const query = z
  .strictObject({
    type: kind.optional(),
    categoryId: id.optional(),
    accountId: id.optional(),
    currency: currency.optional(),
    q: z.string().trim().max(100).optional(),
    from: date.optional(),
    to: date.optional(),
    min: money.optional(),
    max: money.optional(),
    sort: z.enum(["date", "amount"]).default("date"),
    direction: z.enum(["asc", "desc"]).default("desc"),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to)
  .refine((v) => (!v.min && !v.max && v.sort !== "amount") || !!v.currency);
export type Filters = z.infer<typeof query>;
