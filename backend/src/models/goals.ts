import { Schema, model } from "mongoose";
import { supportedCurrencies } from "./../utils/money.js";
const owner = {
  type: Schema.Types.ObjectId,
  required: true,
  immutable: true,
} as const;
const money = { type: Schema.Types.BigInt, required: true } as const;
const options = {
  timestamps: true,
  optimisticConcurrency: true,
  strict: "throw",
} as const;
const goal = new Schema(
  {
    userId: owner,
    name: { type: String, required: true },
    currency: {
      type: String,
      enum: supportedCurrencies,
      required: true,
      immutable: true,
    },
    targetAmount: money,
    currentAmount: { ...money, default: 0n },
    targetDate: { type: String, default: null },
    color: { type: String, required: true },
    icon: { type: String, required: true },
    accountId: { ...owner, ref: "Account" },
    status: { type: String, enum: ["active", "paused"], default: "active" },
  },
  options,
);
goal.index({ userId: 1, status: 1 });
export const SavingsGoal = model("SavingsGoal", goal);
const contribution = new Schema(
  {
    userId: owner,
    goalId: { ...owner, ref: "SavingsGoal" },
    amount: money,
    direction: { type: String, enum: ["deposit", "withdraw"], required: true },
    date: { type: String, required: true },
    accountId: { ...owner, ref: "Account" },
    note: { type: String, default: "" },
    transactionId: { ...owner, ref: "Transaction" },
  },
  { timestamps: true },
);
contribution.index({ userId: 1, goalId: 1, date: -1 });
contribution.index({ transactionId: 1 }, { unique: true });
export const GoalContribution = model("GoalContribution", contribution);
const debt = new Schema(
  {
    userId: owner,
    type: { type: String, enum: ["I_owe", "owed_to_me"], required: true },
    personOrCompany: { type: String, required: true },
    originalAmount: money,
    paidAmount: { ...money, default: 0n },
    currency: {
      type: String,
      enum: supportedCurrencies,
      required: true,
      immutable: true,
    },
    dueDate: { type: String, default: null },
    note: { type: String, default: "" },
  },
  options,
);
debt.index({ userId: 1, dueDate: 1 });
export const Debt = model("Debt", debt);
const payment = new Schema(
  {
    userId: owner,
    debtId: { ...owner, ref: "Debt" },
    amount: money,
    date: { type: String, required: true },
    note: { type: String, default: "" },
  },
  { timestamps: true },
);
payment.index({ userId: 1, debtId: 1, date: -1 });
export const DebtPayment = model("DebtPayment", payment);
const requests = new Schema(
  {
    userId: owner,
    key: { type: String, required: true },
    fingerprint: { type: String, required: true },
    kind: { type: String, required: true },
    resourceId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);
requests.index({ userId: 1, key: 1 }, { unique: true });
export const GoalDebtRequest = model("GoalDebtRequest", requests);
