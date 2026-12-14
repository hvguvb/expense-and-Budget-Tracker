import { model, Schema } from "mongoose";
import { maxMinorUnits, supportedCurrencies } from "../utils/money.js";
const schema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },
    deletionRequestedAt: { type: Date, default: null },
    deletionDueAt: { type: Date, default: null },
    financeRevision: { type: Number, default: 0, select: false },
    categoriesInitialized: { type: Boolean, default: false, select: false },
    onboarding: {
      type: String,
      enum: ["pending", "optional", "completed"],
      default: "optional",
    },
    setupKey: { type: String, select: false },
    setupHash: { type: String, select: false },
    failedLogins: { type: Number, default: 0, select: false },
    lockUntil: { type: Date, default: null, select: false },
    passwordHash: { type: String, required: true, select: false },
    emailVerifiedAt: { type: Date, default: null },
    preferredCurrency: {
      type: String,
      enum: supportedCurrencies,
      default: "SYP",
      required: true,
    },
    firstDayOfWeek: { type: Number, default: 6, min: 0, max: 6 },
    theme: {
      type: String,
      enum: ["light", "dark", "system"],
      default: "system",
    },
    timezone: { type: String, default: null },
    defaultAccountId: { type: Schema.Types.ObjectId, default: null },
    notificationPreferences: {
      budget: { type: Boolean, default: true },
      debt: { type: Boolean, default: true },
      recurring: { type: Boolean, default: true },
      savings: { type: Boolean, default: true },
    },
    budgetPreferences: { carryForward: { type: Boolean, default: false } },
    monthlySalaryCurrency: {
      type: String,
      enum: supportedCurrencies,
      default: null,
    },
    monthlySalary: {
      type: Schema.Types.BigInt,
      default: 0n,
      required: true,
      validate: (v: bigint) => v >= 0n && v <= maxMinorUnits,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
    strict: "throw",
    toJSON: {
      transform: (_doc, ret) => ({
        id: ret._id,
        name: ret.name,
        email: ret.email,
        preferredCurrency: ret.preferredCurrency,
        onboarding: ret.onboarding,
        monthlySalaryMinor: String(ret.monthlySalary),
        monthlySalaryCurrency:
          ret.monthlySalaryCurrency ?? ret.preferredCurrency,
        emailVerified: Boolean(ret.emailVerifiedAt),
      }),
    },
  },
);
schema.index({ email: 1 }, { unique: true });
export const User = model("User", schema);
