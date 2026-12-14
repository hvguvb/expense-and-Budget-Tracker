import request from "supertest";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { authConfig } from "../src/config/auth.js";
import { nonce, sign } from "../src/utils/authCrypto.js";
import { Session } from "../src/models/session.js";
import { User } from "../src/models/user.js";
const cfg = authConfig({
  NODE_ENV: "test",
  AUTH_SECRET: nonce(),
  CLIENT_URL: "http://localhost:5173",
});
export const app = createApp(cfg);
export async function actor() {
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
  function req(
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
  ) {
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
export type Actor = Awaited<ReturnType<typeof actor>>;
export async function acct(a: Actor, currency = "USD", openingBalance = "0") {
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
