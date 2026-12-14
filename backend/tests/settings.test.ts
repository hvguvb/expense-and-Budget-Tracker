import { afterAll, beforeAll, it, expect } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { Debt } from "../src/models/goals.js";
import { actor, acct } from "./financeFixture.js";
import { todayIn } from "../src/services/planning/period.js";
let db: MongoMemoryReplSet;
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await connectDatabase(db.getUri("tracker_settings_test"));
}, 900000);
afterAll(async () => {
  await disconnectDatabase();
  await db?.stop();
});
it("validates and persists settings with owner-scoped default accounts", async () => {
  const a = await actor(),
    b = await actor(),
    account = await acct(a),
    other = await acct(b);
  await a
    .req("patch", "/settings")
    .send({ defaultAccountId: other })
    .expect(400);
  const result = await a
    .req("patch", "/settings")
    .send({
      name: "Updated",
      firstDayOfWeek: 1,
      theme: "dark",
      timezone: "Asia/Damascus",
      preferredCurrency: "USD",
      defaultAccountId: account,
      notifications: { debt: false },
    })
    .expect(200);
  expect(result.body).toMatchObject({
    name: "Updated",
    firstDayOfWeek: 1,
    theme: "dark",
    defaultAccountId: account,
    notifications: { debt: false, budget: true },
  });
  await a
    .req("patch", "/settings")
    .send({ email: "unsafe@example.test" })
    .expect(400);
  await a
    .req("patch", "/settings")
    .send({ timezone: "invalid zone" })
    .expect(400);
  expect((await b.req("get", "/settings")).body.name).not.toBe("Updated");
});
it("deduplicates due reminders, preserves read status and isolates owners", async () => {
  const a = await actor(),
    b = await actor(),
    today = todayIn("UTC");
  await Debt.create({
    userId: a.user._id,
    type: "I_owe",
    personOrCompany: "Test",
    originalAmount: 100n,
    paidAmount: 0n,
    currency: "USD",
    dueDate: today,
  });
  const first = (await a.req("post", "/notifications/sync").expect(200)).body;
  expect(first.notifications).toHaveLength(1);
  expect(first.unreadCount).toBe(1);
  await b
    .req("patch", `/notifications/${first.notifications[0].id}`)
    .send({ read: true })
    .expect(404);
  await a
    .req("patch", `/notifications/${first.notifications[0].id}`)
    .send({ read: true })
    .expect(200);
  const again = (await a.req("post", "/notifications/sync").expect(200)).body;
  expect(again.notifications).toHaveLength(1);
  expect(again.unreadCount).toBe(0);
  expect(
    (await b.req("get", "/notifications").expect(200)).body.notifications,
  ).toHaveLength(0);
});
it("generates distinct budget threshold alerts without resetting their read state", async () => {
  const a = await actor(),
    today = todayIn("UTC"),
    month = today.slice(0, 7);
  await a
    .req("put", "/budgets")
    .send({
      currency: "SYP",
      month,
      mode: "fixed",
      revision: null,
      carryForward: false,
      items: [{ categoryId: a.expense, amount: "100" }],
    })
    .expect(204);
  await a
    .req("post", "/expenses")
    .send({ date: today, amount: "80", currency: "SYP", categoryId: a.expense })
    .expect(201);
  const initial = (await a.req("post", "/notifications/sync").expect(200)).body;
  expect(
    initial.notifications.filter((n: { type: string }) => n.type === "budget"),
  ).toHaveLength(1);
  await a
    .req("patch", `/notifications/${initial.notifications[0].id}`)
    .send({ read: true })
    .expect(200);
  await a
    .req("post", "/expenses")
    .send({ date: today, amount: "21", currency: "SYP", categoryId: a.expense })
    .expect(201);
  const exceeded = (await a.req("post", "/notifications/sync").expect(200))
    .body;
  expect(
    exceeded.notifications.filter((n: { type: string }) => n.type === "budget"),
  ).toHaveLength(2);
  expect(exceeded.unreadCount).toBe(1);
  for (const n of exceeded.notifications) {
    expect(n.message).toContain("SYP");
    expect(n.message).toContain(month);
  }
});
