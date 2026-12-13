import { afterAll, beforeAll, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { Ledger } from "../src/models/finance.js";
import { actor, acct } from "./financeFixture.js";
import {
  nextOccurrence,
  processRules,
  changeRule,
} from "../src/services/planning/recurring.js";
import { todayIn } from "../src/services/planning/period.js";
let db: MongoMemoryReplSet;
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await connectDatabase(db.getUri("recurring_test"));
}, 900000);
afterAll(async () => {
  await disconnectDatabase();
  await db?.stop();
});
it("anchors monthly and leap-year dates and supports daily and weekly schedules", () => {
  expect(nextOccurrence("2024-01-31", "monthly", "2024-02-01")).toBe(
    "2024-02-29",
  );
  expect(nextOccurrence("2024-01-31", "monthly", "2024-03-01")).toBe(
    "2024-03-31",
  );
  expect(nextOccurrence("2024-02-29", "yearly", "2025-01-01")).toBe(
    "2025-02-28",
  );
  expect(nextOccurrence("2024-02-29", "yearly", "2028-01-01")).toBe(
    "2028-02-29",
  );
  expect(nextOccurrence("2024-01-01", "weekly", "2024-01-02")).toBe(
    "2024-01-08",
  );
  expect(nextOccurrence("2024-01-01", "daily", "2024-01-02")).toBe(
    "2024-01-02",
  );
});
it("posts each due occurrence once under concurrent workers and preserves the deletion marker", async () => {
  const a = await actor(),
    b = await actor(),
    accountId = await acct(a);
  const data = {
    type: "income",
    source: "salary",
    amount: "12.34",
    currency: "USD",
    categoryId: a.income,
    accountId,
    note: "salary",
    frequency: "monthly",
    startDate: "2024-01-31",
    endDate: "2024-03-31",
    timezone: "UTC",
  };
  const rule = (await a.req("post", "/recurring").send(data).expect(201)).body;
  await b
    .req("post", "/recurring/" + rule.id + "/pause")
    .send({ version: rule.version })
    .expect(404);
  await Promise.all([
    processRules(String(a.user._id), new Date("2024-03-31T12:00:00Z")),
    processRules(String(a.user._id), new Date("2024-03-31T12:00:00Z")),
  ]);
  const rows = await Ledger.find({ userId: a.user._id, isRecurring: true })
    .sort({ date: 1 })
    .lean();
  expect(rows.map((r) => r.date)).toEqual([
    "2024-01-31",
    "2024-02-29",
    "2024-03-31",
  ]);
  expect(
    rows.every(
      (r) => r.recurrenceRule === rule.id && String(r.accountId) === accountId,
    ),
  ).toBe(true);
  const updated = (await a.req("get", "/recurring").expect(200)).body.items[0];
  expect(updated).toMatchObject({ status: "completed", nextRunDate: null });
  await a
    .req("delete", "/transactions/" + rows[0]!._id)
    .send({ version: 0 })
    .expect(204);
  await processRules(String(a.user._id), new Date("2024-04-01T12:00:00Z"));
  expect(
    await Ledger.countDocuments({ userId: a.user._id, isRecurring: true }),
  ).toBe(2);
});
it("pause and resume skip paused dates; editing cannot resurrect skipped dates", async () => {
  const a = await actor();
  const data = {
    type: "expense",
    amount: "10",
    currency: "USD",
    categoryId: a.expense,
    accountId: null,
    note: "",
    frequency: "daily",
    startDate: "2024-01-01",
    endDate: null,
    timezone: "UTC",
  };
  const rule = (await a.req("post", "/recurring").send(data).expect(201)).body;
  const paused = (
    await a
      .req("post", "/recurring/" + rule.id + "/pause")
      .send({ version: rule.version })
      .expect(200)
  ).body;
  await processRules(String(a.user._id), new Date("2024-01-05T12:00:00Z"));
  expect(await Ledger.countDocuments({ userId: a.user._id })).toBe(0);
  const resumed = await changeRule(
    String(a.user._id),
    rule.id,
    "resume",
    paused.version,
    new Date("2024-01-06T12:00:00Z"),
  );
  expect(resumed.nextRunDate).toBe("2024-01-06");
  await processRules(String(a.user._id), new Date("2024-01-06T12:00:00Z"));
  const latest = (await a.req("get", "/recurring").expect(200)).body.items[0];
  await a
    .req("put", "/recurring/" + rule.id)
    .send({ version: latest.version - 1, data })
    .expect(409);
  const edited = (
    await a
      .req("put", "/recurring/" + rule.id)
      .send({ version: latest.version, data })
      .expect(200)
  ).body;
  expect(edited.nextRunDate >= todayIn("UTC")).toBe(true);
});
it("blocks invalid references without preventing other rules, scopes process and upcoming to the owner", async () => {
  const a = await actor(),
    b = await actor(),
    accountId = await acct(a);
  const data = {
    type: "expense",
    amount: "1",
    currency: "USD",
    categoryId: a.expense,
    accountId,
    note: "",
    frequency: "daily",
    startDate: todayIn("UTC"),
    endDate: todayIn("UTC"),
    timezone: "UTC",
  };
  const bad = (await a.req("post", "/recurring").send(data).expect(201)).body;
  const good = (
    await a
      .req("post", "/recurring")
      .send({ ...data, accountId: null })
      .expect(201)
  ).body;
  await a
    .req("delete", "/accounts/" + accountId)
    .send({ version: 0 })
    .expect(200);
  expect(
    (await b.req("get", "/recurring/upcoming").expect(200)).body.items,
  ).toEqual([]);
  expect(
    (await b.req("post", "/recurring/process").send({}).expect(200)).body
      .posted,
  ).toBe(0);
  const outcome = (
    await a.req("post", "/recurring/process").send({}).expect(200)
  ).body;
  expect(outcome).toEqual({ posted: 1, blocked: 1 });
  const rules = (await a.req("get", "/recurring").expect(200)).body.items;
  expect(
    rules.find((x: { id: string }) => x.id === bad.id).blocked,
  ).toBeTruthy();
  expect(rules.find((x: { id: string }) => x.id === good.id).status).toBe(
    "completed",
  );
});
it("honors local due dates, upcoming boundaries, edits and cancellation", async () => {
  const a = await actor();
  const data = {
    type: "expense",
    amount: "2.50",
    currency: "USD",
    categoryId: a.expense,
    accountId: null,
    note: "future",
    frequency: "weekly",
    startDate: "2024-01-02",
    endDate: "2024-02-20",
    timezone: "Asia/Tokyo",
  };
  const rule = (await a.req("post", "/recurring").send(data).expect(201)).body;
  expect(
    await processRules(String(a.user._id), new Date("2024-01-01T14:59:00Z")),
  ).toEqual({ posted: 0, blocked: 0 });
  expect(
    await processRules(String(a.user._id), new Date("2024-01-01T15:00:00Z")),
  ).toEqual({ posted: 1, blocked: 0 });
  const latest = (await a.req("get", "/recurring").expect(200)).body.items[0];
  expect(latest.nextRunDate).toBe("2024-01-09");
  const cancelled = (
    await a
      .req("post", "/recurring/" + rule.id + "/cancel")
      .send({ version: latest.version })
      .expect(200)
  ).body;
  expect(cancelled.status).toBe("cancelled");
  await a
    .req("post", "/recurring/" + rule.id + "/resume")
    .send({ version: cancelled.version })
    .expect(400);
  await processRules(String(a.user._id), new Date("2024-02-20T12:00:00Z"));
  expect(
    await Ledger.countDocuments({ userId: a.user._id, isRecurring: true }),
  ).toBe(1);
  const other = await actor();
  await other
    .req("post", "/recurring")
    .send({ ...data, categoryId: other.expense, type: "income" })
    .expect(400);
});
it("replays a creation key safely and rejects a changed payload", async () => {
  const a = await actor(),
    key = randomUUID();
  const data = {
    type: "expense",
    amount: "5",
    currency: "USD",
    categoryId: a.expense,
    accountId: null,
    note: "",
    frequency: "monthly",
    startDate: todayIn("UTC"),
    endDate: null,
    timezone: "UTC",
  };
  const first = (
    await a
      .req("post", "/recurring")
      .set("Idempotency-Key", key)
      .send(data)
      .expect(201)
  ).body;
  const replay = (
    await a
      .req("post", "/recurring")
      .set("Idempotency-Key", key)
      .send(data)
      .expect(201)
  ).body;
  expect(replay.id).toBe(first.id);
  await a
    .req("post", "/recurring")
    .set("Idempotency-Key", key)
    .send({ ...data, amount: "6" })
    .expect(409);
  expect(
    (await a.req("get", "/recurring").expect(200)).body.items,
  ).toHaveLength(1);
});
it("runs due rules automatically when the API process starts", async () => {
  const a = await actor();
  const today = todayIn("UTC");
  await a
    .req("post", "/recurring")
    .send({
      type: "expense",
      amount: "7",
      currency: "USD",
      categoryId: a.expense,
      accountId: null,
      note: "scheduler startup",
      frequency: "daily",
      startDate: today,
      endDate: today,
      timezone: "UTC",
    })
    .expect(201);
  const probe = createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const address = probe.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  const port = address.port;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  const child = spawn(
    process.execPath,
    [
      "--import",
      "tsx",
      fileURLToPath(new URL("../src/index.ts", import.meta.url)),
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: String(port),
        CLIENT_URL: "http://localhost:5173",
        AUTH_SECRET: "a".repeat(64),
        MONGODB_URI: db.getUri("recurring_test"),
      },
      stdio: "ignore",
    },
  );
  try {
    await expect
      .poll(
        async () =>
          Ledger.countDocuments({
            userId: a.user._id,
            note: "scheduler startup",
          }),
        { timeout: 20000 },
      )
      .toBe(1);
  } finally {
    child.kill();
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) resolve();
      else child.once("exit", () => resolve());
    });
  }
}, 30000);
