import { beforeAll, afterAll, it, expect } from "vitest";
import request from "supertest";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { createApp } from "../src/app.js";
import { connectDatabase, disconnectDatabase } from "../src/config/database.js";
import { authConfig } from "../src/config/auth.js";
import { ActionToken } from "../src/models/actionToken.js";
import { Session } from "../src/models/session.js";
import { Account } from "../src/models/finance.js";
import { User } from "../src/models/user.js";
import { nonce, sign, digest } from "../src/utils/authCrypto.js";
import { browserCookies } from "../src/middleware/authBrowser.js";
import type { MailPurpose } from "../src/services/authEmail.js";
const cfg = authConfig({
  NODE_ENV: "test",
  CLIENT_URL: "http://localhost:5173",
  AUTH_SECRET: nonce(),
});
const mail = new Map<string, string>();
const app = createApp(cfg, {
  async send(to, purpose, link) {
    mail.set(
      to + purpose,
      new URLSearchParams(new URL(link).hash.slice(1)).get("token")!,
    );
  },
});
let db: MongoMemoryReplSet;
beforeAll(async () => {
  db = await MongoMemoryReplSet.create({
    binary: { version: "8.0.12" },
    replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  await connectDatabase(db.getUri("tracker_auth_test"));
}, 900000);
afterAll(async () => {
  await disconnectDatabase();
  await db?.stop();
});
const pass = "a-local-test-password";
async function browser() {
  const agent = request.agent(app);
  const csrf = await agent.get("/api/v1/auth/csrf").expect(200);
  return {
    agent,
    post: (path: string, body = {}) =>
      agent
        .post("/api/v1/auth" + path)
        .set("Origin", cfg.CLIENT_URL)
        .set("X-CSRF-Token", csrf.body.csrfToken)
        .send(body),
    remove: (id: string) =>
      agent
        .delete("/api/v1/auth/sessions/" + id)
        .set("Origin", cfg.CLIENT_URL)
        .set("X-CSRF-Token", csrf.body.csrfToken),
  };
}
type Browser = Awaited<ReturnType<typeof browser>>;
function link(email: string, purpose: MailPurpose) {
  return { token: mail.get(email + purpose) };
}
async function account(b: Browser, email: string) {
  await b.post("/register", { name: "عمر", email, password: pass }).expect(202);
  const owner = await User.findOne({ email });
  expect(await Account.find({ userId: owner!._id }).lean()).toMatchObject([
    { currency: owner!.preferredCurrency, isDefault: true, isArchived: false },
  ]);
  const body = link(email, "verify_email");
  await b.post("/verify-email", body).expect(204);
}
function cookie(res: request.Response, name: string) {
  const parts = Array.from(res.headers["set-cookie"] as unknown as string[]);
  return parts.find((c) => c.startsWith(name + "="))!.split(";")[0]!;
}
it("requires an exact origin and a matching CSRF cookie and header", async () => {
  const b = await browser();
  await b.agent
    .post("/api/v1/auth/login")
    .set("Origin", cfg.CLIENT_URL)
    .expect(403);
  const csrf = await b.agent.get("/api/v1/auth/csrf");
  await b.agent
    .post("/api/v1/auth/login")
    .set("Origin", "https://other.example")
    .set("X-CSRF-Token", csrf.body.csrfToken)
    .expect(403);
  await request(app)
    .post("/api/v1/auth/login")
    .set("Origin", cfg.CLIENT_URL)
    .set("X-CSRF-Token", csrf.body.csrfToken)
    .expect(403);
  expect(csrf.headers["access-control-allow-origin"]).toBe(cfg.CLIENT_URL);
});
it("issues httpOnly cookies, rotates refresh credentials and revokes the session on reuse", async () => {
  const b = await browser(),
    email = "rotation@example.test";
  await account(b, email);
  const login = await b.post("/login", { email, password: pass }).expect(204);
  expect(login.headers["set-cookie"]).toEqual(
    expect.arrayContaining([
      expect.stringMatching(/tracker-access=.*HttpOnly/),
      expect.stringMatching(/tracker-refresh=.*HttpOnly/),
    ]),
  );
  const old = cookie(login, "tracker-refresh");
  const me = await b.agent.get("/api/v1/auth/me").expect(200);
  expect(me.body.email).toBe(email);
  expect(me.body).not.toHaveProperty("passwordHash");
  const row = await Session.findOne({ userId: me.body.id })
    .select("+refreshTokenHash")
    .orFail();
  expect(row.refreshTokenHash).toBe(
    digest(old.slice("tracker-refresh=".length)),
  );
  const rotated = await b.post("/refresh").expect(204);
  expect(cookie(rotated, "tracker-refresh")).not.toBe(old);
  const other = request.agent(app);
  const csrf = await other.get("/api/v1/auth/csrf");
  await request(app)
    .post("/api/v1/auth/refresh")
    .set("Cookie", [old, cookie(csrf, "tracker-csrf")])
    .set("Origin", cfg.CLIENT_URL)
    .set("X-CSRF-Token", csrf.body.csrfToken)
    .expect(401);
  await b.agent.get("/api/v1/auth/me").expect(401);
});
it("rejects expired or invalid tokens and uses Secure host cookies for HTTPS", async () => {
  const session = await Session.create({
    userId: "0123456789abcdef01234567",
    refreshTokenHash: digest(nonce()),
    userAgent: "fixture",
    ipAddress: "127.0.0.1",
    expiresAt: new Date(Date.now() + 60000),
  });
  const id = String(session.userId),
    sid = session.id;
  for (const token of [
    "invalid",
    await sign(cfg, "access", id, sid, Date.now() - 1000),
  ])
    await request(app)
      .get("/api/v1/auth/me")
      .set("Cookie", "tracker-access=" + token)
      .expect(401);
  const anon = request.agent(app),
    csrf = await anon.get("/api/v1/auth/csrf");
  for (const token of [
    "invalid",
    await sign(cfg, "refresh", id, sid, Date.now() - 1000),
  ]) {
    await request(app)
      .post("/api/v1/auth/refresh")
      .set("Origin", cfg.CLIENT_URL)
      .set("X-CSRF-Token", csrf.body.csrfToken)
      .set("Cookie", ["tracker-refresh=" + token, cookie(csrf, "tracker-csrf")])
      .expect(401);
  }
  const secureCfg = { ...cfg, CLIENT_URL: "https://tracker.example" };
  expect(browserCookies(secureCfg).prefix).toContain("__Host-");
  const response = await request(createApp(secureCfg)).get("/api/v1/auth/csrf");
  expect(response.headers["set-cookie"]?.[0]).toMatch(/; Secure/);
});
it("isolates sessions, supports single logout and revokes all sessions", async () => {
  const a = await browser(),
    a2 = await browser(),
    b = await browser();
  const email = "owner@example.test";
  await account(a, email);
  await account(b, "other@example.test");
  await a.post("/login", { email, password: pass }).expect(204);
  await a2.post("/login", { email, password: pass }).expect(204);
  await b
    .post("/login", { email: "other@example.test", password: pass })
    .expect(204);
  const rows = (await a.agent.get("/api/v1/auth/sessions").expect(200)).body;
  expect(rows).toHaveLength(2);
  expect(rows[0]).not.toHaveProperty("refreshTokenHash");
  const other = rows.find((s: { current: boolean }) => !s.current);
  await b.remove(other.id).expect(404);
  await a.remove(other.id).expect(204);
  await a2.agent.get("/api/v1/auth/me").expect(401);
  await a2.post("/login", { email, password: pass }).expect(204);
  await a2.post("/logout").expect(204);
  await a.agent.get("/api/v1/auth/me").expect(200);
  await a2.post("/login", { email, password: pass }).expect(204);
  await a.post("/logout-all").expect(204);
  await a2.post("/refresh").expect(401);
  await b.agent.get("/api/v1/auth/me").expect(200);
});
it("enforces verification, generic errors and account lockout", async () => {
  const b = await browser(),
    email = "lock@example.test";
  await b.post("/register", { name: "اسم", email, password: pass }).expect(202);
  const err = await b.post("/login", { email, password: pass }).expect(401);
  expect(
    (
      await b
        .post("/login", { email: "missing@example.test", password: pass })
        .expect(401)
    ).body,
  ).toEqual(err.body);
  await b.post("/resend-verification", { email }).expect(202);
  await b.post("/verify-email", link(email, "verify_email")).expect(204);
  await b.post("/verify-email", link(email, "verify_email")).expect(400);
  for (let i = 0; i < 5; i++)
    await b.post("/login", { email, password: "incorrect" }).expect(401);
  await b.post("/login", { email, password: pass }).expect(401);
  expect(
    (await User.findOne({ email }).select("+lockUntil"))?.lockUntil,
  ).toBeInstanceOf(Date);
});
it("expires reset links, permits one redemption and invalidates prior sessions", async () => {
  const b = await browser(),
    email = "reset@example.test";
  await account(b, email);
  await b.post("/login", { email, password: pass }).expect(204);
  const secondDevice = await browser();
  await secondDevice.post("/login", { email, password: pass }).expect(204);
  const missing = await b
    .post("/forgot-password", { email: "absent@example.test" })
    .expect(202);
  expect(
    (await b.post("/forgot-password", { email }).expect(202)).body,
  ).toEqual(missing.body);
  const expired = link(email, "reset_password");
  await ActionToken.updateOne(
    { tokenHash: digest(expired.token!) },
    { $set: { expiresAt: new Date(Date.now() - 1) } },
  );
  await b.post("/reset-password", { ...expired, password: pass }).expect(400);
  await b.post("/forgot-password", { email }).expect(202);
  const body = { ...link(email, "reset_password"), password: pass + "2" };
  const results = await Promise.all([
    b.post("/reset-password", body),
    b.post("/reset-password", body),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([204, 400]);
  await secondDevice.agent.get("/api/v1/auth/me").expect(401);
  await secondDevice.post("/refresh").expect(401);
  await b.agent.get("/api/v1/auth/me").expect(401);
  await b.post("/login", { email, password: pass }).expect(401);
  await b.post("/login", { email, password: body.password }).expect(204);
});
