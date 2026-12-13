import { afterAll, beforeAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { actor, acct } from "./financeFixture.js";
let db: MongoMemoryReplSet;
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await connectDatabase(db.getUri("goals_test"));
}, 900000);
afterAll(async () => {
  await disconnectDatabase();
  await db?.stop();
});
it("records savings as protected transfers, reverses withdrawals, and preserves financial totals", async () => {
  const a = await actor(),
    b = await actor(),
    cash = await acct(a, "USD", "100"),
    savings = (
      await a
        .req("post", "/accounts")
        .send({
          name: "مدخرات",
          type: "savings",
          currency: "USD",
          openingBalance: "0",
          color: "#123456",
        })
        .expect(201)
    ).body.id;
  const goalData = {
    name: "سفر",
    currency: "USD",
    targetAmount: "50",
    targetDate: null,
    color: "#123456",
    icon: "✈",
    accountId: savings,
  };
  const key = randomUUID();
  const g = (
    await a
      .req("post", "/goals")
      .set("Idempotency-Key", key)
      .send(goalData)
      .expect(201)
  ).body;
  await a
    .req("delete", "/accounts/" + savings)
    .send({ version: 0 })
    .expect(400);
  await a
    .req("put", "/accounts/" + savings)
    .send({
      name: "مدخرات",
      type: "savings",
      openingBalance: "0",
      color: "#123456",
      isArchived: true,
      version: 0,
    })
    .expect(400);
  expect(
    (
      await a
        .req("post", "/goals")
        .set("Idempotency-Key", key)
        .send(goalData)
        .expect(201)
    ).body.id,
  ).toBe(g.id);
  await a
    .req("post", "/goals")
    .set("Idempotency-Key", key)
    .send({ ...goalData, name: "آخر" })
    .expect(409);
  await b.req("get", "/goals/" + g.id + "/contributions").expect(404);
  await a
    .req("post", "/goals")
    .send({ ...goalData, accountId: cash })
    .expect(404);
  const deposit = {
    amount: "30",
    date: "2024-02-01",
    accountId: cash,
    direction: "deposit",
    note: "ادخار",
  };
  const depositKey = randomUUID();
  await a
    .req("post", "/goals/" + g.id + "/contributions")
    .send({ ...deposit, date: "9998-01-01" })
    .expect(400);
  expect(
    (
      await a
        .req("post", "/goals/" + g.id + "/contributions")
        .set("Idempotency-Key", depositKey)
        .send(deposit)
        .expect(200)
    ).body,
  ).toMatchObject({
    currentAmount: "30.00",
    remaining: "20.00",
    progress: "60",
  });
  await a
    .req("post", "/goals/" + g.id + "/contributions")
    .set("Idempotency-Key", depositKey)
    .send(deposit)
    .expect(200);
  const c = (
    await a.req("get", "/goals/" + g.id + "/contributions").expect(200)
  ).body.items;
  expect(c).toHaveLength(1);
  await a
    .req("delete", "/transfers/" + c[0].transactionId)
    .send({ version: 0 })
    .expect(400);
  await a
    .req("post", "/transactions/bulk")
    .send({ action: "delete", items: [{ id: c[0].transactionId, version: 0 }] })
    .expect(400);
  await a
    .req("post", "/goals/" + g.id + "/contributions")
    .send({ ...deposit, amount: "31", direction: "withdraw" })
    .expect(400);
  expect(
    (
      await a
        .req("post", "/goals/" + g.id + "/contributions")
        .send({ ...deposit, amount: "10", direction: "withdraw" })
        .expect(200)
    ).body.currentAmount,
  ).toBe("20.00");
  expect(
    (await a.req("get", "/goals/" + g.id + "/contributions").expect(200)).body
      .items,
  ).toHaveLength(2);
  const accounts = (await a.req("get", "/accounts").expect(200)).body;
  expect(accounts.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: cash, balance: "80.00" }),
      expect.objectContaining({ id: savings, balance: "20.00" }),
    ]),
  );
  expect(accounts.totals).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ currency: "USD", balance: "100.00" }),
    ]),
  );
  const dashboard = (
    await a
      .req("get", "/dashboard")
      .query({ month: "2024-02", currency: "USD" })
      .expect(200)
  ).body;
  expect(dashboard).toMatchObject({ income: "0.00", expenses: "0.00" });
  const report = (
    await a
      .req("get", "/reports")
      .query({ from: "2024-02-01", to: "2024-02-29", currency: "USD" })
      .expect(200)
  ).body;
  expect(report).toMatchObject({ income: "0.00", expenses: "0.00" });
  const foreign = await acct(b);
  await a
    .req("post", "/goals/" + g.id + "/contributions")
    .send({ ...deposit, accountId: foreign })
    .expect(404);
});
it("tracks debt instalments, confirmed overpayments and owner isolation without ledger entries", async () => {
  const a = await actor(),
    b = await actor();
  const data = {
    type: "I_owe",
    personOrCompany: "شركة",
    originalAmount: "100",
    currency: "USD",
    dueDate: "2024-02-01",
    note: "اختبار",
  };
  const d = (await a.req("post", "/debts").send(data).expect(201)).body;
  expect(d).toMatchObject({ status: "overdue", remainingAmount: "100.00" });
  await b.req("get", "/debts/" + d.id + "/payments").expect(404);
  const installment = {
      amount: "30",
      date: "2024-01-01",
      note: "",
      confirmOverpayment: false,
    },
    key = randomUUID();
  expect(
    (
      await a
        .req("post", "/debts/" + d.id + "/payments")
        .set("Idempotency-Key", key)
        .send(installment)
        .expect(200)
    ).body.remainingAmount,
  ).toBe("70.00");
  await a
    .req("post", "/debts/" + d.id + "/payments")
    .set("Idempotency-Key", key)
    .send(installment)
    .expect(200);
  await a
    .req("post", "/debts/" + d.id + "/payments")
    .send({ ...installment, amount: "80" })
    .expect(409);
  await a
    .req("post", "/debts/" + d.id + "/payments")
    .send({
      ...installment,
      amount: "80",
      confirmOverpayment: true,
      version: 0,
    })
    .expect(409);
  await a
    .req("put", "/debts/" + d.id)
    .send({
      version: 1,
      data: { ...data, currency: undefined, type: "owed_to_me" },
    })
    .expect(400);
  await a
    .req("put", "/debts/" + d.id)
    .send({
      version: 1,
      data: { ...data, currency: undefined, originalAmount: "20" },
    })
    .expect(400);
  await a
    .req("post", "/debts/" + d.id + "/payments")
    .send({ ...installment, date: "9998-01-01" })
    .expect(400);
  const paid = (
    await a
      .req("post", "/debts/" + d.id + "/payments")
      .send({
        ...installment,
        amount: "80",
        confirmOverpayment: true,
        version: 1,
      })
      .expect(200)
  ).body;
  expect(paid).toMatchObject({
    paidAmount: "110.00",
    remainingAmount: "0.00",
    status: "completed",
  });
  expect(
    (await a.req("get", "/debts/" + d.id + "/payments").expect(200)).body.items,
  ).toHaveLength(2);
  expect(
    (await a.req("get", "/transactions").expect(200)).body.totalItems,
  ).toBe(0);
  await a
    .req("put", "/debts/" + d.id)
    .send({ version: 0, data: { ...data, currency: undefined } })
    .expect(409);
});
