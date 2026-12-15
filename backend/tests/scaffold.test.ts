import { describe, it, expect, vi } from "vitest";
import path from "node:path";
import request from "supertest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
import { authConfig } from "../src/config/auth.js";
const config = {
  PORT: "3000",
  CLIENT_URL: "http://localhost:5173",
  MONGODB_URI: "mongodb://localhost:27017/tracker_test",
};
describe("development scaffold", () => {
  it("serves the liveness endpoint without a database", async () => {
    await request(createApp())
      .get("/api/v1/health")
      .expect(200, { status: "ok" });
  });
  it("reports unavailable before MongoDB connects", async () => {
    await request(createApp())
      .get("/api/v1/ready")
      .expect(503, { status: "unavailable" });
  });
  it("parses the port", () => expect(loadEnv(config).PORT).toBe(3000));
  it.each(["PORT", "CLIENT_URL", "MONGODB_URI"])("rejects missing %s", (key) =>
    expect(() => loadEnv({ ...config, [key]: undefined })).toThrow(key),
  );
  it.each([
    { PORT: "70000" },
    { CLIENT_URL: "*" },
    { CLIENT_URL: "https://example.com/path" },
    { MONGODB_URI: "not-a-uri" },
  ])("rejects invalid configuration", (change) =>
    expect(() => loadEnv({ ...config, ...change })).toThrow(),
  );
});
describe("production deployment", () => {
  it("fails closed when Render is not configured for production", () => {
    expect(() => loadEnv({ ...config, RENDER: "true" })).toThrow("NODE_ENV");
    expect(() =>
      loadEnv({ ...config, RENDER: "true", NODE_ENV: "development" }),
    ).toThrow("NODE_ENV");
    expect(() =>
      loadEnv({ ...config, RENDER: "true", NODE_ENV: "test" }),
    ).toThrow("NODE_ENV");
    expect(
      loadEnv({
        ...config,
        RENDER: "true",
        NODE_ENV: "production",
        RECEIPTS_DIR: path.resolve("receipts"),
      }).NODE_ENV,
    ).toBe("production");
    expect(loadEnv(config).NODE_ENV).toBe("development");
  });
  it("requires an absolute receipt directory", () => {
    const production = { ...config, NODE_ENV: "production" };
    expect(() => loadEnv(production)).toThrow("RECEIPTS_DIR");
    expect(() => loadEnv({ ...production, RECEIPTS_DIR: "uploads" })).toThrow(
      "RECEIPTS_DIR",
    );
    expect(() =>
      loadEnv({ ...production, RECEIPTS_DIR: path.parse(process.cwd()).root }),
    ).toThrow("RECEIPTS_DIR");
    expect(
      loadEnv({ ...production, RECEIPTS_DIR: path.resolve("receipts") })
        .RECEIPTS_DIR,
    ).toBe(path.resolve("receipts"));
  });
  it("uses secure same-origin cookies, checks CSRF and logs no query or body", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      const cfg = authConfig({
        NODE_ENV: "production",
        CLIENT_URL: "https://tracker.test",
        AUTH_SECRET: "a".repeat(64),
        SMTP_HOST: "smtp.test",
        SMTP_USER: "user",
        SMTP_PASS: "pass",
        SMTP_FROM: "mail@tracker.test",
      });
      const app = createApp(cfg);
      const csrf = await request(app)
        .get("/api/v1/auth/csrf?secret=private-query")
        .set("Origin", cfg.CLIENT_URL)
        .expect(200);
      expect(csrf.headers["set-cookie"]?.[0]).toMatch(
        /__Host-tracker-csrf=.*; Path=\/; Expires=.*; HttpOnly; Secure; SameSite=Lax/,
      );
      expect(csrf.headers["access-control-allow-origin"]).toBe(cfg.CLIENT_URL);
      await request(app)
        .post("/api/v1/auth/login?secret=private-query")
        .set("Origin", "https://attacker.test")
        .send({ password: "private-password" })
        .expect(403);
      const lines = JSON.stringify(log.mock.calls);
      expect(lines).not.toContain("private-query");
      expect(lines).not.toContain("private-password");
      expect(lines).not.toContain(csrf.body.csrfToken);
      expect(lines).toContain(csrf.headers["x-request-id"]);
    } finally {
      log.mockRestore();
    }
  });
});
