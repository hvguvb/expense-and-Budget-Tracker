import express from "express";
import rateLimit from "express-rate-limit";
import PDFDocument from "pdfkit";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { importBody, preview, submit } from "../services/finance/imports.js";
import { history } from "../services/finance/history.js";
import { reports } from "../services/planning/reports.js";
import { currency, key, query } from "../validators/finance.js";
import { User } from "../models/user.js";
import { Account } from "../models/finance.js";
import { Category } from "../models/category.js";
import { Budget, BudgetPlan } from "../models/budget.js";
import { RecurringRule } from "../models/recurring.js";
import {
  SavingsGoal,
  GoalContribution,
  Debt,
  DebtPayment,
} from "../models/goals.js";

export const phase9Routes = express.Router();
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { message: "طلبات كثيرة. حاول لاحقاً." },
});
phase9Routes.post("/imports/preview", limiter, async (req, res) =>
  res.json(await preview(res.locals.owner, importBody.parse(req.body))),
);
phase9Routes.post("/imports", limiter, async (req, res) =>
  res.json(
    await submit(
      res.locals.owner,
      importBody.parse(req.body),
      key.parse(req.get("Idempotency-Key")),
    ),
  ),
);
const cell = (value: unknown) => {
  let s = value == null ? "" : String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
};
phase9Routes.get("/exports/transactions", async (req, res) => {
  const data = await history(res.locals.owner, query.parse(req.query), true);
  const keys = [
    "type",
    "amount",
    "currency",
    "date",
    "categoryId",
    "accountId",
    "source",
    "note",
    "fromAccountId",
    "toAccountId",
  ] as const;
  const lines = [
    keys.map(cell).join(","),
    ...data.items.map((row) => keys.map((k) => cell(row[k])).join(",")),
  ];
  res
    .set({
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="transactions.csv"',
    })
    .send("\ufeff" + lines.join("\r\n"));
});
phase9Routes.get("/exports/personal", async (_req, res) => {
  const userId = res.locals.owner;
  const [
    profile,
    accounts,
    categories,
    transactions,
    budgetPlans,
    budgets,
    recurring,
    goals,
    contributions,
    debts,
    payments,
  ] = await Promise.all([
    User.findById(userId),
    Account.find({ userId }).setOptions({ useBigInt64: true }).lean(),
    Category.find({ userId }).lean(),
    history(userId, query.parse({}), true),
    BudgetPlan.find({ userId }).lean(),
    Budget.find({ userId }).setOptions({ useBigInt64: true }).lean(),
    RecurringRule.find({ userId }).setOptions({ useBigInt64: true }).lean(),
    SavingsGoal.find({ userId }).setOptions({ useBigInt64: true }).lean(),
    GoalContribution.find({ userId }).setOptions({ useBigInt64: true }).lean(),
    Debt.find({ userId }).setOptions({ useBigInt64: true }).lean(),
    DebtPayment.find({ userId }).setOptions({ useBigInt64: true }).lean(),
  ]);
  const payload = {
    description:
      "Personal data export; monetary integer fields are minor units.",
    profile: profile?.toJSON(),
    accounts,
    categories,
    transactions: transactions.items,
    budgetPlans,
    budgets,
    recurring,
    goals,
    contributions,
    debts,
    payments,
  };
  res
    .set({
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="personal-data.json"',
    })
    .send(
      JSON.stringify(
        payload,
        (_k, v: unknown) => (typeof v === "bigint" ? String(v) : v),
        2,
      ),
    );
});
phase9Routes.get("/exports/monthly", async (req, res) => {
  const p = z
    .strictObject({
      month: z.string().regex(/^[1-9]\d{3}-(0[1-9]|1[0-2])$/),
      currency,
    })
    .parse(req.query);
  const from = p.month + "-01",
    end = new Date(from + "T00:00:00Z");
  end.setUTCMonth(end.getUTCMonth() + 1);
  end.setUTCDate(0);
  const data = await reports(res.locals.owner, {
    from,
    to: end.toISOString().slice(0, 10),
    currency: p.currency,
  });
  const doc = new PDFDocument({
    size: "A4",
    margin: 48,
    info: { Title: "Monthly report" },
  });
  const font = fileURLToPath(
    new URL("../../src/assets/NotoNaskhArabic-Regular.ttf", import.meta.url),
  );
  doc.registerFont("Arabic", font);
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition": 'attachment; filename="monthly-report.pdf"',
  });
  doc.pipe(res);
  doc
    .font("Arabic")
    .fontSize(20)
    .text("التقرير الشهري", { align: "right", features: ["liga"] });
  doc
    .moveDown()
    .font("Helvetica")
    .fontSize(14)
    .text(`${p.month}   ${p.currency}`, { align: "left" });
  doc.moveDown();
  const line = (label: string, amount: string) => {
    const y = doc.y;
    doc
      .font("Helvetica")
      .fontSize(14)
      .text(`${amount} ${p.currency}`, 48, y, { width: 220, align: "left" });
    doc
      .font("Arabic")
      .text(label, 280, y, { width: 267, align: "right", features: ["liga"] });
    doc.moveDown(0.5);
  };
  line("الدخل", data.income);
  line("المصروفات", data.expenses);
  line("الصافي", data.net);
  doc
    .moveDown()
    .font("Arabic")
    .text("المصروفات حسب التصنيف", { align: "right", features: ["liga"] });
  for (const c of data.categorySpending) line(c.name, c.amount);
  doc.end();
});
