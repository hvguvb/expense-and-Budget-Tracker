import { Schema, model, Types } from "mongoose";
import {
  maxMinorUnits,
  supportedCurrencies,
  type Currency,
} from "../utils/money.js";
export const accountKinds = [
  "cash",
  "bank",
  "card",
  "e-wallet",
  "savings",
  "investment",
] as const;
export const sources = [
  "salary",
  "freelance",
  "business",
  "gift",
  "investment_return",
  "other",
] as const;
const owner = {
  type: Schema.Types.ObjectId,
  ref: "User",
  required: true,
  immutable: true,
} as const;
const cash = {
  type: Schema.Types.BigInt,
  required: true,
  validate: (n: bigint) => n >= -maxMinorUnits && n <= maxMinorUnits,
} as const;
const currency = {
  type: String,
  enum: supportedCurrencies,
  required: true,
} as const;
const options = {
  timestamps: true,
  optimisticConcurrency: true,
  strict: "throw",
} as const;
const accounts = new Schema(
  {
    userId: owner,
    name: { type: String, trim: true, required: true, maxlength: 80 },
    type: { type: String, enum: accountKinds, required: true },
    openingBalance: cash,
    currency: { ...currency, immutable: true },
    color: { type: String, required: true },
    isArchived: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false },
    isDefault: { type: Boolean, default: false },
  },
  options,
);
accounts.index({ userId: 1, isArchived: 1, name: 1 });
accounts.index(
  { userId: 1, currency: 1 },
  { unique: true, partialFilterExpression: { isDefault: true } },
);
export const Account = model("Account", accounts);
export type Kind = "income" | "expense" | "transfer";
export interface LedgerFields {
  userId: Types.ObjectId;
  type: Kind;
  amount: bigint;
  currency: Currency;
  date: string;
  note: string;
  source: string | null;
  accountId: Types.ObjectId | null;
  categoryId: Types.ObjectId | null;
  fromAccountId: Types.ObjectId | null;
  toAccountId: Types.ObjectId | null;
  isRecurring: boolean;
  isDemo: boolean;
  recurrenceRule: string | null;
  createdAt: Date;
  updatedAt: Date;
  receipt?: {
    key: string;
    filename: string;
    mime: string;
    size: number;
  } | null;
}
const ref = (modelName: string) => ({
  type: Schema.Types.ObjectId,
  ref: modelName,
  default: null,
});
const schema = new Schema<LedgerFields>(
  {
    userId: owner,
    amount: { ...cash, validate: (v: bigint) => v > 0n && v <= maxMinorUnits },
    currency,
    date: { type: String, required: true },
    note: { type: String, default: "", maxlength: 500 },
    source: { type: String, enum: [...sources, null], default: null },
    accountId: ref("Account"),
    categoryId: ref("Category"),
    fromAccountId: ref("Account"),
    toAccountId: ref("Account"),
    isRecurring: { type: Boolean, default: false },
    isDemo: { type: Boolean, default: false },
    recurrenceRule: { type: String, default: null },
    receipt: {
      type: new Schema(
        {
          key: { type: String, required: true },
          filename: { type: String, required: true },
          mime: { type: String, required: true },
          size: { type: Number, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
  },
  { ...options, discriminatorKey: "type" },
);
for (const field of [
  "categoryId",
  "accountId",
  "fromAccountId",
  "toAccountId",
  "type",
  "currency",
])
  schema.index({ userId: 1, [field]: 1, date: -1, _id: -1 });
schema.index({ userId: 1, date: -1, _id: -1 });
schema.index(
  { userId: 1, isDemo: 1 },
  { partialFilterExpression: { isDemo: true } },
);
schema.index({ userId: 1, currency: 1, amount: 1, _id: 1 });
export const Ledger = model("Transaction", schema);
export const Income = Ledger.discriminator("Income", new Schema({}), "income");
export const Expense = Ledger.discriminator(
  "Expense",
  new Schema({}),
  "expense",
);
export const Transfer = Ledger.discriminator(
  "Transfer",
  new Schema({}),
  "transfer",
);
const requests = new Schema(
  {
    userId: owner,
    key: { type: String, required: true },
    fingerprint: { type: String, required: true },
    transactionId: { type: Schema.Types.ObjectId, required: true },
  },
  { timestamps: true },
);
requests.index({ userId: 1, key: 1 }, { unique: true });
export const CreationRequest = model("CreationRequest", requests);
