import { Schema, model } from "mongoose";
import { supportedCurrencies } from "../utils/money.js";
import { sources } from "./finance.js";
const rule = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    type: { type: String, enum: ["income", "expense"], required: true },
    amount: { type: Schema.Types.BigInt, required: true },
    currency: { type: String, enum: supportedCurrencies, required: true },
    categoryId: { type: Schema.Types.ObjectId, required: true },
    accountId: { type: Schema.Types.ObjectId, required: true },
    note: { type: String, default: "" },
    source: { type: String, enum: [...sources, null], default: null },
    frequency: {
      type: String,
      enum: ["daily", "weekly", "monthly", "yearly"],
      required: true,
    },
    startDate: { type: String, required: true },
    endDate: { type: String, default: null },
    timezone: { type: String, required: true },
    nextRunDate: { type: String, default: null },
    lastPostedDate: { type: String, default: null },
    status: {
      type: String,
      enum: ["active", "paused", "cancelled", "completed"],
      default: "active",
    },
    blocked: { type: String, default: null },
  },
  { timestamps: true, optimisticConcurrency: true, strict: "throw" },
);
rule.index({ status: 1, nextRunDate: 1 });
rule.index({ userId: 1, status: 1, nextRunDate: 1 });
export const RecurringRule = model("RecurringRule", rule);
const occurrence = new Schema(
  {
    ruleId: { type: Schema.Types.ObjectId, required: true },
    date: { type: String, required: true },
    transactionId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);
occurrence.index({ ruleId: 1, date: 1 }, { unique: true });
export const RecurringOccurrence = model("RecurringOccurrence", occurrence);
const requests = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, required: true },
    key: { type: String, required: true },
    fingerprint: { type: String, required: true },
    ruleId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);
requests.index({ userId: 1, key: 1 }, { unique: true });
export const RecurringRequest = model("RecurringRequest", requests);
