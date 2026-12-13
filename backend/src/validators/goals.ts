import { z } from "zod";
import { id, money, currency, version } from "./finance.js";
import { timezone } from "./planning.js";
const date = z.iso.date().refine((s) => s >= "1900-01-01" && s <= "9998-12-31");
const text = z.string().trim().min(1).max(80);
const note = z.string().trim().max(500).default("");
const goalFields = {
  name: text,
  targetAmount: money,
  targetDate: date.nullable(),
  color: z.string().regex(/^#[a-f0-9]{6}$/i),
  icon: z.string().trim().min(1).max(40),
};
export const goalCreate = z.strictObject({
  ...goalFields,
  currency,
  accountId: id,
});
export const goalEdit = z.strictObject({
  version,
  data: z.strictObject(goalFields),
});
export const goalStatus = z.strictObject({
  version,
  status: z.enum(["active", "paused"]),
});
export const contribution = z.strictObject({
  amount: money,
  date,
  accountId: id,
  note,
  direction: z.enum(["deposit", "withdraw"]),
  timezone,
});
const debtFields = {
  type: z.enum(["I_owe", "owed_to_me"]),
  personOrCompany: text,
  originalAmount: money,
  dueDate: date.nullable(),
  note,
};
export const debtCreate = z.strictObject({ ...debtFields, currency });
export const debtEdit = z.strictObject({
  version,
  data: z.strictObject(debtFields),
});
export const payment = z.strictObject({
  amount: money,
  date,
  note,
  confirmOverpayment: z.boolean().default(false),
  version: version.optional(),
  timezone,
});
