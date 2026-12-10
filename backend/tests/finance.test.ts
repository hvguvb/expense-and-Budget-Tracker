import { beforeAll, afterAll, it, expect } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { authConfig } from "../src/config/auth.js";
import { nonce, sign } from "../src/utils/authCrypto.js";
import { Session } from "../src/models/session.js";
import { User } from "../src/models/user.js";
import { Ledger } from "../src/models/finance.js";
const cfg = authConfig({
  NODE_ENV: "test",
  AUTH_SECRET: nonce(),
  CLIENT_URL: "http://localhost:5173",
});
const app = createApp(cfg);
let db: MongoMemoryReplSet;
async function actor() {
  const user = await User.create({
    name: "اختبار",
    email: randomUUID() + "@example.test",
    passwordHash: "fixture",
  });
  const session = await Session.create({
    userId: user._id,
    refreshTokenHash: nonce(),
    userAgent: "test",
    ipAddress: "127.0.0.1",
    expiresAt: new Date(Date.now() + 60000 * 60),
  });
  const token = await sign(
    cfg,
    "access",
    user.id,
    session.id,
    Date.now() + 60000 * 15,
  );
  const csrf = await request(app).get("/api/v1/auth/csrf");
  const cookie =
    (csrf.headers["set-cookie"] as unknown as string[])[0]!.split(";")[0] +
    "; tracker-access=" +
    token;
  function req(method: "get" | "post" | "put" | "delete", path: string) {
    const client = request(app);
    return client[method]("/api/v1" + path)
      .set("Cookie", cookie)
      .set("Origin", cfg.CLIENT_URL)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .set("Idempotency-Key", randomUUID());
  }
  await req("post", "/finance/init").expect(204);
  const cats = (await req("get", "/categories").expect(200)).body as {
    _id: string;
    type: string;
  }[];
  return {
    req,
    user,
    expense: cats.find((c) => c.type === "expense")!._id,
    income: cats.find((c) => c.type === "income")!._id,
  };
}
type Actor = Awaited<ReturnType<typeof actor>>;
async function acct(a: Actor, currency = "USD", openingBalance = "0") {
  return (
    await a
      .req("post", "/accounts")
      .send({
        name: "حساب",
        type: "bank",
        currency,
        openingBalance,
        color: "#314ef2",
      })
      .expect(201)
  ).body.id as string;
}
const base = {
  date: "2026-02-28",
  amount: "9.99",
  currency: "USD",
  note: "شراء",
};
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await connectDatabase(db.getUri("tracker_finance_test"));
}, 900000);
afterAll(async () => {
  await disconnectDatabase();
  await db?.stop();
});
it.each(["expense", "income"] as const)(
  "creates, retrieves, edits and deletes %s with version checks",
  async (type) => {
    const a = await actor(),
      path = type === "income" ? "/income" : "/expenses";
    const data = {
      ...base,
      categoryId: a[type],
      ...(type === "income" ? { source: "freelance" } : {}),
    };
    const row = (await a.req("post", path).send(data).expect(201)).body;
    expect(
      (await a.req("get", path + "/" + row.id).expect(200)).body.amount,
    ).toBe("9.99");
    const edit = { version: row.version, data: { ...data, amount: "20.005" } };
    const changed = (
      await a
        .req("put", path + "/" + row.id)
        .send(edit)
        .expect(200)
    ).body;
    expect(changed.amount).toBe("20.01");
    await a
      .req("put", path + "/" + row.id)
      .send(edit)
      .expect(409);
    await a
      .req("delete", path + "/" + row.id)
      .send({ version: changed.version })
      .expect(204);
    await a.req("get", path + "/" + row.id).expect(404);
  },
);
it("derives balances without combining currencies or counting a transfer as income or expense", async () => {
  const a = await actor(),
    bank = await acct(a, "USD", "100"),
    cash = await acct(a),
    eur = await acct(a, "EUR", "12");
  await a
    .req("post", "/income")
    .send({
      ...base,
      amount: "20",
      categoryId: a.income,
      source: "salary",
      accountId: bank,
    })
    .expect(201);
  await a
    .req("post", "/expenses")
    .send({ ...base, amount: "5", categoryId: a.expense })
    .expect(201);
  const tx = { ...base, amount: "40", fromAccountId: bank, toAccountId: cash };
  await a.req("post", "/transfers").send(tx).expect(201);
  await a
    .req("post", "/transfers")
    .send({ ...tx, toAccountId: bank })
    .expect(400);
  await a
    .req("post", "/transfers")
    .send({ ...tx, toAccountId: eur })
    .expect(400);
  const b = (await a.req("get", "/accounts").expect(200)).body;
  expect(b.totals).toEqual(
    expect.arrayContaining([
      { currency: "USD", balance: "115.00" },
      { currency: "EUR", balance: "12.00" },
    ]),
  );
  expect(b.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: bank, balance: "80.00" }),
      expect.objectContaining({ id: cash, balance: "40.00" }),
    ]),
  );
  for (const p of ["/income", "/expenses"])
    expect((await a.req("get", p).expect(200)).body.totalItems).toBe(1);
});
it("enforces ownership for entries, accounts, categories and bulk mutations", async () => {
  const a = await actor(),
    b = await actor(),
    accountId = await acct(a);
  const row = (
    await a
      .req("post", "/expenses")
      .send({ ...base, categoryId: a.expense, accountId })
      .expect(201)
  ).body;
  await b.req("get", "/transactions/" + row.id).expect(404);
  await b
    .req("post", "/expenses")
    .send({ ...base, categoryId: b.expense, accountId })
    .expect(404);
  await b
    .req("post", "/expenses")
    .send({ ...base, categoryId: a.expense })
    .expect(404);
  await b
    .req("post", "/transactions/bulk")
    .send({ action: "delete", items: [{ id: row.id, version: 0 }] })
    .expect(404);
  expect(
    (await b.req("get", "/transactions").expect(200)).body.totalItems,
  ).toBe(0);
  await a.req("get", "/transactions/" + row.id).expect(200);
});
it("archives used categories and rejects impossible dates, bad ids, forged fields and negative amounts", async () => {
  const a = await actor();
  const id = (
    await a
      .req("post", "/categories")
      .send({
        type: "expense",
        nameArabic: "مكتبة",
        icon: "◆",
        color: "#335566",
      })
      .expect(201)
  ).body.id;
  const data = { ...base, categoryId: id };
  await a.req("post", "/expenses").send(data).expect(201);
  expect(
    (
      await a
        .req("delete", "/categories/" + id)
        .send({ version: 0 })
        .expect(200)
    ).body.archived,
  ).toBe(true);
  await a.req("post", "/expenses").send(data).expect(400);
  for (const change of [
    { amount: "-1" },
    { date: "2026-02-30" },
    { userId: a.user.id },
    { categoryId: "bad" },
  ])
    await a
      .req("post", "/expenses")
      .send({ ...base, categoryId: a.expense, ...change })
      .expect(400);
});
it("paginates, searches literal text and filters by date, account, type and amount", async () => {
  const a = await actor(),
    accountId = await acct(a);
  for (let i = 0; i < 21; i++)
    await a
      .req("post", "/expenses")
      .send({
        ...base,
        accountId,
        categoryId: a.expense,
        amount: String(i + 1),
        note: i === 20 ? "بحث.*" : "طعام",
      })
      .expect(201);
  const first = (await a.req("get", "/transactions").expect(200)).body;
  expect(first).toMatchObject({
    page: 1,
    limit: 20,
    totalItems: 21,
    totalPages: 2,
  });
  expect(first.items.length).toBe(20);
  expect(
    (await a.req("get", "/transactions?page=2").expect(200)).body.items,
  ).toHaveLength(1);
  const q = new URLSearchParams({
    type: "expense",
    accountId,
    categoryId: a.expense,
    currency: "USD",
    q: ".*",
    from: base.date,
    to: base.date,
    min: "20",
    max: "22",
    sort: "amount",
    direction: "asc",
  });
  expect(
    (await a.req("get", "/transactions?" + q).expect(200)).body.items,
  ).toEqual([expect.objectContaining({ amount: "21.00" })]);
});
it("deduplicates concurrent creation and rolls back stale bulk edits", async () => {
  const a = await actor(),
    key = randomUUID(),
    data = { ...base, categoryId: a.expense };
  const create = () =>
    a
      .req("post", "/expenses")
      .set("Idempotency-Key", key)
      .send(data)
      .expect(201);
  const [x, y] = await Promise.all([create(), create()]);
  expect(x.body.id).toBe(y.body.id);
  await a
    .req("post", "/expenses")
    .set("Idempotency-Key", key)
    .send({ ...data, amount: "18" })
    .expect(409);
  const copy = (
    await a.req("post", "/transactions/" + x.body.id + "/duplicate").expect(201)
  ).body;
  await a
    .req("post", "/transactions/bulk")
    .send({
      action: "delete",
      items: [
        { id: x.body.id, version: 0 },
        { id: copy.id, version: 3 },
      ],
    })
    .expect(409);
  expect(await Ledger.countDocuments({ userId: a.user._id })).toBe(2);
});
it("keeps catalog initialization idempotent, reorders custom categories and archives accounts safely", async () => {
  const a = await actor();
  const original = (await a.req("get", "/categories")).body.length;
  await a.req("post", "/finance/init").expect(204);
  expect((await a.req("get", "/categories")).body.length).toBe(original);
  const cat = { type: "expense", icon: "◆", color: "#314ef2" };
  const x = (
    await a.req("post", "/categories").send({ ...cat, nameArabic: "صيانة" })
  ).body.id;
  const y = (
    await a.req("post", "/categories").send({ ...cat, nameArabic: "دروس" })
  ).body.id;
  await a
    .req("post", "/categories/reorder")
    .send({
      items: [
        { id: y, version: 0 },
        { id: x, version: 0 },
      ],
    })
    .expect(204);
  const order = (await a.req("get", "/categories")).body as {
    _id: string;
    __v: number;
  }[];
  expect(order.findIndex((c) => c._id === y)).toBeLessThan(
    order.findIndex((c) => c._id === x),
  );
  await a
    .req("put", "/categories/" + x)
    .send({
      icon: "✦",
      color: "#445588",
      nameArabic: "صيانة المنزل",
      isArchived: false,
      version: order.find((c) => c._id === x)!.__v,
    })
    .expect(204);
  const id = await acct(a);
  await a
    .req("put", "/accounts/" + id)
    .send({
      name: "قديم",
      type: "bank",
      color: "#112233",
      openingBalance: "0",
      isArchived: true,
      version: 0,
    })
    .expect(204);
  await a
    .req("post", "/expenses")
    .send({ ...base, categoryId: x, accountId: id })
    .expect(400);
});
it("bulk changes categories and deletes only selected current versions", async () => {
  const a = await actor(),
    data = { ...base, categoryId: a.expense };
  const first = (await a.req("post", "/expenses").send(data)).body;
  const second = (
    await a.req("post", "/transactions/" + first.id + "/duplicate")
  ).body;
  const categoryId = (
    await a.req("post", "/categories").send({
      nameArabic: "قرطاسية",
      type: "expense",
      color: "#123456",
      icon: "◆",
    })
  ).body.id;
  const items = [first, second].map((r) => ({ id: r.id, version: r.version }));
  await a
    .req("post", "/transactions/bulk")
    .send({ action: "categorize", items, categoryId })
    .expect(200);
  const result = (await a.req("get", "/expenses?categoryId=" + categoryId))
    .body;
  expect(result.totalItems).toBe(2);
  await a
    .req("post", "/transactions/bulk")
    .send({ action: "delete", items })
    .expect(409);
  await a
    .req("post", "/transactions/bulk")
    .send({
      action: "delete",
      items: items.map((r) => ({ ...r, version: r.version + 1 })),
    })
    .expect(200);
  expect((await a.req("get", "/transactions")).body.totalItems).toBe(0);
});
it("requires authentication for reads and CSRF protection for writes", async () => {
  await request(app).get("/api/v1/accounts").expect(401);
  await request(app).post("/api/v1/expenses").send(base).expect(403);
});
