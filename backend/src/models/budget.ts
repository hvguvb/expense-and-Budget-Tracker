import { Schema, model } from "mongoose";
import { maxMinorUnits, supportedCurrencies } from "../utils/money.js";
const period = {
  userId: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
    immutable: true,
  },
  month: { type: String, required: true, match: /^[0-9]{4}-(0[1-9]|1[0-2])$/ },
  currency: { type: String, enum: supportedCurrencies, required: true },
} as const;
const plan = new Schema(
  {
    ...period,
    mode: { type: String, enum: ["percentage", "fixed"], required: true },
    carryForward: { type: Boolean, default: false },
    revision: { type: String, required: true },
  },
  { timestamps: true, strict: "throw" },
);
plan.index({ userId: 1, currency: 1, month: -1 }, { unique: true });
export const BudgetPlan = model("BudgetPlan", plan);

const budget = new Schema(
  {
    ...period,
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: "Category",
      required: true,
    },
    amount: {
      type: Schema.Types.BigInt,
      required: true,
      validate: (v: bigint) => v >= 0n && v <= maxMinorUnits,
    },
    percent: {
      type: Number,
      min: 0,
      max: 100,
      required: true,
      validate: Number.isInteger,
    },
    alertPercent: {
      type: Number,
      min: 1,
      max: 100,
      default: 80,
      validate: Number.isInteger,
    },
  },
  { timestamps: true, strict: "throw" },
);
budget.index(
  { userId: 1, currency: 1, month: 1, categoryId: 1 },
  { unique: true },
);
budget.index({ userId: 1, categoryId: 1 });
export const Budget = model("Budget", budget);
