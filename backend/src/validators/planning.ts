import { z } from "zod";
import { account, id, money, currency } from "./finance.js";
import { sources } from "../models/finance.js";
const month = z.string().regex(/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/);
export const timezone = z
  .string()
  .max(80)
  .refine((v) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: v });
      return true;
    } catch {
      return false;
    }
  })
  .default("UTC");
export const period = z.strictObject({ month, currency, timezone });
const reportDate = z.iso
  .date()
  .refine((value) => value >= "1010-01-01" && value <= "9998-12-31");
export const reportPeriod = z
  .strictObject({ from: reportDate, to: reportDate, currency })
  .refine(
    (value) =>
      value.from <= value.to &&
      Date.parse(value.to) - Date.parse(value.from) <= 3659 * 86400000,
  );
const threshold = z.number().int().min(1).max(100).default(80);
const share = z.strictObject({
  categoryId: id,
  percent: z.number().int().min(1).max(100),
  alertPercent: threshold,
});
const limit = z.strictObject({
  categoryId: id,
  amount: money,
  alertPercent: threshold,
});
const shares = z.array(share).min(1).max(100);
const settings = {
  ...period.shape,
  revision: z.uuid().nullable(),
  carryForward: z.boolean().default(false),
};
export const plan = z.discriminatedUnion("mode", [
  z.strictObject({ ...settings, mode: z.literal("percentage"), items: shares }),
  z.strictObject({
    ...settings,
    mode: z.literal("fixed"),
    items: z.array(limit).min(1).max(200),
  }),
]);
export type PlanInput = z.infer<typeof plan>;
export const onboarding = z.strictObject({
  currency,
  timezone,
  income: z.strictObject({ source: z.enum(sources), amount: money }).optional(),
  account: account
    .pick({ name: true, type: true, openingBalance: true })
    .optional(),
  items: shares.optional(),
});
export type Setup = z.infer<typeof onboarding>;
export const setupStep = z.union([
  onboarding.pick({ currency: true, income: true }).required(),
  z.strictObject({ items: z.array(share).max(100) }),
]);
export const demo = period.pick({ currency: true, timezone: true });
