import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { loadEnv } from "../src/config/env.js";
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
