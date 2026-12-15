import { afterAll, beforeAll, it, expect } from "vitest";
import { randomUUID } from "node:crypto";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { actor, acct, type Actor } from "./financeFixture.js";
import { monthWindow, todayIn } from "../src/services/planning/period.js";
import { progress } from "../src/services/planning/progress.js";
import { loadPlans } from "../src/services/planning/plans.js";
import { summarize } from "../src/services/planning/totals.js";
import mongoose from "mongoose";
import { User } from "../src/models/user.js";
import { Budget } from "../src/models/budget.js";
import { Category } from "../src/models/category.js";
import { Ledger } from "../src/models/finance.js";
import { ReceiptCleanup } from "../src/models/receiptCleanup.js";

let db: MongoMemoryReplSet;
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await connectDatabase(db.getUri("tracker_planning_test"));
}, 900000);
afterAll(async () => {
  await disconnectDatabase();
  await db?.stop();
});
const currency = "USD",
  month = "2024-02";
const query = { currency, month };
it("compares equal elapsed days even on the final day of a shorter current month", () => {
  expect(monthWindow("2025-02", "2025-02-28").comparisonEnd).toBe("2025-01-28");
  expect(monthWindow("2024-02", "2024-02-29").comparisonEnd).toBe("2024-01-29");
  expect(monthWindow("2024-03", "2024-03-31").comparisonEnd).toBe("2024-02-29");
  expect(monthWindow("2025-02", "2025-03-01").comparisonEnd).toBe("2025-01-31");
  expect(monthWindow("2025-01", "2025-01-01").previous).toBe("2024-12");
});
function read(a: Actor, m = month, c = currency) {
  return a
    .req("get", "/dashboard")
    .query({ month: m, currency: c })
    .expect(200);
}
function expense(a: Actor, amount: string, date = "2024-02-29") {
  return a
    .req("post", "/expenses")
    .send({ date, amount, categoryId: a.expense, currency })
    .expect(201);
}
function income(
  a: Actor,
  amount: string,
  source = "salary",
  date = "2024-02-01",
) {
  return a
    .req("post", "/income")
    .send({ date, amount, categoryId: a.income, currency, source })
    .expect(201);
}
function fixed(a: Actor, amount: string, carryForward = false) {
  return {
    ...query,
    mode: "fixed",
    revision: null,
    carryForward,
    items: [{ categoryId: a.expense, amount }],
  };
}
it("totals 2000 salary and 2000 freelance as 4000 USD for a user preferring SYP", async () => {
  const a = await actor();
  await income(a, "2000", "freelance");
  await income(a, "2000", "salary");
  expect((await read(a)).body).toMatchObject({
    income: "4000.00",
    balance: "4000.00",
    salary: "2000.00",
    additional: "2000.00",
  });
  expect((await read(a, month, "SYP")).body.income).toBe("0");
});
it("shows all currency balances together and combines sources without mixing owners, currencies or future dates", async () => {
  const a = await actor(),
    b = await actor();
  const add = async (
    amount: string,
    currency: string,
    source: string,
    date = "2024-02-15",
  ) => {
    return (
      await a
        .req("post", "/income")
        .send({ amount, currency, source, date, categoryId: a.income })
        .expect(201)
    ).body;
  };
  await add("2000", "SYP", "salary");
  const gift = await add("500", "SYP", "gift");
  await add("200", "USD", "gift");
  await add("999", "EUR", "gift", "2024-03-01");
  await income(b, "123");
  let report = (await read(a)).body;
  expect(report.balances).toEqual([
    { currency: "SYP", balance: "2500" },
    { currency: "USD", balance: "200.00" },
  ]);
  expect((await read(a, month, "SYP")).body).toMatchObject({
    income: "2500",
    salary: "2000",
    additional: "500",
  });
  await a
    .req("post", "/expenses")
    .send({
      amount: "100",
      currency: "SYP",
      date: "2024-02-16",
      categoryId: a.expense,
    })
    .expect(201);
  await a
    .req("post", "/expenses")
    .send({
      amount: "20",
      currency: "USD",
      date: "2024-02-16",
      categoryId: a.expense,
    })
    .expect(201);
  await a
    .req("put", "/income/" + gift.id)
    .send({
      version: gift.version,
      data: {
        amount: "600",
        currency: "SYP",
        source: "gift",
        date: "2024-02-15",
        categoryId: a.income,
      },
    })
    .expect(200);
  report = (await read(a)).body;
  expect(report.balances).toEqual([
    { currency: "SYP", balance: "2500" },
    { currency: "USD", balance: "180.00" },
  ]);
  expect(report.balance).toBe("180.00");
});
it("isolates currencies, owners and transfers, and calculates period and cumulative amounts", async () => {
  const a = await actor(),
    b = await actor();
  await expense(b, "999");
  await income(a, "100", "salary", "2024-01-01");
  await expense(a, "10", "2024-01-31");
  await income(a, "80");
  await income(a, "20", "freelance");
  await expense(a, "10", "2024-02-10");
  await expense(a, "3", "2024-02-24");
  await expense(a, "7");
  await expense(a, "200", "2024-03-01");
  const fromAccountId = await acct(a, "USD", "500"),
    toAccountId = await acct(a);
  await a
    .req("post", "/transfers")
    .send({
      date: "2024-02-28",
      currency,
      fromAccountId,
      toAccountId,
      amount: "400",
    })
    .expect(201);
  await a
    .req("post", "/expenses")
    .send({
      date: "2024-02-28",
      currency: "EUR",
      amount: "200",
      categoryId: a.expense,
    })
    .expect(201);
  const { body } = await read(a);
  expect(body).toMatchObject({
    balance: "170.00",
    income: "100.00",
    salary: "80.00",
    additional: "20.00",
    expenses: "20.00",
    day: "7.00",
    week: "10.00",
    savings: "80.00",
    savingsRate: "80",
    change: "100",
    highest: { categoryId: a.expense, amount: "20.00" },
  });
  expect(body.insights.join(" ")).toContain("ضعف");
  expect((await read(a, month, "EUR")).body).toMatchObject({
    expenses: "200.00",
    savingsRate: null,
    change: null,
  });
});
it("rejects invalid periods, invalid totals, duplicate categories and cross-user budgets", async () => {
  const a = await actor(),
    b = await actor();
  for (const extra of [
    { month: "2024-13" },
    { month: "9999-11" },
    { timezone: "Fake/Zone" },
    { userId: b.user.id },
  ])
    await a
      .req("get", "/dashboard")
      .query({ ...query, ...extra })
      .expect(400);
  const input = { ...query, mode: "percentage", revision: null };
  for (const items of [
    [{ categoryId: a.expense, percent: 99 }],
    [
      { categoryId: a.expense, percent: 60 },
      { categoryId: a.expense, percent: 40 },
    ],
  ]) {
    await a
      .req("put", "/budgets")
      .send({ ...input, items })
      .expect(400);
  }
  await a.req("put", "/budgets").send(fixed(b, "10")).expect(404);
  await a
    .req("put", "/budgets")
    .send({ ...input, items: [{ categoryId: a.income, percent: 100 }] })
    .expect(404);
  expect((await read(a)).body.budget.items).toEqual([]);
});
it("uses total income, assigns residual cents exactly and recalculates after income changes", async () => {
  const a = await actor();
  const other = (
    await a
      .req("post", "/categories")
      .send({ type: "expense", nameArabic: "درس", icon: "◆", color: "#332211" })
  ).body.id;
  await income(a, "0.01");
  await income(a, "0.02", "gift");
  const items = [
    { categoryId: a.expense, percent: 50 },
    { categoryId: other, percent: 50 },
  ];
  await a
    .req("put", "/budgets")
    .send({ ...query, mode: "percentage", items, revision: null })
    .expect(204);
  const { budget } = (await read(a)).body;
  expect(budget.total).toBe("0.03");
  expect(budget.items.map((i: { amount: string }) => i.amount).sort()).toEqual([
    "0.01",
    "0.02",
  ]);
  await income(a, "10", "business");
  expect((await read(a)).body.budget.total).toBe("10.03");
  await income(a, "200", "gift", "2024-03-15");
  expect((await read(a, "2024-03")).body.budget).toMatchObject({
    total: "200.00",
    inherited: true,
  });
});
it("tracks warnings at threshold, full and over budget and protects stale updates", async () => {
  const a = await actor();
  await a.req("put", "/budgets").send(fixed(a, "100")).expect(204);
  await a.req("put", "/budgets").send(fixed(a, "50")).expect(409);
  await expense(a, "80");
  const budget = (await read(a)).body.budget;
  expect(budget.items[0]).toMatchObject({
    spent: "80.00",
    used: "80",
    remaining: "20.00",
    projected: "80.00",
    warnings: ["بلغ الإنفاق 80٪ أو أكثر"],
  });
  await expense(a, "20");
  expect((await read(a)).body.budget.items[0].warnings[0]).toContain("100");
  await expense(a, "1");
  expect((await read(a)).body.budget.items[0]).toMatchObject({
    remaining: "-1.00",
    warnings: ["تجاوزت الميزانية"],
  });
  await a
    .req("put", "/budgets")
    .send({ ...fixed(a, "200"), revision: budget.revision })
    .expect(204);
  expect((await read(a)).body.budget.remaining).toBe("99.00");
  expect((await read(a, "2024-03")).body.budget.items).toEqual([]);
});
it("carries only positive unused base amounts when enabled, once and in the same currency", async () => {
  const a = await actor();
  await a
    .req("put", "/budgets")
    .send(fixed(a, "100", true))
    .expect(204);
  await expense(a, "40");
  await a
    .req("put", "/budgets")
    .send({ ...fixed(a, "70"), month: "2024-03" })
    .expect(204);
  expect((await read(a, "2024-03")).body.budget.items[0]).toMatchObject({
    carry: "60.00",
    amount: "130.00",
  });
  expect((await read(a, "2024-04")).body.budget.items).toEqual([]);
  expect((await read(a, "2024-03", "EUR")).body.budget.items).toEqual([]);
  await expense(a, "70");
  expect((await read(a, "2024-03")).body.budget.total).toBe("70.00");
});
it("uses local days and forecasts spending from elapsed days only", async () => {
  expect(todayIn("Asia/Damascus", new Date("2024-01-31T22:00:00Z"))).toBe(
    "2024-02-01",
  );
  const window = monthWindow(month, "2024-02-10");
  expect(window).toMatchObject({
    days: 29,
    weekStart: "2024-02-10",
    comparisonEnd: "2024-01-10",
  });
  const a = await actor();
  await expense(a, "40", "2024-02-10");
  await expense(a, "999", "2024-02-11");
  await a.req("put", "/budgets").send(fixed(a, "100")).expect(204);
  await mongoose.connection.transaction(async (session) => {
    const totals = await summarize(a.user.id, currency, window, session);
    const { current, prior } = await loadPlans(
      a.user.id,
      currency,
      window.month,
      window.previous,
      session,
    );
    const row = progress(current, prior, totals, window, currency).items[0]!;
    expect(row.projected).toBe("116.00");
    expect(row.warnings[0]).toContain("يُقدّر");
  });
});
it("rolls back invalid onboarding, retries once and stores the salary as exactly one income", async () => {
  const a = await actor(),
    key = randomUUID();
  const data = {
    currency,
    income: { source: "salary", amount: "125.80" },
    account: { type: "bank", openingBalance: "5", name: "الأول" },
  };
  const send = (percent: number) =>
    a
      .req("post", "/onboarding")
      .set("Idempotency-Key", key)
      .send({ ...data, items: [{ categoryId: a.expense, percent }] });
  await send(90).expect(400);
  expect((await a.req("get", "/accounts")).body.items).toMatchObject([
    { currency: "SYP", isDefault: true, balance: "0" },
  ]);
  expect((await a.req("get", "/income")).body.totalItems).toBe(0);
  await Promise.all([send(100).expect(204), send(100).expect(204)]);
  await send(50).expect(409);
  expect((await a.req("get", "/income")).body.totalItems).toBe(1);
  expect((await User.findById(a.user.id))?.monthlySalary).toBe(12580n);
  expect((await a.req("get", "/accounts")).body.items).toContainEqual(
    expect.objectContaining({ currency, isDefault: true, balance: "130.80" }),
  );
  const { body } = await read(a, todayIn("UTC").slice(0, 7));
  expect(body.budget.total).toBe("125.80");
  expect(body.balance).toBe("125.80");
  expect(await Budget.countDocuments({ userId: a.user.id })).toBe(1);
});
it("allows skipping setup and removes only this user's explicitly requested demo rows", async () => {
  const a = await actor(),
    b = await actor();
  await a.req("post", "/onboarding").send({ currency }).expect(204);
  expect((await read(a)).body.empty).toBe(true);
  for (const who of [a, b])
    await who.req("post", "/demo").send({ currency }).expect(204);
  await a.req("post", "/demo").send({ currency }).expect(400);
  const row = (await a.req("get", "/transactions")).body.items[0];
  expect(row.isDemo).toBe(true);
  await a.req("post", "/transactions/" + row.id + "/duplicate").expect(201);
  await expense(a, "8");
  const key = randomUUID();
  await Ledger.updateOne(
    { userId: a.user.id, isDemo: true, type: "expense" },
    {
      $set: {
        receipt: {
          key,
          filename: "receipt.pdf",
          mime: "application/pdf",
          size: 100,
        },
      },
    },
  );
  await a.req("delete", "/demo").expect(204);
  expect(await ReceiptCleanup.exists({ _id: key })).toBeTruthy();
  expect((await a.req("get", "/transactions")).body.totalItems).toBe(1);
  expect((await b.req("get", "/transactions")).body.totalItems).toBe(4);
});

it("reconciles dashboard, account and budget totals after edits, deletes and transfers", async () => {
  const a = await actor(),
    bank = await acct(a, "USD", "100"),
    cash = await acct(a);
  const create = async (
    type: "income" | "expense",
    amount: string,
    source = "salary",
  ) => {
    return (
      await a
        .req("post", type === "income" ? "/income" : "/expenses")
        .send({
          currency,
          date: "2024-02-20",
          amount,
          accountId: bank,
          categoryId: a[type],
          ...(type === "income" ? { source } : {}),
        })
        .expect(201)
    ).body;
  };
  await create("income", "2000");
  const freelance = await create("income", "2000", "freelance");
  const purchase = await create("expense", "500");
  const transfer = (
    await a
      .req("post", "/transfers")
      .send({
        currency,
        date: "2024-02-20",
        amount: "250",
        fromAccountId: bank,
        toAccountId: cash,
      })
      .expect(201)
  ).body;
  await a
    .req("put", "/budgets")
    .send({
      ...query,
      mode: "percentage",
      revision: null,
      items: [{ categoryId: a.expense, percent: 100 }],
    })
    .expect(204);
  expect((await read(a)).body).toMatchObject({
    income: "4000.00",
    expenses: "500.00",
    balance: "3500.00",
    savingsRate: "87.5",
    budget: { remaining: "3500.00" },
  });
  expect((await a.req("get", "/accounts")).body.totals).toContainEqual({
    currency,
    balance: "3600.00",
  });
  await a
    .req("put", "/expenses/" + purchase.id)
    .send({
      version: purchase.version,
      data: {
        currency,
        date: "2024-02-20",
        amount: "600",
        accountId: bank,
        categoryId: a.expense,
      },
    })
    .expect(200);
  await a
    .req("delete", "/income/" + freelance.id)
    .send({ version: freelance.version })
    .expect(204);
  expect((await read(a)).body).toMatchObject({
    income: "2000.00",
    expenses: "600.00",
    balance: "1400.00",
    savingsRate: "70",
    budget: { total: "2000.00", remaining: "1400.00" },
  });
  await a
    .req("delete", "/transfers/" + transfer.id)
    .send({ version: transfer.version })
    .expect(204);
  expect((await a.req("get", "/accounts")).body.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: bank, balance: "1500.00" }),
      expect.objectContaining({ id: cash, balance: "0.00" }),
    ]),
  );
  await a
    .req("delete", "/accounts/" + bank)
    .send({ version: 0 })
    .expect(200);
  expect((await read(a)).body.balance).toBe("1400.00");
  const saved = (await a.req("get", "/expenses/" + purchase.id)).body;
  await a
    .req("put", "/expenses/" + purchase.id)
    .send({
      version: saved.version,
      data: {
        currency,
        date: "2024-02-20",
        amount: "601",
        accountId: bank,
        categoryId: a.expense,
        note: "تصحيح",
      },
    })
    .expect(200);
  expect((await read(a)).body).toMatchObject({
    balance: "1399.00",
    budget: { remaining: "1399.00" },
  });
  await a
    .req("post", "/expenses")
    .send({
      currency,
      date: "2024-02-20",
      amount: "1",
      accountId: bank,
      categoryId: a.expense,
    })
    .expect(404);
});
it("reports inclusive periods, exact totals, weekly categories and owner isolation", async () => {
  const a = await actor(),
    b = await actor();
  await income(a, "100", "salary", "2024-02-01");
  await expense(a, "10.01", "2024-02-01");
  await expense(a, "2.02", "2024-02-03");
  await expense(a, "3", "2024-01-30");
  await expense(a, "100", "2024-02-04");
  await expense(b, "999", "2024-02-01");
  await a
    .req("post", "/expenses")
    .send({
      date: "2024-02-01",
      amount: "100",
      currency: "EUR",
      categoryId: a.expense,
    })
    .expect(201);
  const { body } = await a
    .req("get", "/reports")
    .query({ from: "2024-02-01", to: "2024-02-03", currency })
    .expect(200);
  expect(body).toMatchObject({
    income: "100.00",
    expenses: "12.03",
    net: "87.97",
    savingsRate: "88",
    averageDailySpending: "4.01",
    previous: { from: "2024-01-29", to: "2024-01-31", expenses: "3.00" },
    highestExpense: { amount: "10.01", categoryId: a.expense },
    changes: { expenses: "301", net: "3032.3" },
  });
  expect(body.weeklySpending).toEqual([
    {
      from: "2024-02-01",
      to: "2024-02-02",
      amount: "10.01",
      categories: [{ categoryId: a.expense, amount: "10.01" }],
    },
    {
      from: "2024-02-03",
      to: "2024-02-03",
      amount: "2.02",
      categories: [{ categoryId: a.expense, amount: "2.02" }],
    },
  ]);
  expect(body.cumulativeSpending).toEqual([
    { date: "2024-02-01", amount: "10.01" },
    { date: "2024-02-02", amount: "10.01" },
    { date: "2024-02-03", amount: "12.03" },
  ]);
  expect(body.categorySpending[0]).toMatchObject({
    categoryId: a.expense,
    amount: "12.03",
  });
  const empty = (
    await a
      .req("get", "/reports")
      .query({ from: "2025-01-01", to: "2025-01-01", currency })
      .expect(200)
  ).body;
  expect(empty).toMatchObject({
    income: "0.00",
    expenses: "0.00",
    savingsRate: null,
    highestExpense: null,
    categorySpending: [],
  });
  await a
    .req("get", "/reports")
    .query({ from: "2024-02-30", to: "2024-03-01", currency })
    .expect(400);
  await a
    .req("get", "/reports")
    .query({ from: "2024-03-01", to: "2024-02-01", currency })
    .expect(400);
  await a
    .req("get", "/reports")
    .query({ from: "2000-01-01", to: "2024-01-01", currency })
    .expect(400);
});
it("reports full-month budgets including carry-forward and archived labels", async () => {
  const a = await actor();
  await a
    .req("put", "/budgets")
    .send({ ...fixed(a, "50", true), month: "2024-01" })
    .expect(204);
  await expense(a, "10", "2024-01-15");
  await expense(a, "15", "2024-02-15");
  await Category.updateOne({ _id: a.expense }, { $set: { isArchived: true } });
  const body = (
    await a
      .req("get", "/reports")
      .query({ from: "2024-02-01", to: "2024-02-29", currency })
      .expect(200)
  ).body;
  expect(body.budgetVsActual).toEqual([
    { month: "2024-02", budget: "40.00", actual: "15.00" },
  ]);
  expect(body.categorySpending[0]).toMatchObject({
    categoryId: a.expense,
    amount: "15.00",
  });
  expect(body.categorySpending[0].name).toBeTruthy();
  const partial = (
    await a
      .req("get", "/reports")
      .query({ from: "2024-02-02", to: "2024-02-29", currency })
      .expect(200)
  ).body;
  expect(partial.budgetVsActual).toEqual([]);
});
it("matches ledger and dashboard totals across month boundaries, categories, budgets and drilldowns", async () => {
  const a = await actor(),
    b = await actor();
  const second = await Category.findOne({
    userId: a.user._id,
    type: "expense",
    _id: { $ne: a.expense },
  }).orFail();
  const otherCategory = String(second._id);
  const bank = await acct(a, "USD", "1000"),
    cash = await acct(a, "USD", "0");
  await a
    .req("put", "/budgets")
    .send({ ...fixed(a, "50", true), month: "2024-01" })
    .expect(204);
  await a
    .req("put", "/budgets")
    .send({ ...fixed(a, "70"), month: "2024-02" })
    .expect(204);
  await income(a, "100", "salary", "2024-01-01");
  await income(a, "50", "freelance", "2024-02-29");
  await expense(a, "10", "2024-01-31");
  await expense(a, "20", "2024-02-01");
  await expense(a, "5.02", "2024-02-29");
  await a
    .req("post", "/expenses")
    .send({
      date: "2024-02-10",
      amount: "3",
      currency,
      categoryId: otherCategory,
    })
    .expect(201);
  await expense(a, "500", "2024-03-01");
  await expense(b, "777", "2024-02-01");
  await a
    .req("post", "/expenses")
    .send({
      date: "2024-02-01",
      amount: "888",
      currency: "EUR",
      categoryId: a.expense,
    })
    .expect(201);
  await a
    .req("post", "/transfers")
    .send({
      date: "2024-02-01",
      amount: "900",
      currency,
      fromAccountId: bank,
      toAccountId: cash,
    })
    .expect(201);
  const from = "2024-01-01",
    to = "2024-02-29";
  const report = (
    await a.req("get", "/reports").query({ from, to, currency }).expect(200)
  ).body;
  expect(report).toMatchObject({
    income: "150.00",
    expenses: "38.02",
    net: "111.98",
    highestExpense: { date: "2024-02-01", amount: "20.00" },
  });
  expect(report.monthly).toEqual([
    { month: "2024-01", income: "100.00", expenses: "10.00" },
    { month: "2024-02", income: "50.00", expenses: "28.02" },
  ]);
  expect(report.categorySpending).toEqual([
    expect.objectContaining({ categoryId: a.expense, amount: "35.02" }),
    expect.objectContaining({ categoryId: otherCategory, amount: "3.00" }),
  ]);
  expect(report.dailySpending).toHaveLength(60);
  expect(
    report.dailySpending.filter((x: { amount: string }) => x.amount !== "0.00"),
  ).toEqual([
    { date: "2024-01-31", amount: "10.00" },
    { date: "2024-02-01", amount: "20.00" },
    { date: "2024-02-10", amount: "3.00" },
    { date: "2024-02-29", amount: "5.02" },
  ]);
  expect(report.cumulativeSpending.at(-1)).toEqual({
    date: "2024-02-29",
    amount: "38.02",
  });
  expect(report.budgetVsActual).toEqual([
    { month: "2024-01", budget: "50.00", actual: "10.00" },
    { month: "2024-02", budget: "110.00", actual: "28.02" },
  ]);
  for (const [month, expectedIncome, expectedExpenses, budget] of [
    ["2024-01", "100.00", "10.00", "50.00"],
    ["2024-02", "50.00", "28.02", "110.00"],
  ]) {
    const dashboard = (await read(a, month)).body;
    expect(dashboard).toMatchObject({
      income: expectedIncome,
      expenses: expectedExpenses,
      budget: { total: budget },
    });
  }
  const filtered = (
    await a
      .req("get", "/transactions")
      .query({ from, to, currency, type: "expense", categoryId: a.expense })
      .expect(200)
  ).body;
  expect(filtered.totalItems).toBe(3);
  expect(filtered.items.map((x: { date: string }) => x.date).sort()).toEqual([
    "2024-01-31",
    "2024-02-01",
    "2024-02-29",
  ]);
});

it("preserves the original currency of a legacy salary when onboarding changes preference", async () => {
  const a = await actor();
  await User.updateOne(
    { _id: a.user._id },
    { $set: { monthlySalary: 500n }, $unset: { monthlySalaryCurrency: 1 } },
  );
  await a.req("post", "/onboarding").send({ currency: "USD" }).expect(204);
  const user = await User.findById(a.user._id);
  expect(user?.preferredCurrency).toBe("USD");
  expect(user?.monthlySalary).toBe(500n);
  expect(user?.monthlySalaryCurrency).toBe("SYP");
});
