import { afterAll, beforeAll, expect, it } from "vitest";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import request from "supertest";
import { mkdtemp, rm, writeFile, access, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { User } from "../src/models/user.js";
import { Ledger } from "../src/models/finance.js";
import { Session } from "../src/models/session.js";
import { ActionToken } from "../src/models/actionToken.js";
import { nonce } from "../src/utils/authCrypto.js";
import { hashPassword } from "../src/utils/authCrypto.js";
import {
  purgeDueAccounts,
  retryReceiptCleanup,
} from "../src/services/privacy.js";
import { actor, app } from "./financeFixture.js";
let db: MongoMemoryReplSet, dir: string;
const password = "long testing password";
const oldStorage = process.env.RECEIPT_STORAGE;
beforeAll(async () => {
  process.env.RECEIPT_STORAGE = "disk";
  dir = await mkdtemp(path.join(tmpdir(), "tracker-privacy-"));
  process.env.RECEIPTS_DIR = dir;
  db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await connectDatabase(db.getUri("tracker_privacy_test"));
}, 900000);
afterAll(async () => {
  await disconnectDatabase();
  await db?.stop();
  delete process.env.RECEIPTS_DIR;
  if (oldStorage === undefined) delete process.env.RECEIPT_STORAGE;
  else process.env.RECEIPT_STORAGE = oldStorage;
  await rm(dir, { recursive: true, force: true });
});
async function setup() {
  const a = await actor();
  await User.updateOne(
    { _id: a.user._id },
    {
      $set: {
        passwordHash: await hashPassword(password),
        emailVerifiedAt: new Date(),
      },
    },
  );
  const key = randomUUID();
  await writeFile(path.join(dir, key), "private receipt");
  await Ledger.create({
    userId: a.user._id,
    type: "expense",
    amount: 999999999999999n,
    currency: "SYP",
    date: "2026-01-01",
    receipt: {
      key,
      filename: "receipt.pdf",
      mime: "application/pdf",
      size: 15,
    },
  });
  return { ...a, key };
}
async function restore(email: string, pass: string) {
  const csrf = await request(app).get("/api/v1/auth/csrf");
  return request(app)
    .post("/api/v1/auth/restore")
    .set(
      "Cookie",
      (csrf.headers["set-cookie"] as unknown as string[])[0]!.split(";")[0]!,
    )
    .set("Origin", "http://localhost:5173")
    .set("X-CSRF-Token", csrf.body.csrfToken)
    .send({ email, password: pass });
}
it("exports only the authenticated owner's data and rejects unsafe deletion requests", async () => {
  const a = await setup(),
    b = await setup();
  const result = await a.req("get", "/account/export").expect(200);
  expect(result.body.data.transactions).toHaveLength(1);
  expect(result.body.data.transactions[0].amount).toBe("999999999999999");
  expect(result.body.data.transactions[0].receipt.contentBase64).toBe(
    Buffer.from("private receipt").toString("base64"),
  );
  const serialized = JSON.stringify(result.body);
  expect(serialized).not.toContain(b.user.email);
  expect(serialized).not.toContain(a.key);
  expect(serialized).not.toContain("passwordHash");
  await a
    .req("delete", "/account")
    .send({
      expectedUserId: a.user.id,
      password,
      confirmation: "wrong",
      recoverable: false,
    })
    .expect(400);
  await a
    .req("delete", "/account")
    .send({
      expectedUserId: a.user.id,
      password: "wrong",
      confirmation: "حذف حسابي",
      recoverable: false,
    })
    .expect(403);
  await request(app)
    .delete("/api/v1/account")
    .send({
      expectedUserId: a.user.id,
      password,
      confirmation: "حذف حسابي",
      recoverable: false,
    })
    .expect(403);
  await a
    .req("delete", "/account")
    .send({
      expectedUserId: b.user.id,
      password,
      confirmation: "حذف حسابي",
      recoverable: false,
    })
    .expect(403);
  expect(await User.exists({ _id: a.user._id })).toBeTruthy();
});
it("suspends access, restores only with password within the window, and invalidates old sessions", async () => {
  const a = await setup();
  await ActionToken.create({
    userId: a.user._id,
    purpose: "reset_password",
    tokenHash: nonce(),
    expiresAt: new Date(Date.now() + 60000),
  });
  await a
    .req("delete", "/account")
    .send({
      expectedUserId: a.user.id,
      password,
      confirmation: "حذف حسابي",
      recoverable: true,
    })
    .expect(200);
  await a.req("get", "/settings").expect(401);
  expect(await Session.countDocuments({ userId: a.user._id })).toBe(0);
  expect(await ActionToken.countDocuments({ userId: a.user._id })).toBe(0);
  await restore(String(a.user.email), "bad").then((r) =>
    expect(r.status).toBe(401),
  );
  await restore(String(a.user.email), password).then((r) =>
    expect(r.status).toBe(204),
  );
  await a.req("get", "/settings").expect(401);
  expect(await Ledger.countDocuments({ userId: a.user._id })).toBe(1);
});
it("permanently deletes only owned data and receipts, including expired recoverable accounts", async () => {
  const a = await setup(),
    b = await setup();
  await a
    .req("delete", "/account")
    .send({
      expectedUserId: a.user.id,
      password,
      confirmation: "حذف حسابي",
      recoverable: false,
    })
    .expect(200);
  expect(await User.exists({ _id: a.user._id })).toBeNull();
  expect(await Ledger.countDocuments({ userId: a.user._id })).toBe(0);
  await expect(access(path.join(dir, a.key))).rejects.toThrow();
  expect(await User.exists({ _id: b.user._id })).toBeTruthy();
  await access(path.join(dir, b.key));
  await b
    .req("delete", "/account")
    .send({
      expectedUserId: b.user.id,
      password,
      confirmation: "حذف حسابي",
      recoverable: true,
    })
    .expect(200);
  await User.updateOne(
    { _id: b.user._id },
    { $set: { deletionDueAt: new Date(Date.now() - 1000) } },
  );
  await restore(String(b.user.email), password).then((r) =>
    expect(r.status).toBe(401),
  );
  await purgeDueAccounts();
  expect(await User.exists({ _id: b.user._id })).toBeNull();
  await expect(access(path.join(dir, b.key))).rejects.toThrow();
});

it("retains failed receipt cleanup for a later retry", async () => {
  const a = await setup();
  const target = path.join(dir, a.key);
  await rm(target);
  await mkdir(target);
  const result = await a
    .req("delete", "/account")
    .send({
      expectedUserId: a.user.id,
      password,
      confirmation: "حذف حسابي",
      recoverable: false,
    })
    .expect(200);
  expect(result.body.cleanupPending).toBe(true);
  await access(target);
  await rm(target, { recursive: true });
  await writeFile(target, "receipt");
  await retryReceiptCleanup();
  await expect(access(target)).rejects.toThrow();
});

it("locks recovery after repeated wrong passwords", async () => {
  const a = await setup();
  await a
    .req("delete", "/account")
    .send({
      expectedUserId: a.user.id,
      password,
      confirmation: "حذف حسابي",
      recoverable: true,
    })
    .expect(200);
  for (let attempt = 0; attempt < 5; attempt++)
    await restore(String(a.user.email), "wrong").then((r) =>
      expect(r.status).toBe(401),
    );
  await restore(String(a.user.email), password).then((r) =>
    expect(r.status).toBe(401),
  );
});
