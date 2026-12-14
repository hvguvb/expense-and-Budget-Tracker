import { preferredTimezone } from "../settings/preferences";
import { api, ApiError } from "../../services/auth";
export const currencies = ["SYP", "USD", "EUR", "TRY", "SAR", "AED"];
export const accountTypes = {
  cash: "نقدي",
  bank: "بنك",
  card: "بطاقة",
  "e-wallet": "محفظة إلكترونية",
  savings: "ادخار",
  investment: "استثمار",
};
export const types = { income: "دخل", expense: "مصروف", transfer: "تحويل" };
export const sources = {
  salary: "راتب",
  freelance: "عمل حر",
  business: "أعمال",
  gift: "هدية",
  investment_return: "عائد استثمار",
  other: "أخرى",
};
export type Kind = keyof typeof types;
export interface Account {
  hasTransactions?: boolean;
  isDefault?: boolean;
  id: string;
  name: string;
  currency: string;
  type: keyof typeof accountTypes;
  color: string;
  openingBalance: string;
  balance: string;
  isArchived: boolean;
  version: number;
}
export interface Category {
  _id: string;
  nameArabic: string;
  type: "income" | "expense";
  color: string;
  icon: string;
  isDefault: boolean;
  isArchived: boolean;
  __v: number;
}
export interface Entry {
  isDemo: boolean;
  receipt?: { filename: string; contentType?: string; size?: number } | null;
  isRecurring?: boolean;
  id: string;
  type: Kind;
  currency: string;
  amount: string;
  date: string;
  categoryId: string | null;
  accountId: string | null;
  fromAccountId: string | null;
  toAccountId: string | null;
  source: keyof typeof sources | null;
  note: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}
export interface Balance {
  currency: string;
  balance: string;
}
export interface Accounts {
  items: Account[];
  totals: Balance[];
  unassigned: Balance[];
}
export interface Page {
  items: Entry[];
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}
export interface Data {
  userId?: string;
  onboarding?: "pending" | "optional" | "completed";
  accounts: Accounts;
  categories: Category[];
  currency: string;
}
export type Run = (
  operation: () => Promise<unknown>,
  message?: string,
) => Promise<boolean>;
export interface Actions {
  data: Data;
  busy: boolean;
  run: Run;
}
export async function finance<T = unknown>(
  path: string,
  method = "GET",
  body?: unknown,
  key?: string,
): Promise<T> {
  try {
    return await api(path, method, body, true, true, key);
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) location.replace("/login");
    throw e;
  }
}
export function day() {
  const d = new Date();
  if (preferredTimezone) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: preferredTimezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const part = (type: string) => parts.find((p) => p.type === type)?.value;
    return `${part("year")}-${part("month")}-${part("day")}`;
  }
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
export function entryAccounts(e: Entry, accounts: Account[]) {
  const name = (id: string | null) =>
    accounts.find((a) => a.id === id)?.name ?? (id ? "حساب محذوف" : "بلا حساب");
  return e.type === "transfer"
    ? name(e.fromAccountId) + " ← " + name(e.toAccountId)
    : name(e.accountId);
}
