import { preferredTimezone } from "../settings/preferences";
import { day, type Category } from "../finance/data";
export const timezone = () =>
  preferredTimezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
export const currentMonth = () => day().slice(0, 7);
export type Mode = "percentage" | "fixed";
export interface Allocation {
  categoryId: string;
  allocation: string;
  amount: string;
  spent: string;
  remaining: string;
  projected: string;
  percent: number;
  alertPercent: number;
  used: string | null;
  carry: string;
  hasCarry: boolean;
  warnings: string[];
  configured: boolean;
}
export interface Budget {
  mode: Mode;
  revision: string | null;
  total: string;
  remaining: string | null;
  items: Allocation[];
  carryForward: boolean;
  inherited: boolean;
}
export interface Summary {
  balances: { currency: string; balance: string }[];
  month: string;
  currency: string;
  current: boolean;
  end: string;
  comparisonEnd: string;
  weekStart: string;
  balance: string;
  income: string;
  salary: string;
  additional: string;
  expenses: string;
  week: string;
  day: string;
  savings: string;
  savingsRate: string | null;
  change: string | null;
  previousExpenses: string;
  highest: { categoryId: string; amount: string } | null;
  hasActivity: boolean;
  empty: boolean;
  demo: boolean;
  budget: Budget;
  insights: string[];
}
export const months = [
  "يناير",
  "فبراير",
  "مارس",
  "أبريل",
  "مايو",
  "يونيو",
  "يوليو",
  "أغسطس",
  "سبتمبر",
  "أكتوبر",
  "نوفمبر",
  "ديسمبر",
];
const suggested = new Map<string, number>([
  ["طعام", 25],
  ["مواصلات", 10],
  ["سكن", 30],
  ["صحة", 10],
  ["تسوّق", 10],
  ["فواتير", 10],
  ["أخرى", 5],
]);
export function expenseCategories(categories: Category[]) {
  return categories.filter((c) => c.type === "expense" && !c.isArchived);
}
export type Draft = Record<
  string,
  { percentage: string; fixed: string; threshold: string }
>;
export function initialDraft(categories: Category[], budget?: Budget) {
  const draft: Draft = {};
  for (const c of categories) {
    const item = budget?.items.find(
      (i) => i.categoryId === c._id && i.configured,
    );
    const share =
      budget?.revision && budget.mode === "percentage"
        ? item?.percent
        : c.isDefault
          ? suggested.get(c.nameArabic)
          : undefined;
    draft[c._id] = {
      percentage: share ? String(share) : "",
      fixed: budget?.mode === "fixed" && item ? item.allocation : "",
      threshold: String(item?.alertPercent ?? 80),
    };
  }
  return draft;
}
export function planItems(mode: Mode, draft: Draft) {
  return Object.entries(draft)
    .filter(([, v]) => v[mode].trim() && v[mode].trim() !== "0")
    .map(([categoryId, v]) => ({
      categoryId,
      alertPercent: Number(v.threshold),
      ...(mode === "fixed"
        ? { amount: v.fixed.trim() }
        : { percent: Number(v.percentage) }),
    }));
}
