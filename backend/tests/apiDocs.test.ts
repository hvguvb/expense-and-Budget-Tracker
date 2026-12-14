import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { authConfig } from "../src/config/auth.js";

const env = {
  AUTH_SECRET: "a".repeat(64),
  CLIENT_URL: "http://localhost:5173",
};
describe("development API reference", () => {
  it("serves the schema and Swagger UI in development", async () => {
    const app = createApp(authConfig({ ...env, NODE_ENV: "development" }));
    const result = await request(app)
      .get("/api/v1/docs/openapi.json")
      .expect(200);
    expect(result.body.openapi).toBe("3.1.0");
    expect(result.body.paths["/transactions"].post.requestBody).toBeDefined();
    expect(
      result.body.paths["/account"].delete.requestBody.content[
        "application/json"
      ].schema.properties.expectedUserId,
    ).toBeDefined();
    expect(
      result.body.paths["/budgets"].get.responses["200"].content[
        "application/json"
      ].schema.properties.revision.type,
    ).toEqual(["string", "null"]);
    expect(
      result.body.paths["/receipts/{id}"].post.requestBody.content[
        "application/pdf"
      ],
    ).toBeDefined();
    expect(
      result.body.paths["/exports/personal"].get.responses["200"].content[
        "application/json"
      ].schema.properties.transactions.items.properties.amount.type,
    ).toBe("string");
    expect(JSON.stringify(result.body)).not.toContain(env.AUTH_SECRET);
    await request(app)
      .get("/api/v1/docs/")
      .expect(200)
      .expect("Content-Type", /html/);
  });
  it.each(["test", "production"] as const)(
    "does not serve docs in %s",
    async (NODE_ENV) => {
      const config = { ...authConfig({ ...env, NODE_ENV: "test" }), NODE_ENV };
      await request(createApp(config))
        .get("/api/v1/docs/openapi.json")
        .expect(404);
    },
  );
});
