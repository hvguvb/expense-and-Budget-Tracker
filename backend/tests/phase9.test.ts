import { beforeAll, afterAll, it, expect } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { randomUUID } from "node:crypto";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { actor, acct } from "./financeFixture.js";
let db: MongoMemoryReplSet;
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await connectDatabase(db.getUri("phase9_test"));
}, 900000);
afterAll(async () => {
  await disconnectDatabase();
  await db?.stop();
});
it("previews CSV, imports valid rows once, reports duplicates and isolates owners", async () => {
  const a = await actor(),
    b = await actor(),
    bank = await acct(a),
    foreign = await acct(b);
  const csv = `type,amount,currency,date,categoryId,accountId,note\nexpense,12.34,USD,2026-03-01,${a.expense},${bank},"coffee, tea"\nexpense,12.34,USD,2026-03-01,${a.expense},${bank},"coffee, tea"\nexpense,0,USD,2026-03-01,${a.expense},${bank},bad\nexpense,4,USD,2026-03-01,${b.expense},${foreign},foreign`;
  const mapping = {
    type: 0,
    amount: 1,
    currency: 2,
    date: 3,
    categoryId: 4,
    accountId: 5,
    note: 6,
  };
  const body = { csv, mapping },
    key = randomUUID();
  const pre = await a.req("post", "/imports/preview").send(body).expect(200);
  expect(pre.body.summary).toEqual({ valid: 1, duplicate: 1, error: 2 });
  const first = await a
    .req("post", "/imports")
    .set("Idempotency-Key", key)
    .send(body)
    .expect(200);
  expect(first.body).toMatchObject({ imported: 1, skipped: 1, errors: 2 });
  const retry = await a
    .req("post", "/imports")
    .set("Idempotency-Key", key)
    .send(body)
    .expect(200);
  expect(retry.body).toEqual(first.body);
  await a
    .req("post", "/imports")
    .set("Idempotency-Key", key)
    .send({ ...body, csv: csv + "\n" })
    .expect(409);
  expect(
    (await a.req("get", "/transactions").expect(200)).body.totalItems,
  ).toBe(1);
  expect(
    (await b.req("get", "/transactions").expect(200)).body.totalItems,
  ).toBe(0);
  await a
    .req("post", "/imports/preview")
    .send({ csv: 'a,b\n"bad', mapping })
    .expect(400);
});
it("exports all filtered transactions and a scoped personal export and PDF", async () => {
  const a = await actor(),
    b = await actor(),
    bank = await acct(a);
  for (let i = 0; i < 22; i++)
    await a
      .req("post", "/expenses")
      .send({
        amount: "1.01",
        currency: "USD",
        date: "2026-03-01",
        categoryId: a.expense,
        accountId: bank,
        note: i === 0 ? "=formula" : "ordinary",
      })
      .expect(201);
  const csv = await a
    .req("get", "/exports/transactions?currency=USD&limit=1")
    .expect(200);
  expect(csv.text.startsWith("\ufeff")).toBe(true);
  expect(csv.text.split("\r\n")).toHaveLength(23);
  expect(csv.text).toContain("'=formula");
  const personal = await b.req("get", "/exports/personal").expect(200);
  expect(personal.text).not.toContain("ordinary");
  const pdf = await a
    .req("get", "/exports/monthly?month=2026-03&currency=USD")
    .expect(200);
  expect(pdf.headers["content-type"]).toContain("application/pdf");
  expect(pdf.body.subarray(0, 5).toString()).toBe("%PDF-");
});
