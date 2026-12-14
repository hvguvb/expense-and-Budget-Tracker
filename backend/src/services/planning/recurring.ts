import { Types } from "mongoose";
import { createHash } from "node:crypto";
import type { z } from "zod";
import {
  RecurringRule,
  RecurringOccurrence,
  RecurringRequest,
} from "../../models/recurring.js";
import { Income, Expense } from "../../models/finance.js";
import { formatMinorUnits } from "../../utils/money.js";
import { AuthError } from "../../utils/authError.js";
import type { recurringInput } from "../../validators/recurring.js";
import { fields } from "../finance/entries.js";
import { invalid, missing, revision, write } from "../finance/common.js";
import { todayIn } from "./period.js";

type Input = z.infer<typeof recurringInput>;
type Frequency = Input["frequency"];
const dayMs = 86400000;
const millis = (s: string) => Date.parse(s + "T00:00:00Z");
const iso = (v: number) => new Date(v).toISOString().slice(0, 10);
// Find the first date at or after the requested date, always anchoring month/year to start.
export function nextOccurrence(
  start: string,
  frequency: Frequency,
  earliest: string,
): string {
  if (earliest <= start) return start;
  const initial = new Date(millis(start)),
    target = new Date(millis(earliest));
  if (frequency === "daily" || frequency === "weekly") {
    const step = frequency === "daily" ? 1 : 7;
    return iso(
      millis(start) +
        Math.ceil((millis(earliest) - millis(start)) / (step * dayMs)) *
          step *
          dayMs,
    );
  }
  const originalDay = initial.getUTCDate(),
    startMonth = initial.getUTCFullYear() * 12 + initial.getUTCMonth();
  const targetMonth = target.getUTCFullYear() * 12 + target.getUTCMonth();
  const step = frequency === "monthly" ? 1 : 12;
  let index = Math.max(0, Math.floor((targetMonth - startMonth) / step));
  const at = (i: number) => {
    const total = startMonth + i * step,
      year = Math.floor(total / 12),
      month = total % 12;
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return iso(Date.UTC(year, month, Math.min(originalDay, last)));
  };
  let result = at(index);
  if (result < earliest) result = at(++index);
  return result;
}
const following = (s: string) => iso(millis(s) + dayMs);
function display(rule: InstanceType<typeof RecurringRule>) {
  return {
    id: rule.id,
    type: rule.type,
    amount: formatMinorUnits(rule.amount, rule.currency),
    currency: rule.currency,
    categoryId: String(rule.categoryId),
    accountId: String(rule.accountId),
    note: rule.note,
    ...(rule.type === "income" ? { source: rule.source } : {}),
    frequency: rule.frequency,
    startDate: rule.startDate,
    endDate: rule.endDate,
    timezone: rule.timezone,
    nextRunDate: rule.nextRunDate,
    status: rule.status,
    blocked: rule.blocked,
    version: rule.__v,
  };
}
function validNext(input: Input, earliest: string) {
  const next = nextOccurrence(input.startDate, input.frequency, earliest);
  return input.endDate && next > input.endDate ? null : next;
}
async function owned(
  userId: string,
  id: string,
  tx: Parameters<typeof fields>[2],
) {
  const rule = await RecurringRule.findOne({ userId, _id: id }).session(tx);
  if (!rule) throw missing();
  return rule;
}
export async function listRules(
  userId: string,
  upcoming = false,
  timezone = "UTC",
) {
  const today = todayIn(timezone),
    end = iso(millis(today) + 30 * dayMs);
  const rules = await RecurringRule.find({
    userId,
    ...(upcoming
      ? {
          status: "active",
          blocked: null,
          nextRunDate: { $gte: today, $lte: end },
        }
      : {}),
  })
    .sort({ nextRunDate: 1, _id: 1 })
    .setOptions({ useBigInt64: true });
  return { items: rules.map(display) };
}
export function createRule(userId: string, input: Input, key: string) {
  return write(userId, async (tx) => {
    const fingerprint = createHash("sha256")
      .update(JSON.stringify(input))
      .digest("hex");
    const prior = await RecurringRequest.findOne({ userId, key }).session(tx);
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        throw new AuthError(409, "استُخدم مفتاح الطلب لعملية مختلفة.");
      return display(await owned(userId, String(prior.ruleId), tx));
    }
    const data = await fields(userId, input, tx);
    const nextRunDate = validNext(input, input.startDate);
    const { date: _date, ...stored } = data;
    const { date: _inputDate, ...schedule } = input;
    void _date;
    void _inputDate;
    const rule = new RecurringRule({
      ...schedule,
      ...stored,
      userId,
      nextRunDate,
      status: nextRunDate ? "active" : "completed",
    });
    await rule.save({ session: tx });
    await new RecurringRequest({
      userId,
      key,
      fingerprint,
      ruleId: rule._id,
    }).save({ session: tx });
    return display(rule);
  });
}
export function editRule(
  userId: string,
  id: string,
  input: Input,
  version: number,
) {
  return write(userId, async (tx) => {
    const rule = await owned(userId, id, tx);
    revision(rule.__v, version);
    if (rule.status === "cancelled")
      throw invalid("لا يمكن تعديل قاعدة ملغاة.");
    const data = await fields(userId, input, tx);
    const today = todayIn(input.timezone);
    const earliest =
      rule.lastPostedDate && rule.lastPostedDate >= today
        ? following(rule.lastPostedDate)
        : today;
    const nextRunDate = validNext(input, earliest);
    const { date: _date, ...stored } = data;
    const { date: _inputDate, ...schedule } = input;
    void _date;
    void _inputDate;
    rule.set({
      ...schedule,
      ...stored,
      source: input.type === "income" ? input.source : null,
      nextRunDate,
      blocked: null,
      status: nextRunDate
        ? rule.status === "paused"
          ? "paused"
          : "active"
        : "completed",
    });
    await rule.save({ session: tx });
    return display(rule);
  });
}
export function changeRule(
  userId: string,
  id: string,
  action: "pause" | "resume" | "cancel",
  version: number,
  now = new Date(),
) {
  return write(userId, async (tx) => {
    const rule = await owned(userId, id, tx);
    revision(rule.__v, version);
    if (
      (action === "pause" && rule.status !== "active") ||
      (action === "resume" && rule.status !== "paused") ||
      (action === "cancel" && !["active", "paused"].includes(rule.status))
    )
      throw invalid("حالة التكرار لا تسمح بهذا الإجراء.");
    if (action === "resume") {
      const today = todayIn(rule.timezone, now);
      const earliest =
        rule.lastPostedDate && rule.lastPostedDate >= today
          ? following(rule.lastPostedDate)
          : today;
      const next = nextOccurrence(rule.startDate, rule.frequency, earliest);
      rule.nextRunDate = rule.endDate && next > rule.endDate ? null : next;
      rule.status = rule.nextRunDate ? "active" : "completed";
    } else {
      rule.status = action === "pause" ? "paused" : "cancelled";
      if (action === "cancel") rule.nextRunDate = null;
    }
    rule.blocked = null;
    await rule.save({ session: tx });
    return display(rule);
  });
}
async function postOne(userId: string, id: string, now: Date) {
  return write(userId, async (tx) => {
    const rule = await owned(userId, id, tx);
    if (
      rule.status !== "active" ||
      !rule.nextRunDate ||
      rule.nextRunDate > todayIn(rule.timezone, now)
    )
      return false;
    const date = rule.nextRunDate;
    const base = {
      amount: formatMinorUnits(rule.amount, rule.currency),
      currency: rule.currency,
      date,
      categoryId: String(rule.categoryId),
      accountId: String(rule.accountId),
      note: rule.note,
    };
    const input =
      rule.type === "income"
        ? { ...base, type: "income" as const, source: rule.source! }
        : { ...base, type: "expense" as const };
    const checked = await fields(userId, input, tx);
    const model = rule.type === "income" ? Income : Expense;
    const row = new model({
      ...checked,
      userId,
      isRecurring: true,
      recurrenceRule: rule.id,
    });
    await row.save({ session: tx });
    await new RecurringOccurrence({
      ruleId: rule._id,
      date,
      transactionId: row._id,
    }).save({ session: tx });
    rule.lastPostedDate = date;
    const next = nextOccurrence(
      rule.startDate,
      rule.frequency,
      following(date),
    );
    rule.nextRunDate = rule.endDate && next > rule.endDate ? null : next;
    if (!rule.nextRunDate) rule.status = "completed";
    rule.blocked = null;
    await rule.save({ session: tx });
    return true;
  });
}
export async function processRules(userId?: string, now = new Date()) {
  const ceiling = iso(now.getTime() + 2 * dayMs);
  const candidates = await RecurringRule.find({
    ...(userId ? { userId } : {}),
    status: "active",
    nextRunDate: { $lte: ceiling },
  })
    .select("userId timezone nextRunDate __v")
    .lean();
  let posted = 0,
    blocked = 0;
  for (const candidate of candidates) {
    const owner = String(candidate.userId),
      id = String(candidate._id);
    if (
      !candidate.nextRunDate ||
      candidate.nextRunDate > todayIn(candidate.timezone, now)
    )
      continue;
    try {
      for (let i = 0; i < 1000; i++) {
        if (!(await postOne(owner, id, now))) break;
        posted++;
      }
    } catch (error) {
      if (!(error instanceof AuthError) || ![400, 404].includes(error.status)) {
        console.error("Recurring rule processing failed", id);
        blocked++;
        continue;
      }
      await write(owner, async (tx) =>
        RecurringRule.updateOne(
          {
            _id: new Types.ObjectId(id),
            userId: owner,
            status: "active",
            nextRunDate: candidate.nextRunDate!,
            __v: candidate.__v,
          },
          { $set: { blocked: "تحقق من الحساب والتصنيف لهذه القاعدة." } },
          { session: tx },
        ),
      ).catch((error) => {
        if (!(error instanceof AuthError && error.status === 404)) throw error;
      });
      blocked++;
    }
  }
  return { posted, blocked };
}
