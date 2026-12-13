import { z } from "zod";
import { entry, version } from "./finance.js";
import { timezone } from "./planning.js";
const date = z.iso.date().refine((s) => s >= "1900-01-01" && s <= "9998-12-31");
const schedule = z.strictObject({
  frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
  startDate: date,
  endDate: date.nullable().default(null),
  timezone,
});
const input = z
  .object({ type: z.enum(["income", "expense"]) })
  .loose()
  .transform((value, ctx) => {
    const { frequency, startDate, endDate, timezone: tz, ...data } = value;
    const rule = schedule.safeParse({
      frequency,
      startDate,
      endDate,
      timezone: tz,
    });
    const transaction = entry.safeParse({ ...data, date: startDate });
    if (
      !rule.success ||
      !transaction.success ||
      transaction.data.type === "transfer" ||
      (rule.data.endDate && rule.data.endDate < rule.data.startDate)
    ) {
      ctx.addIssue({ code: "custom", message: "Invalid recurring rule" });
      return z.NEVER;
    }
    return { ...transaction.data, ...rule.data };
  });
export const recurringInput = input;
export const recurringEdit = z.strictObject({ version, data: input });
